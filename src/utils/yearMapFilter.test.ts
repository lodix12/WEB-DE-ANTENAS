import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FilterPanel } from '../components/ui/FilterPanel';
import { YearRangePopover } from '../components/ui/YearRangePopover';
import {
  buildDerivedAntenasStructures,
  computeMapFilterFacetCounts,
  filterAntenas,
} from '../hooks/useAntenasData';
import {
  OPERATOR_ORDER,
  type AntenasDataset,
  type AntennaRecord,
  type EliminacionRecord,
} from '../types/antena';
import { buildSiteBandCardKey, parseSiteBandCardKey } from './bandCard';
import { buildNovedadesMapMatchIndex } from './novedadesMapFilter';
import {
  BIT_B3,
  BIT_N28,
  BIT_N28_PLUS,
  BIT_N258,
  BIT_N78,
  computeAntennaRfBandMask,
} from './rfBands';
import {
  antennaHasDeclarationInYearRange,
  buildYearMapMatchIndex,
  collectAvailableDeclarationYears,
  combineScopedBandHighlightMasks,
  combineScopedNewAntennaIds,
  computeAntennaYearRangeBandMask,
  formatDeclarationYearRangeLabel,
  getSelectableDeclarationYearsGrid,
  normalizeDeclarationYearRange,
} from './yearMapFilter';

function makeAntenna(
  overrides: Partial<AntennaRecord> &
    Pick<AntennaRecord, 'id' | 'gid' | 'op' | 'opRaw' | 'prov'>,
): AntennaRecord {
  return {
    lat: 40.4168,
    lon: -3.7038,
    dir: 'C/ TEST, 1',
    mun: overrides.prov,
    ...overrides,
  };
}

function makeDataset(antenas: AntennaRecord[]): AntenasDataset {
  return {
    schemaVersion: 2,
    updatedAt: '2026-12-02T12:00:00Z',
    sourceUrl: 'https://geoportal.minetur.gob.es/VCTEL/vcne.do',
    total: antenas.length,
    crawlStats: {
      requestsCount: 1,
      durationSeconds: 1,
      gridBoxesVisited: 1,
      subdividedBoxes: 0,
      zoomParam: 14,
      delaySeconds: 0,
    },
    operators: {
      movistar: { key: 'movistar', name: 'Movistar', count: 0, legalEntities: [] },
      orange: { key: 'orange', name: 'Orange', count: 0, legalEntities: [] },
      vodafone: { key: 'vodafone', name: 'Vodafone', count: 0, legalEntities: [] },
      digi: { key: 'digi', name: 'DIGI', count: 0, legalEntities: [] },
      otros: { key: 'otros', name: 'Otros', count: 0, legalEntities: [] },
    },
    provinces: [],
    antenas,
  };
}

describe('yearMapFilter — normalización, formateo y cuadrícula continua de años', () => {
  it('normaliza rangos invertidos/decimales y formatea etiquetas con en-dash', () => {
    expect(normalizeDeclarationYearRange({ start: 2023, end: 2022 })).toEqual({
      start: 2022,
      end: 2023,
    });
    expect(
      normalizeDeclarationYearRange({ start: 2023.9, end: 2022.4 }),
    ).toEqual({
      start: 2022,
      end: 2023,
    });
    expect(normalizeDeclarationYearRange({ start: 2023, end: 2023 })).toEqual({
      start: 2023,
      end: 2023,
    });

    expect(formatDeclarationYearRangeLabel({ start: 2023, end: 2023 })).toBe(
      '2023',
    );
    expect(formatDeclarationYearRangeLabel({ start: 2022, end: 2023 })).toBe(
      '2022–2023',
    );
    expect(formatDeclarationYearRangeLabel({ start: 2025, end: 2021 })).toBe(
      '2021–2025',
    );
  });

  it('recopila años disponibles y construye cuadrícula continua incluyendo años vacíos y límites aplicados', () => {
    const antenas = [
      makeAntenna({
        id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 1',
        gid: '1',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        prov: 'Madrid',
        concesiones: [
          { ref: 'MM-0400001', freq: '811.00 - 821.00' },
          { ref: 'M M -0700002', freq: '3460.00 - 3600.00' },
          { ref: 'SIN-AÑO', freq: '1805.10 - 1825.10' },
        ],
      }),
      makeAntenna({
        id: 'ORANGE ESPAGNE, S.A.U. - 2',
        gid: '2',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        prov: 'Valencia',
        concesiones: [{ ref: 'OO-0600003', freq: '3600.00 - 3700.00' }],
      }),
    ];

    const years = collectAvailableDeclarationYears(antenas);
    expect(Array.from(years).sort((a, b) => a - b)).toEqual([2004, 2006, 2007]);

    // Incluye año vacío 2005
    expect(getSelectableDeclarationYearsGrid(years)).toEqual([
      2004, 2005, 2006, 2007,
    ]);

    // Entrada vacía -> []
    expect(getSelectableDeclarationYearsGrid(new Set())).toEqual([]);
    expect(Array.from(collectAvailableDeclarationYears(undefined))).toEqual([]);

    // Expande la cuadrícula si appliedRange queda fuera de availableYears
    expect(
      getSelectableDeclarationYearsGrid(years, { start: 2009, end: 2003 }),
    ).toEqual([2003, 2004, 2005, 2006, 2007, 2008, 2009]);
  });
});

describe('yearMapFilter — índice, filtrado combinado, N78+/N28+, NOVEDADES y bandCard', () => {
  // Movistar con N78 en 2023 + B20 en 2020 colocada con DIGI (=> N78+ en 2023)
  const antMvN78Plus = makeAntenna({
    id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 101',
    gid: '101',
    op: 'movistar',
    opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
    prov: 'Madrid',
    lat: 40.4168,
    lon: -3.7038,
    concesiones: [
      { ref: 'MM-2000101', freq: '811.00 - 821.00' }, // B20 en 2020
      { ref: 'MM-2300101', freq: '3460.00 - 3600.00' }, // N78 en 2023
    ],
  });

  // DIGI colocada exactamente con antMvN78Plus, declarada en 2024 (fuera de 2022–2023)
  const antDigiColoc = makeAntenna({
    id: 'DIGI SPAIN TELECOM, S.L. - 102',
    gid: '102',
    op: 'digi',
    opRaw: 'DIGI SPAIN TELECOM, S.L.',
    prov: 'Madrid',
    lat: 40.4168,
    lon: -3.7038,
    concesiones: [
      { ref: 'DD-2400102', freq: '1805.10 - 1825.10' }, // B3 en 2024
    ],
  });

  // Orange con únicamente N78 declarada en 2022 (estación nueva en 2022–2023)
  const antOrangeOnlyN78 = makeAntenna({
    id: 'ORANGE ESPAGNE, S.A.U. - 201',
    gid: '201',
    op: 'orange',
    opRaw: 'ORANGE ESPAGNE, S.A.U.',
    prov: 'Barcelona',
    lat: 41.3874,
    lon: 2.1686,
    concesiones: [
      { ref: 'OO-2200201', freq: '3600.00 - 3700.00' }, // N78 en 2022
    ],
  });

  // Vodafone con N28+ y N78 ambas en 2023
  const antVodafoneN28Plus = makeAntenna({
    id: 'VODAFONE ESPAÑA, S.A.U. - 301',
    gid: '301',
    op: 'vodafone',
    opRaw: 'VODAFONE ESPAÑA, S.A.U.',
    prov: 'Madrid',
    lat: 40.45,
    lon: -3.69,
    concesiones: [
      { ref: 'VV-2300301', freq: '758.00 - 788.00' }, // N28+ en 2023
      { ref: 'VV-2300302', freq: '3700.00 - 3800.00' }, // N78 en 2023
    ],
  });

  // Movistar con todas sus concesiones fuera de 2022–2023
  const antOldOnly = makeAntenna({
    id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 999',
    gid: '999',
    op: 'movistar',
    opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
    prov: 'Sevilla',
    lat: 37.3891,
    lon: -5.9845,
    concesiones: [
      { ref: 'MM-1900999', freq: '3460.00 - 3600.00' }, // N78 en 2019
    ],
  });

  const derived = buildDerivedAntenasStructures(
    makeDataset([
      antMvN78Plus,
      antDigiColoc,
      antOrangeOnlyN78,
      antVodafoneN28Plus,
      antOldOnly,
    ]),
  );

  it('evalúa predicados individuales, máscaras y buildYearMapMatchIndex', () => {
    const range = { start: 2023, end: 2022 }; // invertido a propósito

    expect(antennaHasDeclarationInYearRange(antMvN78Plus, range)).toBe(true);
    expect(antennaHasDeclarationInYearRange(antOldOnly, range)).toBe(false);
    expect(antennaHasDeclarationInYearRange(null, range)).toBe(false);

    expect(computeAntennaYearRangeBandMask(antMvN78Plus, range)).toBe(BIT_N78);
    expect(computeAntennaYearRangeBandMask(antVodafoneN28Plus, range)).toBe(
      BIT_N28_PLUS | BIT_N78,
    );
    expect(computeAntennaYearRangeBandMask(antOldOnly, range)).toBe(0);

    const index = buildYearMapMatchIndex(derived, range);
    expect(Array.from(index.matchedAntennaIds).sort()).toEqual(
      [antMvN78Plus.id, antOrangeOnlyN78.id, antVodafoneN28Plus.id].sort(),
    );
    expect(index.yearBandMaskByAntennaId.get(antMvN78Plus.id)).toBe(BIT_N78);
    expect(index.yearBandMaskByAntennaId.has(antOldOnly.id)).toBe(false);

    const emptyIndex = buildYearMapMatchIndex(null, range);
    expect(emptyIndex.matchedAntennaIds.size).toBe(0);
    expect(emptyIndex.yearBandMaskByAntennaId.size).toBe(0);
  });

  it('filtra por año sin bandas, con N78/N78+/N28/N28+, Exclusivamente (Opción 2), EXCLUIR y facetas', () => {
    const index = buildYearMapMatchIndex(derived, { start: 2022, end: 2023 });
    const baseInput = {
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: [] as string[],
      yearMatchedIds: index.matchedAntennaIds,
      yearBandMaskById: index.yearBandMaskByAntennaId,
    };

    // Sin bandas: incluye nuevas y ampliadas en 2022–2023, excluye DIGI (2024) y antOldOnly (2019)
    expect(filterAntenas(baseInput).map((a) => a.id).sort()).toEqual(
      [antMvN78Plus.id, antOrangeOnlyN78.id, antVodafoneN28Plus.id].sort(),
    );

    // Con N78 -> las 3 (antMvN78Plus tiene N78 en 2023)
    expect(
      filterAntenas({ ...baseInput, selectedBands: ['N78'] })
        .map((a) => a.id)
        .sort(),
    ).toEqual(
      [antMvN78Plus.id, antOrangeOnlyN78.id, antVodafoneN28Plus.id].sort(),
    );

    // Con N78+ -> únicamente antMvN78Plus
    expect(
      filterAntenas({ ...baseInput, selectedBands: ['N78+'] }).map((a) => a.id),
    ).toEqual([antMvN78Plus.id]);

    // Con B20 (antMvN78Plus la declaró en 2020, fuera de 2022–2023) -> vacío
    expect(filterAntenas({ ...baseInput, selectedBands: ['B20'] })).toEqual([]);

    // Con N28 -> coincide con N28+ de antVodafoneN28Plus
    expect(
      filterAntenas({ ...baseInput, selectedBands: ['N28'] }).map((a) => a.id),
    ).toEqual([antVodafoneN28Plus.id]);

    // Con N28+ -> únicamente antVodafoneN28Plus
    expect(
      filterAntenas({ ...baseInput, selectedBands: ['N28+'] }).map((a) => a.id),
    ).toEqual([antVodafoneN28Plus.id]);

    // Exclusivamente (Opción 2): se evalúa contra TODAS las bandas de la antena
    // N78 + Exclusivamente -> solo antOrangeOnlyN78 (antMvN78Plus tiene B20 antigua; Vodafone tiene N28+)
    expect(
      filterAntenas({
        ...baseInput,
        selectedBands: ['N78'],
        exclusiveBands: true,
      }).map((a) => a.id),
    ).toEqual([antOrangeOnlyN78.id]);

    // B20 + Exclusivamente -> vacío
    expect(
      filterAntenas({
        ...baseInput,
        selectedBands: ['B20'],
        exclusiveBands: true,
      }),
    ).toEqual([]);

    // N78 + B20 + Exclusivamente -> antMvN78Plus (conjunto completo N78|B20, N78 en 2023)
    expect(
      filterAntenas({
        ...baseInput,
        selectedBands: ['N78', 'B20'],
        exclusiveBands: true,
      }).map((a) => a.id),
    ).toEqual([antMvN78Plus.id]);

    // EXCLUIR + Exclusivamente con N78 -> oculta antOrangeOnlyN78, mantiene antMvN78Plus y antVodafoneN28Plus
    expect(
      filterAntenas({
        ...baseInput,
        selectedBands: ['N78'],
        exclusiveBands: true,
        excludeBands: true,
      })
        .map((a) => a.id)
        .sort(),
    ).toEqual([antMvN78Plus.id, antVodafoneN28Plus.id].sort());

    // EXCLUIR sin Exclusivamente con N28+ -> excluye antVodafoneN28Plus
    expect(
      filterAntenas({
        ...baseInput,
        selectedBands: ['N28+'],
        excludeBands: true,
      })
        .map((a) => a.id)
        .sort(),
    ).toEqual([antMvN78Plus.id, antOrangeOnlyN78.id].sort());

    // EXCLUIR sin Exclusivamente con B20 -> no excluye antMvN78Plus porque B20 fue declarada en 2020
    expect(
      filterAntenas({
        ...baseInput,
        selectedBands: ['B20'],
        excludeBands: true,
      })
        .map((a) => a.id)
        .sort(),
    ).toEqual(
      [antMvN78Plus.id, antOrangeOnlyN78.id, antVodafoneN28Plus.id].sort(),
    );

    // Combinado con operadora, provincia y UNICO 5G (como hace MapaView: baseFilteredAntenas + unicoDeclaredIds + facetas)
    const unicoSet = new Set([antVodafoneN28Plus.id]);
    const opProvFiltered = filterAntenas({
      ...baseInput,
      selectedProvince: 'Madrid',
      activeOperators: ['movistar', 'vodafone'],
    });
    expect(opProvFiltered.map((a) => a.id).sort()).toEqual(
      [antMvN78Plus.id, antVodafoneN28Plus.id].sort(),
    );
    expect(
      opProvFiltered.filter((a) => unicoSet.has(a.id)).map((a) => a.id),
    ).toEqual([antVodafoneN28Plus.id]);

    const unicoFacets = computeMapFilterFacetCounts({
      ...baseInput,
      selectedProvince: 'Madrid',
      activeOperators: ['movistar', 'vodafone'],
      onlyUnicoDeclared: true,
      unicoDeclaredIds: unicoSet,
    });
    expect(unicoFacets.operatorCounts.movistar).toBe(0);
    expect(unicoFacets.operatorCounts.vodafone).toBe(1);

    // Facetas de bandas y operadoras usando scopedAntMask
    const facets = computeMapFilterFacetCounts(baseInput);
    const bandCounts = new Map(facets.availableBands.map((b) => [b.band, b.count]));
    expect(bandCounts.get('N78')).toBe(3);
    expect(facets.n78PlusCount).toBe(1);
    expect(bandCounts.get('N28')).toBe(1);
    expect(bandCounts.get('N28+')).toBe(1);
    expect(bandCounts.get('B20')).toBe(0);
    expect(facets.operatorCounts.movistar).toBe(1);
    expect(facets.operatorCounts.orange).toBe(1);
    expect(facets.operatorCounts.vodafone).toBe(1);
    expect(facets.operatorCounts.digi).toBe(0);
  });

  it('combina AÑO y NOVEDADES simultáneamente e intersecta máscaras de resaltado ~mask en bandCard', () => {
    const yearIdx = buildYearMapMatchIndex(derived, { start: 2022, end: 2023 });
    const novIdx = buildNovedadesMapMatchIndex(
      derived,
      [
        {
          id: 'freq:mv:b20',
          tipo: 'frecuencia',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          codigo: '101',
          antennaId: antMvN78Plus.id,
          codigoBanda: 'MM-2000101',
          frecuencia: '811.00 - 821.00 MHz',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-11-30T10:00:00Z',
          fecha: '30/11/2026 11:00:00',
        },
        {
          id: 'freq:vf:n78',
          tipo: 'frecuencia',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.U.',
          codigo: '301',
          antennaId: antVodafoneN28Plus.id,
          codigoBanda: 'VV-2300302',
          frecuencia: '3700.00 - 3800.00 MHz',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          scannedAt: '2026-12-01T10:00:00Z',
          fecha: '01/12/2026 11:00:00',
        },
        {
          id: 'ant:old',
          tipo: 'antena',
          op: 'movistar',
          opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
          codigo: '999',
          antennaId: antOldOnly.id,
          codigoBanda: '',
          frecuencia: '',
          ubicacion: 'SEVILLA',
          prov: 'SEVILLA',
          scannedAt: '2026-12-01T10:00:00Z',
          fecha: '01/12/2026 11:00:00',
        },
      ],
      { start: '2026-11-26', end: '2026-12-02' },
    );

    // Intersección de conjuntos: antMvN78Plus y antVodafoneN28Plus (excluye antOldOnly)
    const combinedAll = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: [],
      onlyNovedades: true,
      novedadesMatchedIds: novIdx.matchedAntennaIds,
      novedadBandMaskById: novIdx.novedadBandMaskByAntennaId,
      yearMatchedIds: yearIdx.matchedAntennaIds,
      yearBandMaskById: yearIdx.yearBandMaskByAntennaId,
    });
    expect(combinedAll.map((a) => a.id).sort()).toEqual(
      [antMvN78Plus.id, antVodafoneN28Plus.id].sort(),
    );

    // Con N78: solo antVodafoneN28Plus (en Movistar B20 fue novedad pero N78 fue de 2023)
    const combinedN78 = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['N78'],
      onlyNovedades: true,
      novedadesMatchedIds: novIdx.matchedAntennaIds,
      novedadBandMaskById: novIdx.novedadBandMaskByAntennaId,
      yearMatchedIds: yearIdx.matchedAntennaIds,
      yearBandMaskById: yearIdx.yearBandMaskByAntennaId,
    });
    expect(combinedN78.map((a) => a.id)).toEqual([antVodafoneN28Plus.id]);

    // Resaltado ~mask solo por año
    expect(
      combineScopedBandHighlightMasks(undefined, yearIdx.yearBandMaskByAntennaId),
    ).toBe(yearIdx.yearBandMaskByAntennaId);

    const yearOnlyKey = buildSiteBandCardKey(
      { members: [antMvN78Plus] },
      derived.bandCodeMasksById,
      combineScopedBandHighlightMasks(
        undefined,
        yearIdx.yearBandMaskByAntennaId,
      ),
    );
    expect(yearOnlyKey).toContain('~');
    const yearOnlyRows = parseSiteBandCardKey(yearOnlyKey);
    expect(yearOnlyRows[0].novedadMask).toBe(BIT_N78);

    // Resaltado ~mask al combinar NOVEDADES + AÑO: solo permanece Vodafone N78
    const combinedMasks = combineScopedBandHighlightMasks(
      novIdx.novedadBandMaskByAntennaId,
      yearIdx.yearBandMaskByAntennaId,
    );
    expect(combinedMasks?.has(antMvN78Plus.id)).toBe(false);
    expect(combinedMasks?.get(antVodafoneN28Plus.id)).toBe(BIT_N78);
    expect(combineScopedBandHighlightMasks(undefined, undefined)).toBeUndefined();

    const combinedKey = buildSiteBandCardKey(
      { members: [antVodafoneN28Plus] },
      derived.bandCodeMasksById,
      combinedMasks,
    );
    expect(parseSiteBandCardKey(combinedKey)[0].novedadMask).toBe(BIT_N78);
  });
});

describe('FilterPanel & YearRangePopover — renderizado SSR', () => {
  const sampleDerived = buildDerivedAntenasStructures(
    makeDataset([
      makeAntenna({
        id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 1001',
        gid: '1001',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        prov: 'Madrid',
        concesiones: [{ ref: 'MM-2300001', freq: '3460.00 - 3600.00' }],
      }),
    ]),
  );

  const renderPanel = (
    overrides: Partial<Parameters<typeof FilterPanel>[0]> = {},
  ) =>
    renderToStaticMarkup(
      createElement(FilterPanel, {
        derived: sampleDerived,
        filteredAntenas: sampleDerived.dataset.antenas,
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
        novedadesDateRange: null,
        onApplyNovedadesDateRange: () => {},
        declarationYearRange: null,
        onApplyDeclarationYearRange: () => {},
        availableDeclarationYears: new Set([2022, 2024]),
        onlyUnicoDeclared: false,
        onOnlyUnicoDeclaredChange: () => {},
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

  it('coloca #filter-year-btn en la primera posición de .bands-exclude-actions-row, muestra badge activo y desactiva en Cementerio', () => {
    const defaultHtml = renderPanel();
    const row2 =
      defaultHtml.split('class="bands-exclude-actions-row"')[1]?.split('class="bands-otros-actions-row"')[0] ??
      '';
    const otrosRow =
      defaultHtml.split('class="bands-otros-actions-row"')[1]?.split('</section>')[0] ??
      '';
    expect(row2).toContain('id="filter-year-btn"');
    expect(row2).toContain('id="filter-novedades-checkbox"');
    expect(row2.indexOf('id="filter-year-btn"')).toBeLessThan(
      row2.indexOf('id="filter-novedades-checkbox"'),
    );
    expect(row2).toContain('year-filter-head');
    expect(row2).toContain('>AÑO<');
    expect(row2).toContain('lucide-calendar-range');
    expect(row2).not.toContain('year-filter-range-badge');
    expect(otrosRow).toContain('id="filter-op-otros"');
    expect(otrosRow).not.toContain('id="filter-year-btn"');

    const activeHtml = renderPanel({
      declarationYearRange: { start: 2022, end: 2024 },
    });
    const activeYearBtn =
      activeHtml.split('id="filter-year-btn"')[1]?.split('</button>')[0] ?? '';
    expect(activeHtml).toContain('year-filter-card is-active has-range is-year-range');
    expect(activeHtml).toContain('year-filter-range-badge mono">2022-2024<');
    expect(activeYearBtn).not.toContain('year-filter-head');
    expect(activeYearBtn).not.toContain('>AÑO<');
    expect(activeYearBtn).not.toContain('lucide-calendar-range');

    const activeOnlyNewHtml = renderPanel({
      declarationYearRange: { start: 2022, end: 2024 },
      yearOnlyNewAntennas: true,
    });
    expect(activeOnlyNewHtml).toContain(
      'Filtrando por año de declaración: 2022–2024 (solo antenas nuevas)',
    );

    const activeShowAllHtml = renderPanel({
      declarationYearRange: { start: 2022, end: 2024 },
      yearShowAllAntennas: true,
    });
    expect(activeShowAllHtml).toContain(
      'Mostrando todas las antenas con resaltado de 2022–2024',
    );

    const cemeteryHtml = renderPanel({
      cemeteryMode: true,
      declarationYearRange: { start: 2023, end: 2023 },
    });
    expect(cemeteryHtml).toContain(
      'year-filter-card is-active has-range is-single-year is-disabled',
    );
    expect(cemeteryHtml).toContain('No aplicable en modo Cementerio');
  });

  it('renderiza YearRangePopover de forma segura en SSR', () => {
    const anchorRef = createRef<HTMLElement>();
    const desktopHtml = renderToStaticMarkup(
      createElement(YearRangePopover, {
        appliedRange: { start: 2022, end: 2024 },
        availableYears: new Set([2022, 2024]),
        anchorRef,
        triggerRef: anchorRef,
        isMobileView: false,
        onApply: () => {},
        onClose: () => {},
      }),
    );

    expect(desktopHtml).toContain('id="declaration-year-range-popover"');
    expect(desktopHtml).toContain('>INICIO<');
    expect(desktopHtml).toContain('>FIN<');
    expect(desktopHtml).toContain('data-year="2022"');
    expect(desktopHtml).toContain('data-year="2023"');
    expect(desktopHtml).toContain('data-year="2024"');
    expect(desktopHtml).toContain('is-empty-year');
    expect(desktopHtml).toContain('year-range-cell-dot');
    expect(desktopHtml).toContain('id="year-popover-clear-btn"');
    expect(desktopHtml).toContain('id="year-popover-show-all-btn"');
    expect(desktopHtml).toContain('>TODAS<');
    expect(desktopHtml).toContain('id="year-popover-only-new-btn"');
    expect(desktopHtml).toContain('Solo nuevas');
    expect(desktopHtml).toContain('id="year-popover-apply-btn"');
    expect(desktopHtml.indexOf('id="year-popover-clear-btn"')).toBeLessThan(
      desktopHtml.indexOf('id="year-popover-show-all-btn"'),
    );
    expect(desktopHtml.indexOf('id="year-popover-show-all-btn"')).toBeLessThan(
      desktopHtml.indexOf('id="year-popover-only-new-btn"'),
    );
    expect(desktopHtml.indexOf('id="year-popover-only-new-btn"')).toBeLessThan(
      desktopHtml.indexOf('id="year-popover-apply-btn"'),
    );
    expect(desktopHtml).toMatch(
      /id="year-popover-show-all-btn"[^>]*class="year-range-btn-show-all"[^>]*aria-pressed="false"/,
    );
    expect(desktopHtml).toMatch(
      /id="year-popover-only-new-btn"[^>]*class="year-range-btn-only-new"[^>]*aria-pressed="false"/,
    );
    expect(desktopHtml).toContain('year-range-caret');

    const activeShowAllPopoverHtml = renderToStaticMarkup(
      createElement(YearRangePopover, {
        appliedRange: { start: 2022, end: 2024 },
        appliedShowAllAntennas: true,
        appliedOnlyNewAntennas: true,
        availableYears: new Set([2022, 2024]),
        anchorRef,
        triggerRef: anchorRef,
        isMobileView: false,
        onApply: () => {},
        onClose: () => {},
      }),
    );
    expect(activeShowAllPopoverHtml).toMatch(
      /id="year-popover-show-all-btn"[^>]*class="year-range-btn-show-all is-active"[^>]*aria-pressed="true"/,
    );
    expect(activeShowAllPopoverHtml).toMatch(
      /id="year-popover-only-new-btn"[^>]*class="year-range-btn-only-new"[^>]*aria-pressed="false"/,
    );

    const activeOnlyNewPopoverHtml = renderToStaticMarkup(
      createElement(YearRangePopover, {
        appliedRange: { start: 2022, end: 2024 },
        appliedOnlyNewAntennas: true,
        availableYears: new Set([2022, 2024]),
        anchorRef,
        triggerRef: anchorRef,
        isMobileView: false,
        onApply: () => {},
        onClose: () => {},
      }),
    );
    expect(activeOnlyNewPopoverHtml).toMatch(
      /id="year-popover-show-all-btn"[^>]*class="year-range-btn-show-all"[^>]*aria-pressed="false"/,
    );
    expect(activeOnlyNewPopoverHtml).toMatch(
      /id="year-popover-only-new-btn"[^>]*class="year-range-btn-only-new is-active"[^>]*aria-pressed="true"/,
    );

    const mobileHtml = renderToStaticMarkup(
      createElement(YearRangePopover, {
        appliedRange: null,
        availableYears: new Set([2023]),
        anchorRef,
        isMobileView: true,
        onApply: () => {},
        onClose: () => {},
      }),
    );
    expect(mobileHtml).toContain('year-range-mobile-backdrop');
    expect(mobileHtml).toContain('is-compact-tabs');
    expect(mobileHtml).toContain('id="year-popover-show-all-btn"');
    expect(mobileHtml).toContain('id="year-popover-only-new-btn"');
    expect(mobileHtml).toContain('disabled=""');
    expect(mobileHtml).not.toContain('year-range-caret');
  });

  it('marca en newAntennaIds antenas cuya primera concesión está en el rango (permitiendo ampliaciones posteriores) y combina con NOVEDADES', () => {
    const antAllInRange = makeAntenna({
      id: 'ORANGE ESPAGNE, S.A.U. - 6001',
      gid: '6001',
      op: 'orange',
      opRaw: 'ORANGE ESPAGNE, S.A.U.',
      prov: 'Madrid',
      concesiones: [
        { ref: 'OO-2400001', freq: '3600.00 - 3700.00' },
        { ref: 'OO-2400002', freq: '758.00 - 788.00' },
      ],
    });
    const antFirstInRangeWithLater = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 6004',
      gid: '6004',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      prov: 'Madrid',
      concesiones: [
        { ref: 'MM-2400001', freq: '935.10 - 949.90' },
        { ref: 'MM-2500002', freq: '1805.10 - 1825.10' },
        { ref: 'MM-2600003', freq: '3460.00 - 3600.00' },
      ],
    });
    const antMixedYears = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 6002',
      gid: '6002',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      prov: 'Madrid',
      concesiones: [
        { ref: 'MM-2000001', freq: '811.00 - 821.00' },
        { ref: 'MM-2400002', freq: '3460.00 - 3600.00' },
      ],
    });
    const antWithUnknownYear = makeAntenna({
      id: 'VODAFONE ESPAÑA, S.A.U. - 6003',
      gid: '6003',
      op: 'vodafone',
      opRaw: 'VODAFONE ESPAÑA, S.A.U.',
      prov: 'Sevilla',
      concesiones: [
        { ref: 'VV-2400001', freq: '1805.10 - 1825.10' },
        { ref: 'SIN-AÑO', freq: '925.10 - 935.10' },
      ],
    });

    const ds = buildDerivedAntenasStructures(
      makeDataset([
        antAllInRange,
        antFirstInRangeWithLater,
        antMixedYears,
        antWithUnknownYear,
      ]),
    );
    const idx = buildYearMapMatchIndex(ds, { start: 2024, end: 2024 });

    expect(Array.from(idx.matchedAntennaIds).sort()).toEqual(
      [
        antAllInRange.id,
        antFirstInRangeWithLater.id,
        antMixedYears.id,
        antWithUnknownYear.id,
      ].sort(),
    );
    expect(Array.from(idx.newAntennaIds).sort()).toEqual(
      [antAllInRange.id, antFirstInRangeWithLater.id].sort(),
    );

    expect(
      buildYearMapMatchIndex(null, { start: 2024, end: 2024 }).newAntennaIds
        .size,
    ).toBe(0);

    // Combinación con NOVEDADES
    const novSet = new Set([antAllInRange.id, antMixedYears.id]);
    expect(combineScopedNewAntennaIds(undefined, undefined)).toBeUndefined();
    expect(combineScopedNewAntennaIds(novSet, undefined)).toBe(novSet);
    expect(combineScopedNewAntennaIds(undefined, idx.newAntennaIds)).toBe(
      idx.newAntennaIds,
    );
    expect(Array.from(combineScopedNewAntennaIds(novSet, idx.newAntennaIds)!)).toEqual([
      antAllInRange.id,
    ]);
  });
});

describe('yearMapFilter — futureBandMaskByAntennaId y modo TODAS', () => {
  const BIT_B7 = computeAntennaRfBandMask({ frecuencias: ['2620.00 - 2640.00'] });
  const BIT_B7_PLUS = computeAntennaRfBandMask({
    frecuencias: ['2680.00 - 2690.00'],
  });

  it('calcula futureBandMaskByAntennaId excluyendo bandas <= end, separando N28/N28+ y B7/B7+ e ignorando ref sin año', () => {
    const antMixed = makeAntenna({
      id: 'MOV-FUTURE-1',
      gid: '7001',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      prov: 'Madrid',
      lat: 40.4001,
      lon: -3.7001,
      concesiones: [
        { ref: 'MM-1800001', freq: '811.00 - 821.00' }, // B20 (2018)
        { ref: 'MM-2400002', freq: '3460.00 - 3600.00' }, // N78 (2024)
        { ref: 'MM-2500003', freq: '2620.00 - 2640.00' }, // B7 (2025)
        { ref: 'MM-2600004', freq: '25.70 - 26.70' }, // N258 (2026)
      ],
    });
    const antRepeatedB3 = makeAntenna({
      id: 'ORA-FUTURE-2',
      gid: '7002',
      op: 'orange',
      opRaw: 'ORANGE ESPAGNE, S.A.U.',
      prov: 'Valencia',
      lat: 39.4699,
      lon: -0.3763,
      concesiones: [
        { ref: 'OO-2000001', freq: '1805.10 - 1825.10' }, // B3 (2020)
        { ref: 'OO-2400002', freq: '3600.00 - 3700.00' }, // N78 (2024)
        { ref: 'OO-2500003', freq: '1825.10 - 1845.10' }, // B3 (2025, repetida)
      ],
    });
    const antN28PlusUpgrade = makeAntenna({
      id: 'VOD-FUTURE-3',
      gid: '7003',
      op: 'vodafone',
      opRaw: 'VODAFONE ESPAÑA, S.A.U.',
      prov: 'Sevilla',
      lat: 37.3891,
      lon: -5.9845,
      concesiones: [
        { ref: 'VV-2200001', freq: '758.00 - 768.00' }, // N28 (2022)
        { ref: 'VV-2500002', freq: '758.00 - 788.00' }, // N28+ (2025)
      ],
    });
    const antB7PlusUpgrade = makeAntenna({
      id: 'MOV-FUTURE-4',
      gid: '7004',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      prov: 'Bilbao',
      lat: 43.263,
      lon: -2.935,
      concesiones: [
        { ref: 'MM-1600001', freq: '2620.00 - 2640.00' }, // B7 (2016)
        { ref: 'MM-2500002', freq: '2680.00 - 2690.00' }, // B7+ (2025)
      ],
    });
    const antOldWithFutureN78 = makeAntenna({
      id: 'ORA-FUTURE-5',
      gid: '7005',
      op: 'orange',
      opRaw: 'ORANGE ESPAGNE, S.A.U.',
      prov: 'Barcelona',
      lat: 41.3874,
      lon: 2.1686,
      concesiones: [
        { ref: 'OO-1800001', freq: '811.00 - 821.00' }, // B20 (2018)
        { ref: 'OO-2500002', freq: '3600.00 - 3700.00' }, // N78 (2025)
      ],
    });
    const antUnparseableRef = makeAntenna({
      id: 'DIGI-FUTURE-6',
      gid: '7006',
      op: 'digi',
      opRaw: 'DIGI SPAIN TELECOM, S.L.',
      prov: 'Madrid',
      lat: 40.45,
      lon: -3.69,
      concesiones: [
        { ref: 'MM-2400001', freq: '1805.10 - 1825.10' }, // B3 (2024)
        { ref: 'SIN-AÑO', freq: '3600.00 - 3700.00' }, // N78 (año null)
      ],
    });

    const ds = buildDerivedAntenasStructures(
      makeDataset([
        antMixed,
        antRepeatedB3,
        antN28PlusUpgrade,
        antB7PlusUpgrade,
        antOldWithFutureN78,
        antUnparseableRef,
      ]),
    );
    const idx = buildYearMapMatchIndex(ds, { start: 2024, end: 2024 });

    expect(buildYearMapMatchIndex(null, { start: 2024, end: 2024 }).futureBandMaskByAntennaId.size).toBe(0);

    // Mixta 2018 + 2024 + 2025 + 2026
    expect(idx.yearBandMaskByAntennaId.get(antMixed.id)).toBe(BIT_N78);
    expect(idx.futureBandMaskByAntennaId.get(antMixed.id)).toBe(
      BIT_B7 | BIT_N258,
    );

    // Banda B3 repetida en 2020 y 2025 -> NO es futura
    expect(idx.yearBandMaskByAntennaId.get(antRepeatedB3.id)).toBe(BIT_N78);
    expect(idx.futureBandMaskByAntennaId.has(antRepeatedB3.id)).toBe(false);
    expect((idx.futureBandMaskByAntennaId.get(antRepeatedB3.id) ?? 0) & BIT_B3).toBe(0);

    // N28 (2022) + N28+ (2025) -> solo N28+ es futura
    expect(idx.futureBandMaskByAntennaId.get(antN28PlusUpgrade.id)).toBe(
      BIT_N28_PLUS,
    );
    expect((idx.futureBandMaskByAntennaId.get(antN28PlusUpgrade.id) ?? 0) & BIT_N28).toBe(0);

    // B7 (2016) + B7+ (2025) -> solo B7+ es futura
    expect(idx.futureBandMaskByAntennaId.get(antB7PlusUpgrade.id)).toBe(
      BIT_B7_PLUS,
    );
    expect((idx.futureBandMaskByAntennaId.get(antB7PlusUpgrade.id) ?? 0) & BIT_B7).toBe(0);

    // Antena sin concesión en 2024: fuera de matchedAntennaIds, pero con futureBandMaskByAntennaId
    expect(idx.matchedAntennaIds.has(antOldWithFutureN78.id)).toBe(false);
    expect(idx.futureBandMaskByAntennaId.get(antOldWithFutureN78.id)).toBe(
      BIT_N78,
    );

    // Concesión sin año parseable (year === null) NO entra en futureBandMaskByAntennaId
    expect(idx.matchedAntennaIds.has(antUnparseableRef.id)).toBe(true);
    expect(idx.futureBandMaskByAntennaId.has(antUnparseableRef.id)).toBe(false);
  });

  it('en modo TODAS (yearMatchedIds undefined, yearBandMaskById activo) conserva todas las antenas, acota bandas/facetas y combina con NOVEDADES', () => {
    const ant2018Only = makeAntenna({
      id: 'MOV-TODAS-2018',
      gid: '8001',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      prov: 'Sevilla',
      lat: 37.3891,
      lon: -5.9845,
      concesiones: [{ ref: 'MM-1800001', freq: '811.00 - 821.00' }], // B20 (2018)
    });
    const ant2018And2025N78 = makeAntenna({
      id: 'ORA-TODAS-2025',
      gid: '8002',
      op: 'orange',
      opRaw: 'ORANGE ESPAGNE, S.A.U.',
      prov: 'Valencia',
      lat: 39.4699,
      lon: -0.3763,
      concesiones: [
        { ref: 'OO-1800001', freq: '811.00 - 821.00' }, // B20 (2018)
        { ref: 'OO-2500002', freq: '3600.00 - 3700.00' }, // N78 (2025)
      ],
    });
    const ant2024PureN78 = makeAntenna({
      id: 'VOD-TODAS-2024-PURE',
      gid: '8003',
      op: 'vodafone',
      opRaw: 'VODAFONE ESPAÑA, S.A.U.',
      prov: 'Madrid',
      lat: 40.42,
      lon: -3.71,
      concesiones: [{ ref: 'VV-2400001', freq: '3700.00 - 3800.00' }], // N78 (2024)
    });
    const ant2024ExpandedN78 = makeAntenna({
      id: 'MOV-TODAS-2024-EXP',
      gid: '8004',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      prov: 'Madrid',
      lat: 40.45,
      lon: -3.69,
      concesiones: [
        { ref: 'MM-1800001', freq: '811.00 - 821.00' }, // B20 (2018)
        { ref: 'MM-2400002', freq: '3460.00 - 3600.00' }, // N78 (2024)
      ],
    });

    const ds = buildDerivedAntenasStructures(
      makeDataset([
        ant2018Only,
        ant2018And2025N78,
        ant2024PureN78,
        ant2024ExpandedN78,
      ]),
    );
    const idx = buildYearMapMatchIndex(ds, { start: 2024, end: 2024 });
    const todasInput = {
      derived: ds,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: [] as string[],
      yearMatchedIds: undefined,
      yearBandMaskById: idx.yearBandMaskByAntennaId,
    };

    // Sin banda seleccionada: devuelve TODAS las antenas
    expect(filterAntenas(todasInput).map((a) => a.id).sort()).toEqual(
      [
        ant2018Only.id,
        ant2018And2025N78.id,
        ant2024PureN78.id,
        ant2024ExpandedN78.id,
      ].sort(),
    );

    // Facetas sin banda ni otros filtros: bandas acotadas a 2024, operadoras/territorio sobre toda la red
    const facets = computeMapFilterFacetCounts(todasInput);
    const bandCounts = new Map(facets.availableBands.map((b) => [b.band, b.count]));
    expect(bandCounts.get('N78')).toBe(2);
    expect(bandCounts.get('B20')).toBe(0);
    expect(facets.operatorCounts.movistar).toBe(2);
    expect(facets.operatorCounts.orange).toBe(1);
    expect(facets.operatorCounts.vodafone).toBe(1);
    expect(facets.provinceCounts.get('Madrid')).toBe(2);
    expect(facets.provinceCounts.get('Sevilla')).toBe(1);
    expect(facets.provinceCounts.get('Valencia')).toBe(1);

    // selectedBands: ['N78'] -> solo antenas con N78 en 2024 (NO la de 2025)
    expect(
      filterAntenas({ ...todasInput, selectedBands: ['N78'] })
        .map((a) => a.id)
        .sort(),
    ).toEqual([ant2024PureN78.id, ant2024ExpandedN78.id].sort());

    // selectedBands: ['N78'], excludeBands: true -> oculta N78 de 2024, conserva 2018-only y 2025 N78
    expect(
      filterAntenas({
        ...todasInput,
        selectedBands: ['N78'],
        excludeBands: true,
      })
        .map((a) => a.id)
        .sort(),
    ).toEqual([ant2018Only.id, ant2018And2025N78.id].sort());

    // selectedBands: ['N78'], exclusiveBands: true -> Opción 2 (bandas completas exactas + N78 en 2024)
    expect(
      filterAntenas({
        ...todasInput,
        selectedBands: ['N78'],
        exclusiveBands: true,
      }).map((a) => a.id),
    ).toEqual([ant2024PureN78.id]);

    // Combinado TODAS + NOVEDADES: filtra por novedades e intersecta máscara de bandas con 2024
    const novMatched = new Set([ant2018And2025N78.id, ant2024PureN78.id]);
    const novMasks = new Map<string, number>([
      [ant2018And2025N78.id, BIT_N78],
      [ant2024PureN78.id, BIT_N78],
    ]);
    expect(
      filterAntenas({
        ...todasInput,
        onlyNovedades: true,
        novedadesMatchedIds: novMatched,
        novedadBandMaskById: novMasks,
      })
        .map((a) => a.id)
        .sort(),
    ).toEqual([ant2018And2025N78.id, ant2024PureN78.id].sort());
    expect(
      filterAntenas({
        ...todasInput,
        selectedBands: ['N78'],
        onlyNovedades: true,
        novedadesMatchedIds: novMatched,
        novedadBandMaskById: novMasks,
      }).map((a) => a.id),
    ).toEqual([ant2024PureN78.id]);
  });
});

function makeEliminacion(
  overrides: Partial<EliminacionRecord> &
    Pick<
      EliminacionRecord,
      'id' | 'tipo' | 'op' | 'opRaw' | 'codigo' | 'antennaId' | 'codigoBanda'
    >,
): EliminacionRecord {
  return {
    frecuencia: '935.10 - 949.90 MHz',
    ubicacion: 'Madrid',
    scannedAt: '2026-12-01T10:00:00Z',
    fecha: '01/12/2026 11:00:00',
    ...overrides,
  };
}

describe('yearMapFilter — frecuencias eliminadas como referencia de primera declaración', () => {
  it('mantiene el año de una frecuencia retirada como primera declaración para clasificar antenas nuevas', () => {
    const ant = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 0600150',
      gid: '0600150',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      prov: 'Badajoz',
      concesiones: [
        { ref: 'BABA-1100100', freq: '1805.10 - 1824.90 MHz' },
        { ref: 'BABA-1600200', freq: '3500.00 - 3590.00 MHz' },
      ],
    });
    const derived = buildDerivedAntenasStructures(makeDataset([ant]));
    const eliminaciones: EliminacionRecord[] = [
      makeEliminacion({
        id: 'del-2004',
        tipo: 'frecuencia',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        codigo: '0600150',
        antennaId: ant.id,
        codigoBanda: 'BABA-0430189',
      }),
    ];

    // Sin eliminaciones, en 2011 parecería nueva
    const withoutElim = buildYearMapMatchIndex(derived, {
      start: 2011,
      end: 2011,
    });
    expect(withoutElim.matchedAntennaIds.has(ant.id)).toBe(true);
    expect(withoutElim.newAntennaIds.has(ant.id)).toBe(true);

    // Con eliminaciones, en 2011 sigue coincidiendo por la banda activa pero NO es nueva
    const idx2011 = buildYearMapMatchIndex(
      derived,
      { start: 2011, end: 2011 },
      eliminaciones,
    );
    expect(idx2011.matchedAntennaIds.has(ant.id)).toBe(true);
    expect(idx2011.newAntennaIds.has(ant.id)).toBe(false);
    expect(idx2011.yearBandMaskByAntennaId.get(ant.id)).toBe(BIT_B3);
    expect(idx2011.futureBandMaskByAntennaId.get(ant.id)).toBe(BIT_N78);

    // En 2004 se reconoce como nueva sin atribuir bandas inactivas y marcando las activas futuras en gris
    const idx2004 = buildYearMapMatchIndex(
      derived,
      { start: 2004, end: 2004 },
      eliminaciones,
    );
    expect(idx2004.matchedAntennaIds.has(ant.id)).toBe(true);
    expect(idx2004.newAntennaIds.has(ant.id)).toBe(true);
    expect(idx2004.yearBandMaskByAntennaId.has(ant.id)).toBe(false);
    expect(idx2004.futureBandMaskByAntennaId.get(ant.id)).toBe(
      BIT_B3 | BIT_N78,
    );

    // En el rango 2004–2011 es nueva y conserva la banda activa de 2011 en verde y 2016 en gris
    const idx2004To2011 = buildYearMapMatchIndex(
      derived,
      { start: 2004, end: 2011 },
      eliminaciones,
    );
    expect(idx2004To2011.matchedAntennaIds.has(ant.id)).toBe(true);
    expect(idx2004To2011.newAntennaIds.has(ant.id)).toBe(true);
    expect(idx2004To2011.yearBandMaskByAntennaId.get(ant.id)).toBe(BIT_B3);
    expect(idx2004To2011.futureBandMaskByAntennaId.get(ant.id)).toBe(BIT_N78);
  });

  it('no incluye una frecuencia retirada si no fue la primera declaración ni si hay año activo desconocido', () => {
    const antActiveEarlier = makeAntenna({
      id: 'ANT-ACT-2004',
      gid: '2800010',
      op: 'orange',
      opRaw: 'ORANGE ESPAGNE, S.A.U.',
      prov: 'Madrid',
      lat: 40.41,
      lon: -3.7,
      concesiones: [
        { ref: 'M M -0400001', freq: '1805.10 - 1824.90 MHz' },
        { ref: 'M M -2200002', freq: '3500.00 - 3590.00 MHz' },
      ],
    });
    const antRemovedEarlier = makeAntenna({
      id: 'ANT-REM-2004',
      gid: '2800020',
      op: 'orange',
      opRaw: 'ORANGE ESPAGNE, S.A.U.',
      prov: 'Madrid',
      lat: 40.42,
      lon: -3.71,
      concesiones: [
        { ref: 'M M -1100001', freq: '1805.10 - 1824.90 MHz' },
        { ref: 'M M -2200002', freq: '3500.00 - 3590.00 MHz' },
      ],
    });
    const antUnknownActive = makeAntenna({
      id: 'ANT-UNK-YEAR',
      gid: '2800030',
      op: 'orange',
      opRaw: 'ORANGE ESPAGNE, S.A.U.',
      prov: 'Madrid',
      lat: 40.43,
      lon: -3.72,
      concesiones: [
        { ref: '', freq: '1805.10 - 1824.90 MHz' },
        { ref: 'M M -1100001', freq: '3500.00 - 3590.00 MHz' },
      ],
    });
    const derived = buildDerivedAntenasStructures(
      makeDataset([antActiveEarlier, antRemovedEarlier, antUnknownActive]),
    );
    const eliminaciones: EliminacionRecord[] = [
      makeEliminacion({
        id: 'del-mid-active',
        tipo: 'frecuencia',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        codigo: '2800010',
        antennaId: antActiveEarlier.id,
        codigoBanda: 'M M -1500001',
      }),
      makeEliminacion({
        id: 'del-first-2004',
        tipo: 'frecuencia',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        codigo: '2800020',
        antennaId: antRemovedEarlier.id,
        codigoBanda: 'M M -0400001',
      }),
      makeEliminacion({
        id: 'del-mid-2015',
        tipo: 'frecuencia',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        codigo: '2800020',
        antennaId: antRemovedEarlier.id,
        codigoBanda: 'M M -1500002',
      }),
      makeEliminacion({
        id: 'del-unk-2004',
        tipo: 'frecuencia',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        codigo: '2800030',
        antennaId: antUnknownActive.id,
        codigoBanda: 'M M -0400003',
      }),
    ];

    const idx2015 = buildYearMapMatchIndex(
      derived,
      { start: 2015, end: 2015 },
      eliminaciones,
    );
    expect(idx2015.matchedAntennaIds.has(antActiveEarlier.id)).toBe(false);
    expect(idx2015.newAntennaIds.has(antActiveEarlier.id)).toBe(false);
    expect(idx2015.matchedAntennaIds.has(antRemovedEarlier.id)).toBe(false);
    expect(idx2015.newAntennaIds.has(antRemovedEarlier.id)).toBe(false);

    const idx2004 = buildYearMapMatchIndex(
      derived,
      { start: 2004, end: 2004 },
      eliminaciones,
    );
    expect(idx2004.matchedAntennaIds.has(antUnknownActive.id)).toBe(false);
    expect(idx2004.newAntennaIds.has(antUnknownActive.id)).toBe(false);
  });

  it('resuelve mergedGids sin colisión entre operadores, ignora registros inválidos/tipo antena y omite antenas sin concesiones', () => {
    const movistarMerged = makeAntenna({
      id: 'MOV-2800100',
      gid: '2800100',
      mergedGids: ['2800100', '2800100-B'],
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      prov: 'Madrid',
      lat: 40.44,
      lon: -3.73,
      concesiones: [{ ref: 'M M -1300100', freq: '1805.10 - 1824.90 MHz' }],
    });
    const vodafoneSameGid = makeAntenna({
      id: 'VF-2800100',
      gid: '2800100',
      op: 'vodafone',
      opRaw: 'VODAFONE ESPAÑA, S.A.U.',
      prov: 'Madrid',
      lat: 40.44,
      lon: -3.73,
      concesiones: [{ ref: 'M M -1300101', freq: '1805.10 - 1824.90 MHz' }],
    });
    const antIgnoredRecords = makeAntenna({
      id: 'MOV-IGNORED',
      gid: '2800200',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      prov: 'Madrid',
      lat: 40.45,
      lon: -3.74,
      concesiones: [{ ref: 'M M -1300200', freq: '1805.10 - 1824.90 MHz' }],
    });
    const antUnscanned = makeAntenna({
      id: 'MOV-UNSCANNED',
      gid: '2800300',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      prov: 'Madrid',
      lat: 40.46,
      lon: -3.75,
      concesiones: [],
    });

    const derived = buildDerivedAntenasStructures(
      makeDataset([
        movistarMerged,
        vodafoneSameGid,
        antIgnoredRecords,
        antUnscanned,
      ]),
    );
    const eliminaciones: EliminacionRecord[] = [
      makeEliminacion({
        id: 'del-merged',
        tipo: 'frecuencia',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        codigo: '2800100-B',
        antennaId: 'OLD-MOV-2800100-B',
        codigoBanda: 'M M -0400100',
      }),
      makeEliminacion({
        id: 'del-empty-code',
        tipo: 'frecuencia',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        codigo: '2800200',
        antennaId: antIgnoredRecords.id,
        codigoBanda: '',
      }),
      makeEliminacion({
        id: 'del-invalid-code',
        tipo: 'frecuencia',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        codigo: '2800200',
        antennaId: antIgnoredRecords.id,
        codigoBanda: 'SIN-AÑO',
      }),
      makeEliminacion({
        id: 'del-antena-type',
        tipo: 'antena',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        codigo: '2800200',
        antennaId: antIgnoredRecords.id,
        codigoBanda: 'M M -0400200',
      }),
      makeEliminacion({
        id: 'del-unscanned',
        tipo: 'frecuencia',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        codigo: '2800300',
        antennaId: antUnscanned.id,
        codigoBanda: 'M M -0400300',
      }),
    ];

    const idx2013 = buildYearMapMatchIndex(
      derived,
      { start: 2013, end: 2013 },
      eliminaciones,
    );
    expect(idx2013.matchedAntennaIds.has(movistarMerged.id)).toBe(true);
    expect(idx2013.newAntennaIds.has(movistarMerged.id)).toBe(false);
    expect(idx2013.matchedAntennaIds.has(vodafoneSameGid.id)).toBe(true);
    expect(idx2013.newAntennaIds.has(vodafoneSameGid.id)).toBe(true);
    expect(idx2013.matchedAntennaIds.has(antIgnoredRecords.id)).toBe(true);
    expect(idx2013.newAntennaIds.has(antIgnoredRecords.id)).toBe(true);
    expect(idx2013.matchedAntennaIds.has(antUnscanned.id)).toBe(false);
    expect(idx2013.newAntennaIds.has(antUnscanned.id)).toBe(false);

    const idx2004 = buildYearMapMatchIndex(
      derived,
      { start: 2004, end: 2004 },
      eliminaciones,
    );
    expect(idx2004.matchedAntennaIds.has(movistarMerged.id)).toBe(true);
    expect(idx2004.newAntennaIds.has(movistarMerged.id)).toBe(true);
    expect(idx2004.matchedAntennaIds.has(vodafoneSameGid.id)).toBe(false);
    expect(idx2004.matchedAntennaIds.has(antIgnoredRecords.id)).toBe(false);
    expect(idx2004.matchedAntennaIds.has(antUnscanned.id)).toBe(false);
  });
});
