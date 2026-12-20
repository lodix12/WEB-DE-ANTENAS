import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FilterPanel } from '../components/ui/FilterPanel';
import { NovedadesDateRangePopover } from '../components/ui/NovedadesDateRangePopover';
import {
  buildDerivedAntenasStructures,
  computeMapFilterFacetCounts,
  filterAntenas,
} from '../hooks/useAntenasData';
import {
  OPERATOR_META,
  OPERATOR_ORDER,
  type AntenasDataset,
  type AntennaRecord,
  type NovedadRecord,
  type OperatorKey,
} from '../types/antena';
import {
  buildCalendarMonthCells,
  buildNovedadesMapMatchIndex,
  collectAvailableNovedadesDates,
  extractNovedadMadridIsoDate,
  formatIsoDateToDmy,
  getDefaultNovedadesDateRange,
  getSelectableCalendarYears,
  getTodayMadridIsoDate,
  isDefaultNovedadesDateRange,
  isValidIsoDate,
  normalizeNovedadesDateRange,
  shiftIsoDateDays,
} from './novedadesMapFilter';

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

function makeNovedad(
  overrides: Partial<NovedadRecord> &
    Pick<
      NovedadRecord,
      'id' | 'tipo' | 'op' | 'opRaw' | 'codigo' | 'antennaId' | 'scannedAt' | 'fecha'
    >,
): NovedadRecord {
  return {
    codigoBanda: '',
    frecuencia: '',
    ubicacion: 'MADRID',
    prov: 'MADRID',
    ...overrides,
  };
}

describe('novedadesMapFilter — fechas Europe/Madrid y calendario', () => {
  it('calcula hoy y el rango por defecto de 7 días naturales en hora de España', () => {
    // 2026-12-01 23:15 UTC equivale al 2026-12-02 00:15 en Europe/Madrid
    const madridMidnightCross = new Date('2026-12-01T23:15:00Z');
    expect(getTodayMadridIsoDate(madridMidnightCross)).toBe('2026-12-02');

    const defaultRange = getDefaultNovedadesDateRange(madridMidnightCross);
    expect(defaultRange).toEqual({ start: '2026-11-26', end: '2026-12-02' });
    expect(isDefaultNovedadesDateRange(null, madridMidnightCross)).toBe(true);
    expect(isDefaultNovedadesDateRange(defaultRange, madridMidnightCross)).toBe(true);
    expect(
      isDefaultNovedadesDateRange(
        { start: '2026-11-20', end: '2026-12-02' },
        madridMidnightCross,
      ),
    ).toBe(false);
  });

  it('valida fechas ISO, desplaza días sin errores DST/bisiestos y formatea DD/MM/YYYY', () => {
    expect(isValidIsoDate('2026-12-02')).toBe(true);
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2026-02-29')).toBe(false);
    expect(isValidIsoDate('2026-13-01')).toBe(false);

    expect(shiftIsoDateDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftIsoDateDays('2024-03-01', -1)).toBe('2024-02-29');
    expect(shiftIsoDateDays('2026-01-02', -5)).toBe('2025-12-28');
    expect(formatIsoDateToDmy('2026-11-26')).toBe('26/11/2026');
    expect(
      normalizeNovedadesDateRange({ start: '2026-12-02', end: '2026-11-26' }),
    ).toEqual({ start: '2026-11-26', end: '2026-12-02' });
  });

  it('extrae el día Europe/Madrid de filas de novedades y construye cuadrícula lunes-domingo', () => {
    const row = makeNovedad({
      id: 'ant:1',
      tipo: 'antena',
      op: 'vodafone',
      opRaw: 'VODAFONE ESPAÑA, S.A.U.',
      codigo: '207949',
      antennaId: 'VODAFONE ESPAÑA, S.A.U. - 207949',
      scannedAt: '2026-12-01T23:09:10Z',
      fecha: '02/12/2026 00:09:10',
    });
    expect(extractNovedadMadridIsoDate(row)).toBe('2026-12-02');
    expect(Array.from(collectAvailableNovedadesDates([row]))).toEqual([
      '2026-12-02',
    ]);

    // Diciembre 2026 empieza en martes (1 hueco el lunes) y tiene 31 días -> 35 celdas (5 filas de 7)
    const dec2026 = buildCalendarMonthCells(2026, 11);
    expect(dec2026.length).toBe(35);
    expect(dec2026[0]).toEqual({ iso: null, day: null });
    expect(dec2026[1]).toEqual({ iso: '2026-12-01', day: 1 });
    expect(dec2026[31]).toEqual({ iso: '2026-12-31', day: 31 });
    expect(dec2026[34]).toEqual({ iso: null, day: null });

    expect(
      getSelectableCalendarYears(
        new Set(['2026-11-17', '2026-12-02']),
        '2026-12-02',
        '2026-11-26',
        '2026-12-02',
      ),
    ).toEqual([2025, 2026]);
  });
});

describe('novedadesMapFilter — filtrado en mapa a nivel banda de novedad y fusión de GIDs', () => {
  const antA = makeAntenna({
    id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 1001',
    gid: '1001',
    op: 'movistar',
    opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
    prov: 'Madrid',
    // Ya tenía N78 hace meses y recibe B20 como novedad reciente
    concesiones: [
      { ref: 'M-N78-OLD', freq: '3460.00 - 3600.00' },
      { ref: 'M-B20-NEW', freq: '811.00 - 821.00' },
    ],
  });

  const antB = makeAntenna({
    id: 'ORANGE ESPAGNE, S.A.U. - 2002',
    gid: '2002',
    mergedGids: ['2002', '2002B'],
    op: 'orange',
    opRaw: 'ORANGE ESPAGNE, S.A.U.',
    prov: 'Barcelona',
    // Antena fusionada que recibe N78 por su GID absorbido 2002B
    concesiones: [{ ref: 'O-N78-NEW', freq: '3600.00 - 3700.00' }],
  });

  const antC = makeAntenna({
    id: 'VODAFONE ESPAÑA, S.A.U. - 3003',
    gid: '3003',
    op: 'vodafone',
    opRaw: 'VODAFONE ESPAÑA, S.A.U.',
    prov: 'Madrid',
    // Antena nueva con N28+ y N78
    concesiones: [
      { ref: 'V-N28P', freq: '758.00 - 788.00' },
      { ref: 'V-N78', freq: '3700.00 - 3800.00' },
    ],
  });

  // Otra operadora compartiendo GID 2002B para comprobar que el fallback por mergedGid NO colisiona
  const antDigiSharedGid = makeAntenna({
    id: 'DIGI SPAIN TELECOM, S.L. - 2002B',
    gid: '2002B',
    op: 'digi',
    opRaw: 'DIGI SPAIN TELECOM, S.L.',
    prov: 'Barcelona',
    concesiones: [{ ref: 'D-N78', freq: '3500.00 - 3550.00' }],
  });

  const antOld = makeAntenna({
    id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 9999',
    gid: '9999',
    op: 'movistar',
    opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
    prov: 'Sevilla',
    concesiones: [{ ref: 'M-OLD', freq: '3460.00 - 3600.00' }],
  });

  const derived = buildDerivedAntenasStructures(
    makeDataset([antDigiSharedGid, antA, antB, antC, antOld]),
  );

  const novedades: NovedadRecord[] = [
    // Antena A: B20 nueva el 30/11/2026 (su N78 era antigua)
    makeNovedad({
      id: 'freq:A:B20',
      tipo: 'frecuencia',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      codigo: '1001',
      antennaId: antA.id,
      codigoBanda: 'M-B20-NEW',
      frecuencia: '811.00 - 821.00 MHz',
      scannedAt: '2026-11-30T10:00:00Z',
      fecha: '30/11/2026 11:00:00',
    }),
    // Antena B: novedad grabada antes de fusión con antennaId antiguo (GID 2002B -> mergedGids de Orange 2002)
    makeNovedad({
      id: 'freq:B:N78',
      tipo: 'frecuencia',
      op: 'orange',
      opRaw: 'ORANGE ESPAGNE, S.A.U.',
      codigo: '2002B',
      antennaId: 'ORANGE ESPAGNE, S.A.U. - 2002B',
      codigoBanda: 'O-N78-NEW',
      frecuencia: '3600.00 - 3700.00 MHz',
      scannedAt: '2026-12-01T23:10:00Z',
      fecha: '02/12/2026 00:10:00',
    }),
    // Antena C: nueva antena + N28+ y N78 el 27/11/2026
    makeNovedad({
      id: 'ant:C',
      tipo: 'antena',
      op: 'vodafone',
      opRaw: 'VODAFONE ESPAÑA, S.A.U.',
      codigo: '3003',
      antennaId: antC.id,
      scannedAt: '2026-11-27T08:00:00Z',
      fecha: '27/11/2026 09:00:00',
    }),
    makeNovedad({
      id: 'freq:C:N28P',
      tipo: 'frecuencia',
      op: 'vodafone',
      opRaw: 'VODAFONE ESPAÑA, S.A.U.',
      codigo: '3003',
      antennaId: antC.id,
      codigoBanda: 'V-N28P',
      frecuencia: '758.00 - 788.00 MHz',
      scannedAt: '2026-11-27T08:00:00Z',
      fecha: '27/11/2026 09:00:00',
    }),
    makeNovedad({
      id: 'freq:C:N78',
      tipo: 'frecuencia',
      op: 'vodafone',
      opRaw: 'VODAFONE ESPAÑA, S.A.U.',
      codigo: '3003',
      antennaId: antC.id,
      codigoBanda: 'V-N78',
      frecuencia: '3700.00 - 3800.00 MHz',
      scannedAt: '2026-11-27T08:00:00Z',
      fecha: '27/11/2026 09:00:00',
    }),
    // Antena antigua fuera del rango de últimos 7 días (18/11/2026)
    makeNovedad({
      id: 'ant:OLD',
      tipo: 'antena',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      codigo: '9999',
      antennaId: antOld.id,
      scannedAt: '2026-11-18T10:00:00Z',
      fecha: '18/11/2026 11:00:00',
    }),
  ];

  it('filtra por rango de fechas y resuelve mergedGids por operadora sin colisiones', () => {
    const idx = buildNovedadesMapMatchIndex(derived, novedades, {
      start: '2026-11-26',
      end: '2026-12-02',
    });

    expect(Array.from(idx.matchedAntennaIds).sort()).toEqual(
      [antA.id, antB.id, antC.id].sort(),
    );
    expect(idx.matchedAntennaIds.has(antDigiSharedGid.id)).toBe(false);
    expect(idx.matchedAntennaIds.has(antOld.id)).toBe(false);

    // Rango personalizado anterior: solo incluye antOld (18/11)
    const oldIdx = buildNovedadesMapMatchIndex(derived, novedades, {
      start: '2026-11-17',
      end: '2026-11-20',
    });
    expect(Array.from(oldIdx.matchedAntennaIds)).toEqual([antOld.id]);
  });

  it('combina NOVEDADES con bandas a nivel de banda nueva (incluyendo Exclusivamente, Excluir y facetas)', () => {
    const idx = buildNovedadesMapMatchIndex(derived, novedades, {
      start: '2026-11-26',
      end: '2026-12-02',
    });

    // Sin bandas seleccionadas -> todas las antenas con novedad en el rango (A, B, C)
    const allNov = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: [],
      onlyNovedades: true,
      novedadesMatchedIds: idx.matchedAntennaIds,
      novedadBandMaskById: idx.novedadBandMaskByAntennaId,
    });
    expect(allNov.map((a) => a.id).sort()).toEqual([antA.id, antB.id, antC.id].sort());

    // Con N78 marcado -> SOLO B y C (NO A, aunque A ya tenía N78 antigua)
    const novN78 = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['N78'],
      onlyNovedades: true,
      novedadesMatchedIds: idx.matchedAntennaIds,
      novedadBandMaskById: idx.novedadBandMaskByAntennaId,
    });
    expect(novN78.map((a) => a.id).sort()).toEqual([antB.id, antC.id].sort());

    // Con N78 + Exclusivamente (Opción 2: conjunto exacto sobre toda la antena y >=1 banda en novedades) -> SOLO B
    // (C también tiene N28+, y A también tiene B20 aunque su N78 fuera antigua)
    const novN78Exclusive = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['N78'],
      exclusiveBands: true,
      onlyNovedades: true,
      novedadesMatchedIds: idx.matchedAntennaIds,
      novedadBandMaskById: idx.novedadBandMaskByAntennaId,
    });
    expect(novN78Exclusive.map((a) => a.id)).toEqual([antB.id]);

    // Con B20 + Exclusivamente -> ninguna (antA también tiene N78 antigua en su conjunto completo)
    const novB20Exclusive = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['B20'],
      exclusiveBands: true,
      onlyNovedades: true,
      novedadesMatchedIds: idx.matchedAntennaIds,
      novedadBandMaskById: idx.novedadBandMaskByAntennaId,
    });
    expect(novB20Exclusive).toEqual([]);

    // Con N78 + B20 + Exclusivamente -> SOLO A (su conjunto completo es N78|B20 y B20 está en novedades)
    const novN78B20Exclusive = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['N78', 'B20'],
      exclusiveBands: true,
      onlyNovedades: true,
      novedadesMatchedIds: idx.matchedAntennaIds,
      novedadBandMaskById: idx.novedadBandMaskByAntennaId,
    });
    expect(novN78B20Exclusive.map((a) => a.id)).toEqual([antA.id]);

    // Con N78 + Exclusivamente + Excluir -> oculta B (única con solo N78 completo y N78 nueva), deja A y C
    const novN78ExclusiveExclude = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['N78'],
      exclusiveBands: true,
      excludeBands: true,
      onlyNovedades: true,
      novedadesMatchedIds: idx.matchedAntennaIds,
      novedadBandMaskById: idx.novedadBandMaskByAntennaId,
    });
    expect(novN78ExclusiveExclude.map((a) => a.id).sort()).toEqual(
      [antA.id, antC.id].sort(),
    );

    // Con B20 + Excluir -> oculta A (novedad B20), deja B y C
    const novExcludeB20 = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['B20'],
      excludeBands: true,
      onlyNovedades: true,
      novedadesMatchedIds: idx.matchedAntennaIds,
      novedadBandMaskById: idx.novedadBandMaskByAntennaId,
    });
    expect(novExcludeB20.map((a) => a.id).sort()).toEqual([antB.id, antC.id].sort());

    // Con N28 marcado -> coincide con N28+ de C
    const novN28 = filterAntenas({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: ['N28'],
      onlyNovedades: true,
      novedadesMatchedIds: idx.matchedAntennaIds,
      novedadBandMaskById: idx.novedadBandMaskByAntennaId,
    });
    expect(novN28.map((a) => a.id)).toEqual([antC.id]);

    // Contadores facetados reflejan bandas nuevas (N78 = 2, B20 = 1, N28 = 1, N28+ = 1)
    const facets = computeMapFilterFacetCounts({
      derived,
      searchQuery: '',
      selectedProvince: '',
      activeOperators: [...OPERATOR_ORDER],
      selectedBands: [],
      onlyNovedades: true,
      novedadesMatchedIds: idx.matchedAntennaIds,
      novedadBandMaskById: idx.novedadBandMaskByAntennaId,
    });
    const bandMap = new Map(facets.availableBands.map((b) => [b.band, b.count]));
    expect(bandMap.get('N78')).toBe(2);
    expect(bandMap.get('B20')).toBe(1);
    expect(bandMap.get('N28')).toBe(1);
    expect(bandMap.get('N28+')).toBe(1);
    expect(facets.operatorCounts.movistar).toBe(1);
    expect(facets.operatorCounts.orange).toBe(1);
    expect(facets.operatorCounts.vodafone).toBe(1);
    expect(facets.operatorCounts.digi).toBe(0);
  });
});

describe('FilterPanel & NovedadesDateRangePopover — SSR, estilos Versión 3 y móvil con pestañas', () => {
  const sampleDerived = buildDerivedAntenasStructures(
    makeDataset([
      makeAntenna({
        id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 1001',
        gid: '1001',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        prov: 'Madrid',
        concesiones: [{ ref: 'M-1', freq: '3460.00 - 3600.00' }],
      }),
    ]),
  );

  it('renderiza Excluir y NOVEDADES minimalista con icono calendario y puntito solo en rango personalizado', async () => {
    const renderPanel = (overrides: Partial<Parameters<typeof FilterPanel>[0]> = {}) =>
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

    const defaultHtml = renderPanel();
    const excludeRowHtml =
      defaultHtml.split('class="bands-exclude-actions-row"')[1]?.split('</section>')[0] ??
      '';

    expect(excludeRowHtml).toContain('id="filter-year-btn"');
    expect(excludeRowHtml).toContain('id="filter-novedades-checkbox"');
    expect(excludeRowHtml).toContain('>NOVEDADES<');
    expect(excludeRowHtml).toContain('id="filter-novedades-calendar-btn"');
    expect(excludeRowHtml).toContain('id="filter-bands-exclude-checkbox"');
    expect(excludeRowHtml.indexOf('id="filter-year-btn"')).toBeLessThan(
      excludeRowHtml.indexOf('id="filter-novedades-checkbox"'),
    );
    expect(excludeRowHtml.indexOf('id="filter-novedades-calendar-btn"')).toBeLessThan(
      excludeRowHtml.indexOf('id="filter-bands-exclude-checkbox"'),
    );
    expect(excludeRowHtml.indexOf('>NOVEDADES<')).toBeLessThan(
      excludeRowHtml.indexOf('id="filter-novedades-calendar-btn"'),
    );
    expect(excludeRowHtml).not.toContain('novedades-calendar-custom-dot');

    const customHtml = renderPanel({
      onlyNovedades: true,
      novedadesDateRange: { start: '2026-11-18', end: '2026-11-25' },
    });
    expect(customHtml).toContain('novedades-filter-row is-active');
    expect(customHtml).toContain('novedades-calendar-custom-dot');

    // Verificar estilos CSS: borde rojo en Excluir (y min-width solo fuera del grupo compacto U/∉/Y), borde amarillo en NOVEDADES
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const css = readFileSync(new URL('../styles/index.css', import.meta.url), 'utf-8');
    expect(css).toMatch(/\.bands-exclusive-row\.bands-exclude-row:not\(\.band-mode-toggle-btn\)\s*\{[^}]*min-width:\s*80px;/s);
    expect(css).toMatch(/\.bands-exclusive-row\.bands-exclude-row\s*\{[^}]*border-color:\s*#dc2626;/s);
    expect(css).toMatch(/\[data-theme='dark'\]\s+\.bands-exclusive-row\.bands-exclude-row\s*\{[^}]*border-color:\s*#ef4444;/s);
    expect(css).toMatch(/\.bands-exclusive-row\.novedades-filter-row\s*\{[^}]*border-color:\s*#eab308;/s);
    expect(css).toMatch(/\[data-theme='dark'\]\s+\.bands-exclusive-row\.novedades-filter-row\s*\{[^}]*border-color:\s*#facc15;/s);
  });

  it('renderiza el popover dual INICIO/FIN en escritorio y con pestañas Inicio/Fin en móvil', () => {
    const anchorRef = createRef<HTMLElement>();
    const availableDates = new Set(['2026-11-26', '2026-12-01']);

    const desktopHtml = renderToStaticMarkup(
      createElement(NovedadesDateRangePopover, {
        appliedRange: { start: '2026-11-26', end: '2026-12-02' },
        availableDates,
        anchorRef,
        isMobileView: false,
        onApply: () => {},
        onClose: () => {},
      }),
    );

    expect(desktopHtml).toContain('id="novedades-date-range-popover"');
    expect(desktopHtml).toContain('>INICIO<');
    expect(desktopHtml).toContain('>FIN<');
    expect(desktopHtml).toContain('id="novedades-cal-year-start"');
    expect(desktopHtml).toContain('id="novedades-cal-year-end"');
    expect(desktopHtml).toContain('26/11/2026 – 02/12/2026');
    expect(desktopHtml).not.toContain('id="novedades-cal-last7-btn"');
    expect(desktopHtml).not.toContain('Últimos 7 días');
    expect(desktopHtml).toContain('id="novedades-cal-only-new-btn"');
    expect(desktopHtml).toContain('Solo nuevas');
    expect(desktopHtml).toContain('Aplicar');
    expect(
      desktopHtml.indexOf('id="novedades-cal-only-new-btn"'),
    ).toBeLessThan(desktopHtml.indexOf('id="novedades-cal-apply-btn"'));
    expect(desktopHtml).toMatch(
      /id="novedades-cal-only-new-btn"[^>]*class="novedades-cal-only-new-btn"[^>]*aria-pressed="false"/,
    );
    expect(desktopHtml).toContain('novedades-cal-day-dot');
    expect(desktopHtml).toContain('novedades-cal-caret');
    expect(desktopHtml).not.toContain('novedades-cal-mobile-tabs');

    const activeOnlyNewHtml = renderToStaticMarkup(
      createElement(NovedadesDateRangePopover, {
        appliedRange: { start: '2026-11-26', end: '2026-12-02' },
        appliedOnlyNewAntennas: true,
        availableDates,
        anchorRef,
        isMobileView: false,
        onApply: () => {},
        onClose: () => {},
      }),
    );
    expect(activeOnlyNewHtml).toMatch(
      /id="novedades-cal-only-new-btn"[^>]*class="novedades-cal-only-new-btn is-active"[^>]*aria-pressed="true"/,
    );

    const mobileHtml = renderToStaticMarkup(
      createElement(NovedadesDateRangePopover, {
        appliedRange: { start: '2026-11-26', end: '2026-12-02' },
        availableDates,
        anchorRef,
        isMobileView: true,
        onApply: () => {},
        onClose: () => {},
      }),
    );

    expect(mobileHtml).toContain('is-compact-tabs');
    expect(mobileHtml).toContain('id="novedades-cal-tab-start"');
    expect(mobileHtml).toContain('id="novedades-cal-tab-end"');
    expect(mobileHtml).toContain('id="novedades-cal-only-new-btn"');
    expect(mobileHtml).not.toContain('novedades-cal-caret');
  });

  it('muestra el indicador personalizado y tooltip cuando novedadesOnlyNewAntennas está activo', () => {
    const html = renderToStaticMarkup(
      createElement(FilterPanel, {
        derived: sampleDerived,
        filteredAntenas: sampleDerived.dataset.antenas,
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
        onlyNovedades: true,
        novedadesOnlyNewAntennas: true,
        onOnlyNovedadesChange: () => {},
        novedadesDateRange: null,
        onApplyNovedadesDateRange: () => {},
        availableNovedadesDates: new Set<string>(),
        novedadesStatus: 'ready',
        activeOperators: [...OPERATOR_ORDER],
        onToggleOperator: () => {},
        onSelectAllOperators: () => {},
        onClearAllOperators: () => {},
        hasActiveFilters: true,
        onResetFilters: () => {},
        onFlyTo: () => {},
      }),
    );
    expect(html).toContain('novedades-calendar-custom-dot');
    expect(html).toContain('Últimos 7 días · Solo antenas nuevas');
    expect(html).toContain('Mostrar solo antenas nuevas en los últimos 7 días');
  });

  it('marca en newAntennaIds solo antenas nuevas (tipo="antena") dentro del rango, incluyendo mergedGids', () => {
    const antFreqOnly = makeAntenna({
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 5101',
      gid: '5101',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      prov: 'Madrid',
      concesiones: [{ ref: 'M-2600001', freq: '811.00 - 821.00' }],
    });
    const antBrandNew = makeAntenna({
      id: 'ORANGE ESPAGNE, S.A.U. - 5202',
      gid: '5202',
      mergedGids: ['5202', '5202B'],
      op: 'orange',
      opRaw: 'ORANGE ESPAGNE, S.A.U.',
      prov: 'Valencia',
      concesiones: [{ ref: 'O-2600002', freq: '3600.00 - 3700.00' }],
    });
    const antOldRange = makeAntenna({
      id: 'VODAFONE ESPAÑA, S.A.U. - 5303',
      gid: '5303',
      op: 'vodafone',
      opRaw: 'VODAFONE ESPAÑA, S.A.U.',
      prov: 'Sevilla',
      concesiones: [{ ref: 'V-2600003', freq: '1805.10 - 1825.10' }],
    });

    const ds = buildDerivedAntenasStructures(
      makeDataset([antFreqOnly, antBrandNew, antOldRange]),
    );
    const novs: NovedadRecord[] = [
      makeNovedad({
        id: 'freq:5101:B20',
        tipo: 'frecuencia',
        op: 'movistar',
        opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
        codigo: '5101',
        antennaId: antFreqOnly.id,
        codigoBanda: 'M-2600001',
        frecuencia: '811.00 - 821.00 MHz',
        scannedAt: '2026-12-01T10:00:00Z',
        fecha: '01/12/2026 11:00:00',
      }),
      makeNovedad({
        id: 'ant:5202B',
        tipo: 'antena',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        codigo: '5202B',
        antennaId: 'ORANGE ESPAGNE, S.A.U. - 5202B',
        scannedAt: '2026-12-01T10:00:00Z',
        fecha: '01/12/2026 11:00:00',
      }),
      makeNovedad({
        id: 'freq:5202B:N78',
        tipo: 'frecuencia',
        op: 'orange',
        opRaw: 'ORANGE ESPAGNE, S.A.U.',
        codigo: '5202B',
        antennaId: 'ORANGE ESPAGNE, S.A.U. - 5202B',
        codigoBanda: 'O-2600002',
        frecuencia: '3600.00 - 3700.00 MHz',
        scannedAt: '2026-12-01T10:00:00Z',
        fecha: '01/12/2026 11:00:00',
      }),
      makeNovedad({
        id: 'ant:5303',
        tipo: 'antena',
        op: 'vodafone',
        opRaw: 'VODAFONE ESPAÑA, S.A.U.',
        codigo: '5303',
        antennaId: antOldRange.id,
        scannedAt: '2026-11-10T10:00:00Z',
        fecha: '10/11/2026 11:00:00',
      }),
    ];

    const idx = buildNovedadesMapMatchIndex(ds, novs, {
      start: '2026-11-26',
      end: '2026-12-02',
    });

    expect(Array.from(idx.newAntennaIds)).toEqual([antBrandNew.id]);
    expect(idx.newAntennaIds.has(antFreqOnly.id)).toBe(false);
    expect(idx.newAntennaIds.has(antOldRange.id)).toBe(false);
    expect(idx.novedadBandMaskByAntennaId.has(antBrandNew.id)).toBe(true);
    expect(idx.novedadBandMaskByAntennaId.has(antFreqOnly.id)).toBe(true);
  });

  it('conecta newAntennaIds en MapaView/AntenasMap preservando el borde de mapa de Cartel 5G y Micro', async () => {
    const fsSpecifier = ['node', 'fs'].join(':');
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const mapaViewSrc = readFileSync(
      new URL('../views/MapaView.tsx', import.meta.url),
      'utf-8',
    );
    const antenasMapSrc = readFileSync(
      new URL('../components/map/AntenasMap.tsx', import.meta.url),
      'utf-8',
    );

    expect(mapaViewSrc).toContain('combineScopedNewAntennaIds');
    expect(mapaViewSrc).toMatch(
      /newAntennaIds=\{\s*cemeteryMode\s*\?\s*undefined\s*:\s*activeScopedNewAntennaIds\s*\}/s,
    );
    expect(antenasMapSrc).toContain('NEW_ANTENNA_BORDER_COLOR_LIGHT');
    expect(antenasMapSrc).toContain('NEW_ANTENNA_BORDER_COLOR_DARK');
    expect(antenasMapSrc).toContain('buildUnclusteredStrokeColorExpr');
    expect(antenasMapSrc).toMatch(/newOpMask\s*!==\s*0\s*&&\s*!site\.isMicro/);
    expect(antenasMapSrc).toMatch(
      /hasAnyNewOp\s*\?\s*newBorderVariant\s*:\s*'default'/,
    );
    expect(antenasMapSrc).toMatch(
      /id:\s*LAYER_UNCLUSTERED_CARTEL_5G,[\s\S]*?'icon-image':\s*CARTEL_5G_ICON_KEY/,
    );
    expect(antenasMapSrc).toMatch(
      /id:\s*LAYER_UNCLUSTERED_MICRO,[\s\S]*?'circle-stroke-color':\s*MICRO_BORDER_COLOR/,
    );
  });

  it('soporta "trozo de queso" verde fosforito en antenas multioperador mixtas (máscara, clave y trazos Canvas)', async () => {
    const fsSpecifier = ['node', 'fs'].join(':');
    const moduleSpecifier = ['node', 'module'].join(':');
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const { stripTypeScriptTypes } = (await import(
      /* @vite-ignore */ moduleSpecifier
    )) as {
      stripTypeScriptTypes: (code: string) => string;
    };
    const antenasMapSrc = readFileSync(
      new URL('../components/map/AntenasMap.tsx', import.meta.url),
      'utf-8',
    );
    const extractFn = (name: string): string => {
      const marker = `\nfunction ${name}(`;
      const rawStart = antenasMapSrc.indexOf(marker);
      expect(rawStart).toBeGreaterThan(-1);
      const start = rawStart + 1;
      const end = antenasMapSrc.indexOf('\n}\n', start);
      expect(end).toBeGreaterThan(start);
      return antenasMapSrc.slice(start, end + 2);
    };

    const rawSnippet = [
      extractFn('isValidOperatorKey'),
      extractFn('resolveMultiOperatorIconSpec'),
      extractFn('parseMultiOperatorIconKey'),
      extractFn('isSiteTotallyNew'),
      extractFn('computeSiteNewOperatorMask'),
      extractFn('createPartialNewMultiOperatorSprite'),
    ].join('\n\n');

    const jsSnippet = stripTypeScriptTypes(rawSnippet);

    const strokes: Array<{
      strokeStyle: string;
      lineWidth: number;
      lineCap: string;
      op: string;
    }> = [];
    let lastPathOp = '';
    const state = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      lineCap: 'butt',
    };
    const mockCtx = {
      get fillStyle() {
        return state.fillStyle;
      },
      set fillStyle(v: string) {
        state.fillStyle = v;
      },
      get strokeStyle() {
        return state.strokeStyle;
      },
      set strokeStyle(v: string) {
        state.strokeStyle = v;
      },
      get lineWidth() {
        return state.lineWidth;
      },
      set lineWidth(v: number) {
        state.lineWidth = v;
      },
      get lineCap() {
        return state.lineCap;
      },
      set lineCap(v: string) {
        state.lineCap = v;
      },
      beginPath: () => {
        lastPathOp = '';
      },
      moveTo: () => {},
      lineTo: () => {
        lastPathOp = 'line';
      },
      arc: () => {
        lastPathOp = 'arc';
      },
      closePath: () => {},
      fill: () => {},
      stroke: () => {
        strokes.push({
          strokeStyle: state.strokeStyle,
          lineWidth: state.lineWidth,
          lineCap: state.lineCap,
          op: lastPathOp,
        });
      },
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
      }),
    };
    const mockDocument = {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => mockCtx,
      }),
    };

    const helpers = globalThis.Function(
      'document',
      'ImageData',
      'OPERATOR_META',
      'MULTI_ICON_KEY_PREFIX',
      'MULTI_CEMETERY_ICON_KEY_PREFIX',
      'MULTI_NEW_LIGHT_ICON_KEY_PREFIX',
      'MULTI_NEW_DARK_ICON_KEY_PREFIX',
      'ANTENNA_BORDER_COLOR',
      'CEMETERY_ANTENNA_BORDER_COLOR',
      'NEW_ANTENNA_BORDER_COLOR_LIGHT',
      'NEW_ANTENNA_BORDER_COLOR_DARK',
      `${jsSnippet}\nreturn { parseMultiOperatorIconKey, computeSiteNewOperatorMask, createPartialNewMultiOperatorSprite };`,
    )(
      mockDocument,
      class MockImageData {
        width: number;
        height: number;
        constructor(width: number, height: number) {
          this.width = width;
          this.height = height;
        }
      },
      OPERATOR_META,
      'multi:',
      'multi-cemetery:',
      'multi-new-light:',
      'multi-new-dark:',
      '#FACC15',
      '#0F172A',
      '#16C60C',
      '#39FF14',
    ) as {
      parseMultiOperatorIconKey: (key: string) => {
        operators: OperatorKey[];
        newOperatorMask: number;
      };
      computeSiteNewOperatorMask: (
        site: {
          operators: OperatorKey[];
          members: AntennaRecord[];
          memberIds: string[];
        },
        newAntennaIds: ReadonlySet<string> | undefined,
      ) => number;
      createPartialNewMultiOperatorSprite: (
        operators: OperatorKey[],
        baseBorderColor: string,
        newBorderColor: string,
        newOperatorMask: number,
      ) => ImageData;
    };

    // 1. Parseo de claves multioperador (normales, cementerio, todas nuevas y parciales)
    expect(helpers.parseMultiOperatorIconKey('multi:movistar|digi')).toEqual({
      operators: ['movistar', 'digi'],
      newOperatorMask: 0,
    });
    expect(
      helpers.parseMultiOperatorIconKey('multi-cemetery:movistar|orange'),
    ).toEqual({
      operators: ['movistar', 'orange'],
      newOperatorMask: 0,
    });
    expect(
      helpers.parseMultiOperatorIconKey('multi-new-light:movistar|digi'),
    ).toEqual({
      operators: ['movistar', 'digi'],
      newOperatorMask: 0b11,
    });
    expect(
      helpers.parseMultiOperatorIconKey('multi-new-light:movistar|digi~2'),
    ).toEqual({
      operators: ['movistar', 'digi'],
      newOperatorMask: 0b10,
    });
    expect(
      helpers.parseMultiOperatorIconKey('multi-new-dark:movistar|orange|digi~5'),
    ).toEqual({
      operators: ['movistar', 'orange', 'digi'],
      newOperatorMask: 0b101,
    });

    // 2. Cálculo de máscara por operadora en emplazamientos mixtos
    const movOld = makeAntenna({
      id: 'MOV-OLD',
      gid: '1',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      prov: 'Madrid',
    });
    const orangeOld = makeAntenna({
      id: 'ORG-OLD',
      gid: '2',
      op: 'orange',
      opRaw: 'ORANGE ESPAGNE, S.A.U.',
      prov: 'Madrid',
    });
    const digiNew = makeAntenna({
      id: 'DIGI-NEW',
      gid: '3',
      op: 'digi',
      opRaw: 'DIGI SPAIN TELECOM, S.L.',
      prov: 'Madrid',
    });
    const movNew = makeAntenna({
      id: 'MOV-NEW',
      gid: '4',
      op: 'movistar',
      opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
      prov: 'Madrid',
    });

    const newSet = new Set([digiNew.id, movNew.id]);
    expect(
      helpers.computeSiteNewOperatorMask(
        {
          operators: ['movistar', 'digi'],
          members: [movOld, digiNew],
          memberIds: [movOld.id, digiNew.id],
        },
        newSet,
      ),
    ).toBe(0b10);

    // 3 operadoras: solo DIGI (bit 2 -> 0b100) nueva
    expect(
      helpers.computeSiteNewOperatorMask(
        {
          operators: ['movistar', 'orange', 'digi'],
          members: [movOld, orangeOld, digiNew],
          memberIds: [movOld.id, orangeOld.id, digiNew.id],
        },
        newSet,
      ),
    ).toBe(0b100);

    // Si una operadora mezcla un registro antiguo y uno nuevo en el mismo sitio, no se marca como nueva
    expect(
      helpers.computeSiteNewOperatorMask(
        {
          operators: ['movistar', 'digi'],
          members: [movOld, movNew, digiNew],
          memberIds: [movOld.id, movNew.id, digiNew.id],
        },
        newSet,
      ),
    ).toBe(0b10);

    // 3. Trazos Canvas de "trozo de queso" (3 operadoras, solo slice 0 nueva -> 1 arco verde + 2 radios verdes + 1 radio amarillo)
    helpers.createPartialNewMultiOperatorSprite(
      ['movistar', 'orange', 'digi'],
      '#FACC15',
      '#39FF14',
      0b001,
    );

    // Esperado:
    // - 1 aro base amarillo (#FACC15)
    // - 1 separador amarillo (rayo 2, entre orange y digi)
    // - 1 arco exterior verde fosforito (#39FF14) para slice 0 (movistar)
    // - 2 separadores verdes (#39FF14) que cierran el trozo de queso (rayos 0 y 1)
    expect(strokes).toEqual([
      { strokeStyle: '#FACC15', lineWidth: 2.4, lineCap: 'butt', op: 'arc' },
      { strokeStyle: '#FACC15', lineWidth: 2.2, lineCap: 'round', op: 'line' },
      { strokeStyle: '#39FF14', lineWidth: 2.4, lineCap: 'butt', op: 'arc' },
      { strokeStyle: '#39FF14', lineWidth: 2.2, lineCap: 'round', op: 'line' },
      { strokeStyle: '#39FF14', lineWidth: 2.2, lineCap: 'round', op: 'line' },
    ]);
  });
});
