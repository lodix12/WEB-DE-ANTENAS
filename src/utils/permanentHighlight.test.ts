import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FilterPanel } from '../components/ui/FilterPanel';
import {
  buildDerivedAntenasStructures,
} from '../hooks/useAntenasData';
import {
  OPERATOR_ORDER,
  type AntenasDataset,
  type AntennaRecord,
} from '../types/antena';
import {
  ANTENNA_LONG_PRESS_DURATION_MS,
  ANTENNA_LONG_PRESS_MOVE_TOLERANCE_PX,
  CODE_HIGHLIGHT_DURATION_MS,
  type HighlightedAntennaTarget,
} from '../types/map';
import {
  PERMANENT_HIGHLIGHT_HISTORY_KEY,
  buildCodeHighlightGeoJson,
  buildPermanentHighlightHistoryState,
  computeCodeHighlightAnimationFrame,
  createPermanentHighlightTarget,
  isPermanentHighlightedAntenna,
  isSameHighlightedAntennaSite,
  readHistoryStateIndex,
  readPermanentHighlightHistoryToken,
  shouldClearPermanentHighlightOnPopState,
} from './codeHighlight';
import { createLongPressTracker } from './longPress';

function makeAntenna(overrides: Partial<AntennaRecord> = {}): AntennaRecord {
  return {
    id: 'movistar-1001',
    gid: '1001',
    op: 'movistar',
    opRaw: 'TELEFONICA MOVILES ESPAÑA, S.A.U.',
    lat: 40.4168,
    lon: -3.7038,
    dir: 'C/ Mayor 1',
    mun: 'Madrid',
    prov: 'Madrid',
    bandas: ['700 MHz', '1800 MHz', '3500 MHz'],
    ...overrides,
  };
}

function makeSampleDataset(): AntenasDataset {
  const ant1 = makeAntenna();
  const ant2 = makeAntenna({
    id: 'orange-2002',
    gid: '2002',
    op: 'orange',
    opRaw: 'ORANGE ESPAGNE, S.A.U.',
    lat: 40.417,
    lon: -3.704,
  });
  return {
    updatedAt: '2026-11-28T10:00:00Z',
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
      movistar: {
        key: 'movistar',
        name: 'Movistar (Telefónica)',
        count: 1,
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
        provincia: 'Madrid',
        count: 2,
        byOperator: { movistar: 1, orange: 1 },
      },
    ],
    antenas: [ant1, ant2],
  };
}

describe('Resaltado permanente por pulsación prolongada — Tracker de gestos', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('dispara el resaltado tras mantener pulsado 500 ms y suprime el clic residual al soltar (incluso tras mantener varios segundos)', () => {
    const triggered: string[] = [];
    let currentTime = 1_000;
    const tracker = createLongPressTracker<string>({
      durationMs: ANTENNA_LONG_PRESS_DURATION_MS,
      moveTolerancePx: ANTENNA_LONG_PRESS_MOVE_TOLERANCE_PX,
      now: () => currentTime,
      onTrigger: (id) => triggered.push(id),
    });

    expect(tracker.notePointerDown(1)).toBe(true);
    tracker.arm(1, 100, 100, 'movistar-1001');

    // Pequeño temblor natural del dedo dentro de la tolerancia (<= 10 px)
    tracker.notePointerMove(1, 105, 106);
    vi.advanceTimersByTime(499);
    currentTime += 499;
    expect(triggered).toEqual([]);
    expect(tracker.isPending()).toBe(true);
    expect(tracker.shouldSuppressContextMenu()).toBe(true);

    // Al cumplir los 500 ms se dispara inmediatamente
    vi.advanceTimersByTime(1);
    currentTime += 1;
    expect(triggered).toEqual(['movistar-1001']);
    expect(tracker.isPending()).toBe(false);
    expect(tracker.shouldSuppressContextMenu()).toBe(true);

    // El usuario mantiene el dedo 2,5 segundos adicionales antes de soltar
    currentTime += 2_500;
    tracker.notePointerUp(1);

    // El clic sintético inmediato al soltar debe quedar suprimido para no apagar el resaltado recién activado
    currentTime += 10;
    expect(tracker.consumeSuppressedClick()).toBe(true);
    // Solo se consume una vez
    expect(tracker.consumeSuppressedClick()).toBe(false);

    // Un nuevo toque posterior sobre la antena NO debe quedar suprimido (permitirá desactivar el resaltado)
    currentTime += 120;
    expect(tracker.notePointerDown(2)).toBe(true);
    tracker.arm(2, 100, 100, 'movistar-1001');
    vi.advanceTimersByTime(80);
    currentTime += 80;
    tracker.notePointerUp(2);
    expect(triggered).toEqual(['movistar-1001']);
    expect(tracker.consumeSuppressedClick()).toBe(false);

    tracker.destroy();
  });

  it('cancela la pulsación prolongada al arrastrar el mapa, usar gesto multitáctil o iniciarse movimiento del mapa', () => {
    const triggered: string[] = [];
    const tracker = createLongPressTracker<string>({
      durationMs: ANTENNA_LONG_PRESS_DURATION_MS,
      moveTolerancePx: ANTENNA_LONG_PRESS_MOVE_TOLERANCE_PX,
      onTrigger: (id) => triggered.push(id),
    });

    // 1. Desplazamiento > 10 px cancela
    tracker.notePointerDown(1);
    tracker.arm(1, 200, 200, 'ant-a');
    tracker.notePointerMove(1, 212, 200);
    vi.advanceTimersByTime(600);
    expect(triggered).toEqual([]);
    tracker.notePointerUp(1);
    expect(tracker.consumeSuppressedClick()).toBe(false);

    // 2. Segundo dedo (pinch-zoom) cancela
    tracker.notePointerDown(2);
    tracker.arm(2, 200, 200, 'ant-b');
    expect(tracker.notePointerDown(3)).toBe(false);
    vi.advanceTimersByTime(600);
    expect(triggered).toEqual([]);
    tracker.notePointerUp(2);
    tracker.notePointerUp(3);

    // 3. Inicio de movimiento del mapa (movestart/dragstart/zoomstart) cancela
    tracker.notePointerDown(4);
    tracker.arm(4, 200, 200, 'ant-c');
    tracker.cancelPending();
    vi.advanceTimersByTime(600);
    expect(triggered).toEqual([]);
    tracker.notePointerUp(4);

    // 4. Sin pulsación prolongada activa ni reciente, el menú contextual normal no se suprime
    expect(tracker.shouldSuppressContextMenu()).toBe(false);

    tracker.destroy();
  });
});

describe('Resaltado permanente — Modelo, animación infinita, colocalización e historial Atrás', () => {
  it('mantiene la animación indefinida con fade = 1 cuando durationMs es Infinity y conserva el desvanecimiento de 10 s en búsqueda por código', () => {
    const ant = makeAntenna();
    const permanentTarget = createPermanentHighlightTarget(ant, 5_000, 'pin-test');

    expect(isPermanentHighlightedAntenna(permanentTarget)).toBe(true);
    expect(permanentTarget.expiresAt).toBeNull();
    expect(permanentTarget.matchedCode).toBe(ant.gid);

    const timedTarget: HighlightedAntennaTarget = {
      antenna: ant,
      matchedCode: ant.gid,
      token: 'timed-test',
      startedAt: 5_000,
      expiresAt: 5_000 + CODE_HIGHLIGHT_DURATION_MS,
    };
    expect(isPermanentHighlightedAntenna(timedTarget)).toBe(false);
    expect(isPermanentHighlightedAntenna(null)).toBe(false);

    const geoJson = buildCodeHighlightGeoJson(permanentTarget, {
      lat: 40.4171,
      lon: -3.7039,
    });
    expect(geoJson.features).toHaveLength(1);
    expect(geoJson.features[0]?.geometry.coordinates).toEqual([-3.7039, 40.4171]);
    expect(geoJson.features[0]?.properties.label).toBe('#1001');

    // En modo permanente, tras 10 s, 1 min o 1 hora nunca se desvanece
    for (const elapsed of [0, 5_000, 10_000, 60_000, 3_600_000]) {
      const frame = computeCodeHighlightAnimationFrame(
        elapsed,
        Number.POSITIVE_INFINITY,
        false,
      );
      expect(frame.fade).toBe(1);
      expect(frame.ringStrokeOpacity).toBe(1);
      expect(frame.labelOpacity).toBe(1);
      expect(frame.pulse1Radius).toBeGreaterThanOrEqual(15);
    }

    const reducedPermanent = computeCodeHighlightAnimationFrame(
      999_999,
      Number.POSITIVE_INFINITY,
      true,
    );
    expect(reducedPermanent.fade).toBe(1);
    expect(reducedPermanent.ringStrokeOpacity).toBe(1);
    expect(reducedPermanent.pulse2StrokeOpacity).toBe(0);

    // En modo temporal (10 s) sigue desvaneciéndose al final
    const timedEnd = computeCodeHighlightAnimationFrame(
      CODE_HIGHLIGHT_DURATION_MS,
      CODE_HIGHLIGHT_DURATION_MS,
      false,
    );
    expect(timedEnd.fade).toBe(0);
    expect(timedEnd.ringStrokeOpacity).toBe(0);
  });

  it('reconoce antenas idénticas y emplazamientos multioperador colocalizados al volver a pulsar', () => {
    const siteLookup = new Map<string, { siteId: string }>([
      ['movistar-1001', { siteId: 'site-shared-1' }],
      ['orange-2002', { siteId: 'site-shared-1' }],
      ['vodafone-3003', { siteId: 'site-other-2' }],
    ]);

    expect(
      isSameHighlightedAntennaSite('movistar-1001', undefined, 'movistar-1001'),
    ).toBe(true);
    expect(
      isSameHighlightedAntennaSite(
        'orange-2002',
        ['orange-2002', 'movistar-1001'],
        'movistar-1001',
      ),
    ).toBe(true);
    expect(
      isSameHighlightedAntennaSite(
        'orange-2002',
        undefined,
        'movistar-1001',
        siteLookup,
      ),
    ).toBe(true);
    expect(
      isSameHighlightedAntennaSite(
        'vodafone-3003',
        ['vodafone-3003'],
        'movistar-1001',
        siteLookup,
      ),
    ).toBe(false);
  });

  it('gestiona el historial del navegador para que el botón Atrás desactive el resaltado permanente sin apilar entradas ni romper rutas anidadas', () => {
    const baseState = { __TSR_index: 0, key: 'init', __TSR_key: 'init' };

    // 1. Activar resaltado permanente empuja una entrada preservando __TSR_index incremental
    const pushed = buildPermanentHighlightHistoryState(baseState, 'pin-1', 'push');
    expect(readHistoryStateIndex(pushed)).toBe(1);
    expect(readPermanentHighlightHistoryToken(pushed)).toBe('pin-1');
    expect(typeof pushed.key).toBe('string');
    expect(pushed.key).toBe(pushed.__TSR_key);

    // 2. Cambiar el resaltado permanente a otra antena reemplaza la misma entrada (un solo Atrás)
    const replaced = buildPermanentHighlightHistoryState(pushed, 'pin-2', 'replace');
    expect(readHistoryStateIndex(replaced)).toBe(1);
    expect(readPermanentHighlightHistoryToken(replaced)).toBe('pin-2');

    const entry = { token: 'pin-2', index: 1 };

    // 3. Mientras seguimos sobre la entrada del resaltado, popstate no debe limpiar
    expect(shouldClearPermanentHighlightOnPopState(entry, replaced)).toBe(false);

    // 4. Si se navega a otra sección encima (__TSR_index: 2) y se vuelve de /eliminaciones (3) a /novedades (2),
    // todavía no se ha retrocedido por debajo del resaltado
    expect(
      shouldClearPermanentHighlightOnPopState(entry, { __TSR_index: 2 }),
    ).toBe(false);

    // 5. Al pulsar Atrás desde el mapa sobre la entrada del resaltado se vuelve al índice 0 -> limpia el resaltado
    expect(shouldClearPermanentHighlightOnPopState(entry, baseState)).toBe(true);

    // 6. Sin __TSR_index y sin token coincidente, limpia de forma segura
    expect(shouldClearPermanentHighlightOnPopState(entry, null)).toBe(true);
  });

  it('muestra la insignia Fija en FilterPanel para resaltado permanente y verifica la integración en AntenasMap, WorkspaceProvider, MapaView y map.css', async () => {
    const dataset = makeSampleDataset();
    const derived = buildDerivedAntenasStructures(dataset);
    const ant = derived.dataset.antenas[0];
    const permanentHighlight = createPermanentHighlightTarget(ant, 1_000, 'pin-ui');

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
        highlightedAntenna: permanentHighlight,
        onClearHighlightedAntenna: () => {},
      }),
    );

    expect(html).toContain('id="map-code-highlight-banner"');
    expect(html).toContain('code-highlight-banner is-permanent');
    expect(html).toContain(`#${ant.gid}`);
    expect(html).toContain('>Fija<');
    expect(html).not.toContain('>10 s<');
    expect(html).not.toContain('>0 s<');
    expect(html).toContain('id="map-code-highlight-dismiss-btn"');

    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const antenasMapSource = readFileSync(
      new URL('../components/map/AntenasMap.tsx', import.meta.url),
      'utf-8',
    );
    const workspaceProviderSource = readFileSync(
      new URL('../hooks/WorkspaceProvider.tsx', import.meta.url),
      'utf-8',
    );
    const mapaViewSource = readFileSync(
      new URL('../views/MapaView.tsx', import.meta.url),
      'utf-8',
    );
    const mapCssSource = readFileSync(
      new URL('../styles/map.css', import.meta.url),
      'utf-8',
    );

    expect(antenasMapSource).toContain('createLongPressTracker');
    expect(antenasMapSource).toContain('ANTENNA_LONG_PRESS_DURATION_MS');
    expect(antenasMapSource).toContain('handleCanvasPointerDown');
    expect(antenasMapSource).toContain('handleCanvasContextMenu');
    expect(antenasMapSource).toContain('longPressTracker.consumeSuppressedClick()');
    expect(antenasMapSource).toContain('onTogglePermanentHighlightRef.current');
    expect(antenasMapSource).toContain('onClearHighlightedAntennaRef.current');
    expect(antenasMapSource).toContain('isPointOnPermanentHighlight');

    // El aro fijo negro y amarillo queda eliminado (tanto en resaltado permanente como en búsqueda por código),
    // conservando las ondas de pulso radar y la etiqueta #GID
    expect(antenasMapSource).not.toContain('LAYER_CODE_HIGHLIGHT_RING_CASING');
    expect(antenasMapSource).not.toContain('LAYER_CODE_HIGHLIGHT_RING');
    expect(antenasMapSource).not.toContain('antenas-code-highlight-ring');
    expect(antenasMapSource).toContain('LAYER_CODE_HIGHLIGHT_PULSE');
    expect(antenasMapSource).toContain('LAYER_CODE_HIGHLIGHT_PULSE_SECONDARY');
    expect(antenasMapSource).toContain('LAYER_CODE_HIGHLIGHT_LABEL');

    expect(workspaceProviderSource).toContain('togglePermanentHighlight');
    expect(workspaceProviderSource).toContain(
      'buildPermanentHighlightHistoryState',
    );
    expect(workspaceProviderSource).toContain('shouldClearPermanentHighlightOnPopState');
    expect(workspaceProviderSource).toContain("window.addEventListener('popstate'");

    expect(mapaViewSource).toContain(
      'onTogglePermanentHighlight={togglePermanentHighlight}',
    );
    expect(mapaViewSource).toContain(
      'onClearHighlightedAntenna={clearHighlightedAntenna}',
    );
    expect(mapCssSource).toContain('-webkit-touch-callout: none;');
    expect(PERMANENT_HIGHLIGHT_HISTORY_KEY).toBe('__webAntenasPinnedHighlight');
  });

  it('reduce un 20% los círculos de las antenas normales y las tarjetas de bandas (normales y Carteles 5G), manteniendo Micros, Carteles 5G y pines UNICO 5G', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const { UNICO_PROJECT_ICON_STOPS } = await import('./unicoProjectsMap');
    const antenasMapSource = readFileSync(
      new URL('../components/map/AntenasMap.tsx', import.meta.url),
      'utf-8',
    );

    // 1. Paradas reducidas un 20% (0,8x) para círculos de antenas normales (individuales y multioperador)
    expect(antenasMapSource).toMatch(
      /const CLUSTERED_MULTI_ICON_STOPS:\s*readonly \[number, number\]\[\]\s*=\s*\[\s*\[5,\s*0\.3264\],\s*\[8,\s*0\.4224\],\s*\[11,\s*0\.5184\],\s*\[14,\s*0\.6528\],\s*\[17,\s*0\.8448\],\s*\];/s,
    );
    expect(antenasMapSource).toMatch(
      /const UNCLUSTERED_MULTI_ICON_STOPS:\s*readonly \[number, number\]\[\]\s*=\s*\[\s*\[3,\s*0\.1248\],\s*\[5,\s*0\.1824\],\s*\[7,\s*0\.2784\],\s*\[9,\s*0\.384\],\s*\[11,\s*0\.5088\],\s*\[14,\s*0\.6528\],\s*\[17,\s*0\.8448\],\s*\];/s,
    );

    // 2. Micros y Carteles 5G conservan intactas las paradas previas
    expect(antenasMapSource).toMatch(
      /const CLUSTERED_SMALL_CELL_ICON_STOPS:\s*readonly \[number, number\]\[\]\s*=\s*\[\s*\[5,\s*0\.408\],\s*\[8,\s*0\.528\],\s*\[11,\s*0\.648\],\s*\[14,\s*0\.816\],\s*\[17,\s*1\.056\],\s*\];/s,
    );
    expect(antenasMapSource).toMatch(
      /const UNCLUSTERED_SMALL_CELL_ICON_STOPS:\s*readonly \[number, number\]\[\]\s*=\s*\[\s*\[3,\s*0\.156\],\s*\[5,\s*0\.228\],\s*\[7,\s*0\.348\],\s*\[9,\s*0\.48\],\s*\[11,\s*0\.636\],\s*\[14,\s*0\.816\],\s*\[17,\s*1\.056\],\s*\];/s,
    );

    // 3. Tarjetas de bandas de antenas normales y Carteles 5G reducidas un 20% (0,624 / 0,72 / 0,8)
    const bandLayerMatch = antenasMapSource.match(
      /map\.addLayer\(\{\s*id:\s*LAYER_UNCLUSTERED_BANDS,[\s\S]*?\}\);/,
    );
    expect(bandLayerMatch).not.toBeNull();
    expect(bandLayerMatch![0]).toMatch(
      /'icon-size':\s*\[\s*'interpolate',\s*\['linear'\],\s*\['zoom'\],\s*6,\s*0\.624,\s*12,\s*0\.72,\s*15,\s*0\.8,\s*\]/s,
    );

    // 4. Los pines en formato de lágrima de coordenadas UNICO 5G conservan exactamente su tamaño original
    expect(UNICO_PROJECT_ICON_STOPS).toEqual([
      [3, 0.18],
      [5, 0.26],
      [7, 0.36],
      [9, 0.48],
      [11, 0.62],
      [14, 0.78],
      [17, 0.94],
    ]);
  });
});
