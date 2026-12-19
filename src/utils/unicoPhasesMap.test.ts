import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type {
  UnicoAntennaRecord,
  UnicoDeclaredRealAntennaMatch,
  UnicoFase,
} from '../types/unico5g';
import {
  computeNextActiveUnicoFases,
  filterUnicoDataByFases,
} from './unicoProjectsMap';

let mockStyleMenuOpen = false;

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  let callIndex = 0;
  return {
    ...actual,
    useState: (initial: unknown) => {
      // Primer useState en MapOverlays es `styleMenuOpen`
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
import { MapOverlays } from '../components/map/MapOverlays';

function resetStateMock(openStyleMenu: boolean) {
  mockStyleMenuOpen = openStyleMenu;
  (
    ReactModule as unknown as { __resetMockUseStateCallIndex: () => void }
  ).__resetMockUseStateCallIndex();
}

describe('unicoPhasesMap — transiciones de fase y filtrado sin mutación', () => {
  it('calcula correctamente las transiciones de computeNextActiveUnicoFases', () => {
    expect(computeNextActiveUnicoFases([1, 2], 1)).toEqual([1]);
    expect(computeNextActiveUnicoFases([1, 2], 2)).toEqual([2]);
    expect(computeNextActiveUnicoFases([1], 2)).toEqual([1, 2]);
    expect(computeNextActiveUnicoFases([1], 1)).toEqual([1, 2]);
    expect(computeNextActiveUnicoFases([2], 1)).toEqual([1, 2]);
    expect(computeNextActiveUnicoFases([2], 2)).toEqual([1, 2]);
  });

  it('filtra proyectos, declaredMasks y declaredRealAntennasById sin mutar las estructuras globales', () => {
    const projects: UnicoAntennaRecord[] = [
      {
        id: 'u-f1-a',
        fase: 1,
        op: 'movistar',
        empresa: 'TELEFONICA',
        ccaa: 'Madrid',
        prov: 'MADRID',
        mun: 'Madrid',
        lat: 40.4,
        lon: -3.7,
      },
      {
        id: 'u-f2-b',
        fase: 2,
        op: 'orange',
        empresa: 'ORANGE',
        ccaa: 'Cataluña',
        prov: 'BARCELONA',
        mun: 'Barcelona',
        lat: 41.4,
        lon: 2.1,
      },
      {
        id: 'u-f1-c',
        fase: 1,
        op: 'vodafone',
        empresa: 'VODAFONE',
        ccaa: 'Andalucía',
        prov: 'SEVILLA',
        mun: 'Sevilla',
        lat: 37.4,
        lon: -5.9,
      },
    ];
    const declaredMasks = new Uint16Array([0b001, 0b010, 0b100]);

    const multiMatch: UnicoDeclaredRealAntennaMatch = {
      antennaId: 'ANT-MULTI',
      op: 'movistar',
      declaredBits: 0b011,
      fases: [1, 2],
      minDistanceKm: 0.05,
      entries: [
        {
          unicoId: 'u-f1-a',
          fase: 1,
          op: 'movistar',
          empresa: 'TELEFONICA',
          mun: 'Madrid',
          prov: 'MADRID',
          lat: 40.4,
          lon: -3.7,
          distanceKm: 0.12,
        },
        {
          unicoId: 'u-f2-b',
          fase: 2,
          op: 'movistar',
          empresa: 'TELEFONICA',
          mun: 'Madrid',
          prov: 'MADRID',
          lat: 40.4004,
          lon: -3.7004,
          distanceKm: 0.05,
        },
      ],
    };
    const f2OnlyMatch: UnicoDeclaredRealAntennaMatch = {
      antennaId: 'ANT-F2-ONLY',
      op: 'orange',
      declaredBits: 0b010,
      fases: [2],
      minDistanceKm: 0.08,
      entries: [
        {
          unicoId: 'u-f2-b',
          fase: 2,
          op: 'orange',
          empresa: 'ORANGE',
          mun: 'Barcelona',
          prov: 'BARCELONA',
          lat: 41.4,
          lon: 2.1,
          distanceKm: 0.08,
        },
      ],
    };
    const globalMap = new Map<string, UnicoDeclaredRealAntennaMatch>([
      [multiMatch.antennaId, multiMatch],
      [f2OnlyMatch.antennaId, f2OnlyMatch],
    ]);

    // Fast-path con [1, 2] devuelve las mismas referencias exactas
    const both = filterUnicoDataByFases(
      projects,
      declaredMasks,
      globalMap,
      [1, 2],
    );
    expect(both.projects).toBe(projects);
    expect(both.declaredMasks).toBe(declaredMasks);
    expect(both.declaredRealAntennasById).toBe(globalMap);

    // Solo Fase 1
    const onlyF1 = filterUnicoDataByFases(projects, declaredMasks, globalMap, [
      1,
    ]);
    expect(onlyF1.projects.map((p) => p.id)).toEqual(['u-f1-a', 'u-f1-c']);
    expect(Array.from(onlyF1.declaredMasks ?? [])).toEqual([0b001, 0b100]);
    expect(onlyF1.declaredRealAntennasById.has('ANT-F2-ONLY')).toBe(false);
    const f1Multi = onlyF1.declaredRealAntennasById.get('ANT-MULTI');
    expect(f1Multi?.fases).toEqual([1]);
    expect(f1Multi?.entries.map((e) => e.unicoId)).toEqual(['u-f1-a']);
    expect(f1Multi?.minDistanceKm).toBeCloseTo(0.12, 6);

    // Solo Fase 2
    const onlyF2 = filterUnicoDataByFases(projects, declaredMasks, globalMap, [
      2,
    ]);
    expect(onlyF2.projects.map((p) => p.id)).toEqual(['u-f2-b']);
    expect(Array.from(onlyF2.declaredMasks ?? [])).toEqual([0b010]);
    expect(onlyF2.declaredRealAntennasById.has('ANT-F2-ONLY')).toBe(true);
    const f2Multi = onlyF2.declaredRealAntennasById.get('ANT-MULTI');
    expect(f2Multi?.fases).toEqual([2]);
    expect(f2Multi?.entries.map((e) => e.unicoId)).toEqual(['u-f2-b']);
    expect(f2Multi?.minDistanceKm).toBeCloseTo(0.05, 6);

    // El mapa y registro globales no sufrieron mutación
    expect(globalMap.size).toBe(2);
    expect(globalMap.get('ANT-MULTI')?.fases).toEqual([1, 2]);
    expect(globalMap.get('ANT-MULTI')?.entries).toHaveLength(2);
    expect(globalMap.get('ANT-MULTI')?.minDistanceKm).toBeCloseTo(0.05, 6);
  });
});

describe('MapOverlays — cabecera UNICO 5G con selector de fases 1 y 2', () => {
  const renderOverlaysOpen = (activeUnicoFases: readonly UnicoFase[]) => {
    resetStateMock(true);
    try {
      return renderToStaticMarkup(
        createElement(MapOverlays, {
          styleId: 'osm',
          onStyleChange: () => {},
          highlightUnicoDeclared: true,
          onToggleHighlightUnicoDeclared: () => {},
          showUnicoProjects: true,
          onToggleShowUnicoProjects: () => {},
          activeUnicoFases,
          onToggleUnicoFase: () => {},
          onFlyToRegion: () => {},
        }),
      );
    } finally {
      resetStateMock(false);
    }
  };

  it('mantiene banderas UE + título UNICO 5G y actualiza clases, aria-pressed y title en [1, 2], [1] y [2]', () => {
    const extractBtn = (html: string, id: string) =>
      html.split(`id="${id}"`)[1]?.split('</button>')[0] ?? '';

    const bothHtml = renderOverlaysOpen([1, 2]);
    const headingBoth =
      bothHtml.split('id="map-unico-5g-heading"')[1]?.split('</div>')[0] ?? '';
    expect(headingBoth).toContain('>UNICO 5G<');
    expect((headingBoth.match(/map-unico-eu-flag/g) ?? []).length).toBe(2);

    const b1Both = extractBtn(bothHtml, 'map-unico-fase-1-btn');
    const b2Both = extractBtn(bothHtml, 'map-unico-fase-2-btn');
    expect(b1Both).toContain('class="map-unico-fase-btn is-active"');
    expect(b1Both).toContain('aria-pressed="true"');
    expect(b1Both).toContain('title="Mostrar solo proyectos UNICO 5G Fase 1"');
    expect(b2Both).toContain('class="map-unico-fase-btn is-active"');
    expect(b2Both).toContain('aria-pressed="true"');
    expect(b2Both).toContain('title="Mostrar solo proyectos UNICO 5G Fase 2"');

    const f1Html = renderOverlaysOpen([1]);
    const b1Only = extractBtn(f1Html, 'map-unico-fase-1-btn');
    const b2Off = extractBtn(f1Html, 'map-unico-fase-2-btn');
    expect(b1Only).toContain('class="map-unico-fase-btn is-active is-selected"');
    expect(b1Only).toContain('aria-pressed="true"');
    expect(b1Only).toContain('title="Volver a mostrar Fase 1 y Fase 2 UNICO 5G"');
    expect(b2Off).toContain('class="map-unico-fase-btn is-inactive"');
    expect(b2Off).toContain('aria-pressed="false"');
    expect(b2Off).toContain('title="Añadir también proyectos UNICO 5G Fase 2"');

    const f2Html = renderOverlaysOpen([2]);
    const b1Off = extractBtn(f2Html, 'map-unico-fase-1-btn');
    const b2Only = extractBtn(f2Html, 'map-unico-fase-2-btn');
    expect(b1Off).toContain('class="map-unico-fase-btn is-inactive"');
    expect(b1Off).toContain('aria-pressed="false"');
    expect(b1Off).toContain('title="Añadir también proyectos UNICO 5G Fase 1"');
    expect(b2Only).toContain('class="map-unico-fase-btn is-active is-selected"');
    expect(b2Only).toContain('aria-pressed="true"');
    expect(b2Only).toContain('title="Volver a mostrar Fase 1 y Fase 2 UNICO 5G"');
  });
});
