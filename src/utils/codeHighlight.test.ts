import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildPermanentHighlightHistoryState,
  buildRegionModalHistoryState,
  buildStationCardHistoryState,
  createOverlayHistoryCoordinator,
  createRegionModalHistoryToken,
  createStationCardHistoryToken,
  isRegionModalHistoryState,
  isStationCardHistoryState,
  PERMANENT_HIGHLIGHT_HISTORY_KEY,
  readAnyOverlayHistoryToken,
  readHistoryStateIndex,
  readPermanentHighlightHistoryToken,
  readRegionModalHistoryToken,
  readStationCardHistoryToken,
  REGION_MODAL_HISTORY_KEY,
  shouldCloseRegionModalOnPopState,
  shouldCloseStationCardOnPopState,
  STATION_CARD_HISTORY_KEY,
  STATION_CARD_HISTORY_TOKEN_KEY,
  type OverlayHistoryLike,
} from './codeHighlight';

interface MockHistoryFrame {
  state: unknown;
  url: string;
}

interface MockBrowserHistory {
  history: OverlayHistoryLike;
  getLocationHref: () => string;
  getStack: () => readonly MockHistoryFrame[];
  getCursor: () => number;
  getCounts: () => { push: number; replace: number; back: number };
  setOnPopState: (listener: () => void) => void;
  pushExternalRoute: (url: string, state: unknown) => void;
  simulateManualHashNavigation: (url: string) => void;
  pressBrowserBack: () => void;
  pressBrowserForward: () => void;
  flushNextBack: () => boolean;
  flushAllBacks: () => number;
}

function cloneState<T>(value: T): T {
  return value === undefined ? value : structuredClone(value);
}

function createMockBrowserHistory(options?: {
  initialState?: unknown;
  initialUrl?: string;
  initialFrames?: MockHistoryFrame[];
  initialCursor?: number;
  asyncBack?: boolean;
  noOpBack?: boolean;
}): MockBrowserHistory {
  const frames: MockHistoryFrame[] = options?.initialFrames
    ? options.initialFrames.map((f) => ({
        state: cloneState(f.state),
        url: f.url,
      }))
    : [
        {
          state: cloneState(
            options?.initialState ?? {
              __TSR_index: 0,
              key: 'root-0',
              __TSR_key: 'root-0',
            },
          ),
          url:
            options?.initialUrl ??
            'https://lodix12.github.io/WEB-DE-ANTENAS/#/',
        },
      ];
  let cursor = options?.initialCursor ?? frames.length - 1;
  let onPopState: (() => void) | null = null;
  let pendingBacks = 0;
  const counts = { push: 0, replace: 0, back: 0 };

  const performBackStep = () => {
    if (cursor <= 0) {
      return;
    }
    cursor -= 1;
    onPopState?.();
  };

  const history: OverlayHistoryLike = {
    get state() {
      return cloneState(frames[cursor]?.state ?? null);
    },
    pushState(data, _unused, url) {
      counts.push += 1;
      frames.splice(cursor + 1);
      frames.push({
        state: cloneState(data),
        url: url ? String(url) : frames[cursor].url,
      });
      cursor = frames.length - 1;
    },
    replaceState(data, _unused, url) {
      counts.replace += 1;
      frames[cursor] = {
        state: cloneState(data),
        url: url ? String(url) : frames[cursor].url,
      };
    },
    back() {
      counts.back += 1;
      if (options?.noOpBack) {
        return;
      }
      if (options?.asyncBack) {
        pendingBacks += 1;
        return;
      }
      performBackStep();
    },
  };

  return {
    history,
    getLocationHref: () => frames[cursor].url,
    getStack: () => frames.slice(0, cursor + 1),
    getCursor: () => cursor,
    getCounts: () => ({ ...counts }),
    setOnPopState: (listener) => {
      onPopState = listener;
    },
    pushExternalRoute: (url, state) => {
      frames.splice(cursor + 1);
      frames.push({ state: cloneState(state), url });
      cursor = frames.length - 1;
    },
    simulateManualHashNavigation: (url) => {
      frames.splice(cursor + 1);
      frames.push({ state: null, url });
      cursor = frames.length - 1;
      onPopState?.();
    },
    pressBrowserBack: () => {
      performBackStep();
    },
    pressBrowserForward: () => {
      if (cursor >= frames.length - 1) {
        return;
      }
      cursor += 1;
      onPopState?.();
    },
    flushNextBack: () => {
      if (pendingBacks <= 0) {
        return false;
      }
      pendingBacks -= 1;
      performBackStep();
      return true;
    },
    flushAllBacks: () => {
      let steps = 0;
      while (pendingBacks > 0 && steps < 20) {
        pendingBacks -= 1;
        performBackStep();
        steps += 1;
      }
      return steps;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('codeHighlight — helpers puros de historial para ficha móvil y resaltado permanente', () => {
  it('mantiene exclusión mutua entre marcadores de ficha móvil y resaltado preservando metadatos __TSR_*', () => {
    expect(STATION_CARD_HISTORY_KEY).toBe('__webAntenasStationCard');
    expect(STATION_CARD_HISTORY_TOKEN_KEY).toBe('__webAntenasStationCardToken');
    expect(PERMANENT_HIGHLIGHT_HISTORY_KEY).toBe('__webAntenasPinnedHighlight');

    const rootState = { __TSR_index: 0, key: 'init', __TSR_key: 'init' };
    const cardToken = createStationCardHistoryToken(1_700_000_000_000);
    expect(cardToken.startsWith('card-1700000000000-')).toBe(true);

    // 1. Empujar ficha móvil incrementa __TSR_index y genera key/__TSR_key
    const cardState = buildStationCardHistoryState(rootState, cardToken, 'push');
    expect(rootState).toEqual({ __TSR_index: 0, key: 'init', __TSR_key: 'init' });
    expect(readHistoryStateIndex(cardState)).toBe(1);
    expect(cardState.key).toBe(cardState.__TSR_key);
    expect(cardState[STATION_CARD_HISTORY_KEY]).toBe(true);
    expect(isStationCardHistoryState(cardState)).toBe(true);
    expect(readStationCardHistoryToken(cardState)).toBe(cardToken);
    expect(readAnyOverlayHistoryToken(cardState)).toBe(cardToken);
    expect(readPermanentHighlightHistoryToken(cardState)).toBeNull();

    // 2. Actualizar in-place a resaltado permanente elimina marcadores de ficha y conserva __TSR_index/key
    const upgradedHighlight = buildPermanentHighlightHistoryState(
      cardState,
      'pin-1',
      'replace',
    );
    expect(readHistoryStateIndex(upgradedHighlight)).toBe(1);
    expect(upgradedHighlight.key).toBe(cardState.key);
    expect(upgradedHighlight.__TSR_key).toBe(cardState.__TSR_key);
    expect(readPermanentHighlightHistoryToken(upgradedHighlight)).toBe('pin-1');
    expect(isStationCardHistoryState(upgradedHighlight)).toBe(false);
    expect(readStationCardHistoryToken(upgradedHighlight)).toBeNull();
    expect(readAnyOverlayHistoryToken(upgradedHighlight)).toBe('pin-1');

    // 3. Empujar ficha móvil encima de un resaltado elimina __webAntenasPinnedHighlight del clon
    const cardOverHighlight = buildStationCardHistoryState(
      upgradedHighlight,
      'card-2',
      'push',
    );
    expect(readHistoryStateIndex(cardOverHighlight)).toBe(2);
    expect(isStationCardHistoryState(cardOverHighlight)).toBe(true);
    expect(readStationCardHistoryToken(cardOverHighlight)).toBe('card-2');
    expect(readPermanentHighlightHistoryToken(cardOverHighlight)).toBeNull();

    // 4. Predicado shouldCloseStationCardOnPopState en todas sus ramas
    const entry = { token: 'card-2', index: 2 };
    expect(shouldCloseStationCardOnPopState(null, rootState)).toBe(false);
    expect(shouldCloseStationCardOnPopState(entry, cardOverHighlight)).toBe(
      false,
    );
    expect(shouldCloseStationCardOnPopState(entry, { __TSR_index: 3 })).toBe(
      false,
    );
    expect(shouldCloseStationCardOnPopState(entry, upgradedHighlight)).toBe(
      true,
    );
    expect(shouldCloseStationCardOnPopState(entry, rootState)).toBe(true);
    expect(shouldCloseStationCardOnPopState(entry, null)).toBe(true);
    expect(
      shouldCloseStationCardOnPopState(
        { token: '', index: 1 },
        { __TSR_index: 1, [STATION_CARD_HISTORY_KEY]: true },
      ),
    ).toBe(false);
  });
});

describe('createOverlayHistoryCoordinator — coordinación LIFO, RESALTAR y carreras asíncronas', () => {
  it('empuja 1 entrada al abrir en móvil, no duplica al cambiar de antena y cierra con Atrás', () => {
    const mock = createMockBrowserHistory();
    let cardOpen = true;
    const onCloseStationCard = vi.fn(() => {
      cardOpen = false;
    });
    const onClearPermanentHighlight = vi.fn();

    const coordinator = createOverlayHistoryCoordinator({
      getHistory: () => mock.history,
      getLocationHref: mock.getLocationHref,
      onCloseStationCard,
      onClearPermanentHighlight,
    });
    mock.setOnPopState(() => coordinator.handlePopState());

    coordinator.syncStationCardOpen(true);
    expect(mock.getCursor()).toBe(1);
    expect(mock.getCounts().push).toBe(1);

    // Cambiar de Antena A -> Antena B mientras la ficha móvil ya está abierta -> no-op
    coordinator.syncStationCardOpen(true);
    expect(mock.getCursor()).toBe(1);
    expect(mock.getCounts().push).toBe(1);

    mock.pressBrowserBack();
    expect(cardOpen).toBe(false);
    expect(onCloseStationCard).toHaveBeenCalledTimes(1);
    expect(onClearPermanentHighlight).not.toHaveBeenCalled();
    expect(mock.getCursor()).toBe(0);
  });

  it('apila resaltado + ficha móvil y desenrolla en orden LIFO con dos pulsaciones Atrás', () => {
    const mock = createMockBrowserHistory();
    const onCloseStationCard = vi.fn();
    const onClearPermanentHighlight = vi.fn();

    const coordinator = createOverlayHistoryCoordinator({
      getHistory: () => mock.history,
      getLocationHref: mock.getLocationHref,
      onCloseStationCard,
      onClearPermanentHighlight,
    });
    mock.setOnPopState(() => coordinator.handlePopState());

    coordinator.activatePermanentHighlight('pin-A');
    coordinator.syncStationCardOpen(true);
    expect(mock.getCursor()).toBe(2);
    expect(readPermanentHighlightHistoryToken(mock.history.state)).toBeNull();
    expect(isStationCardHistoryState(mock.history.state)).toBe(true);

    // Atrás #1 cierra la ficha manteniendo el resaltado A
    mock.pressBrowserBack();
    expect(mock.getCursor()).toBe(1);
    expect(onCloseStationCard).toHaveBeenCalledTimes(1);
    expect(onClearPermanentHighlight).not.toHaveBeenCalled();
    expect(readPermanentHighlightHistoryToken(mock.history.state)).toBe('pin-A');

    // Atrás #2 limpia el resaltado A
    mock.pressBrowserBack();
    expect(mock.getCursor()).toBe(0);
    expect(onClearPermanentHighlight).toHaveBeenCalledTimes(1);
  });

  it('RESALTAR dentro de ficha móvil (sin resaltado previo) actualiza in-place con replaceState sin history.back()', () => {
    const mock = createMockBrowserHistory();
    const onCloseStationCard = vi.fn();
    const onClearPermanentHighlight = vi.fn();

    const coordinator = createOverlayHistoryCoordinator({
      getHistory: () => mock.history,
      getLocationHref: mock.getLocationHref,
      onCloseStationCard,
      onClearPermanentHighlight,
    });
    mock.setOnPopState(() => coordinator.handlePopState());

    coordinator.syncStationCardOpen(true);
    expect(mock.getCursor()).toBe(1);

    coordinator.activatePermanentHighlight('pin-A', {
      upgradeStationCard: true,
    });
    expect(mock.getCursor()).toBe(1);
    expect(mock.getCounts().replace).toBe(1);
    expect(mock.getCounts().back).toBe(0);
    expect(readHistoryStateIndex(mock.history.state)).toBe(1);
    expect(readPermanentHighlightHistoryToken(mock.history.state)).toBe('pin-A');
    expect(isStationCardHistoryState(mock.history.state)).toBe(false);

    // Llamar syncStationCardOpen(false) tras cerrar la tarjeta es un no-op seguro
    coordinator.syncStationCardOpen(false);
    expect(mock.getCounts().back).toBe(0);

    mock.pressBrowserBack();
    expect(mock.getCursor()).toBe(0);
    expect(onClearPermanentHighlight).toHaveBeenCalledTimes(1);
  });

  it('RESALTAR con resaltado previo activo (y reemplazo encadenado A→B→C) actualiza in-place y auto-salta entradas sustituidas en Atrás y deactivatePermanentHighlight', () => {
    // Subcaso 1: Reemplazo encadenado A -> B -> C + un único Atrás vuelve a R@0
    const mockBack = createMockBrowserHistory();
    const onClearBack = vi.fn();
    const coordBack = createOverlayHistoryCoordinator({
      getHistory: () => mockBack.history,
      getLocationHref: mockBack.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: onClearBack,
    });
    mockBack.setOnPopState(() => coordBack.handlePopState());

    coordBack.activatePermanentHighlight('pin-A');
    coordBack.syncStationCardOpen(true);
    coordBack.activatePermanentHighlight('pin-B', { upgradeStationCard: true });
    coordBack.syncStationCardOpen(true);
    coordBack.activatePermanentHighlight('pin-C', { upgradeStationCard: true });

    expect(mockBack.getCursor()).toBe(3);
    expect(mockBack.getCounts().back).toBe(0);
    expect(readPermanentHighlightHistoryToken(mockBack.history.state)).toBe(
      'pin-C',
    );

    mockBack.pressBrowserBack();
    expect(onClearBack).toHaveBeenCalledTimes(1);
    expect(mockBack.getCursor()).toBe(0);
    expect(readHistoryStateIndex(mockBack.history.state)).toBe(0);

    // Subcaso 2: Desactivar explícitamente (clearHighlightedAntenna) también auto-salta pin-A hasta R@0
    const mockDeactivate = createMockBrowserHistory();
    const coordDeactivate = createOverlayHistoryCoordinator({
      getHistory: () => mockDeactivate.history,
      getLocationHref: mockDeactivate.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: vi.fn(),
    });
    mockDeactivate.setOnPopState(() => coordDeactivate.handlePopState());

    coordDeactivate.activatePermanentHighlight('pin-A');
    coordDeactivate.syncStationCardOpen(true);
    coordDeactivate.activatePermanentHighlight('pin-B', {
      upgradeStationCard: true,
    });
    expect(mockDeactivate.getCursor()).toBe(2);

    coordDeactivate.deactivatePermanentHighlight();
    expect(mockDeactivate.getCursor()).toBe(0);
    expect(readHistoryStateIndex(mockDeactivate.history.state)).toBe(0);
  });

  it('QUITAR RESALTADO dentro de ficha móvil mantiene la ficha abierta y limpia ambas entradas al cerrarla (y al reactivar)', () => {
    // Subcaso 1: Quitar resaltado -> cerrar ficha por X -> R@0
    const mock = createMockBrowserHistory();
    const onClose = vi.fn();
    const coord = createOverlayHistoryCoordinator({
      getHistory: () => mock.history,
      getLocationHref: mock.getLocationHref,
      onCloseStationCard: onClose,
      onClearPermanentHighlight: vi.fn(),
    });
    mock.setOnPopState(() => coord.handlePopState());

    coord.activatePermanentHighlight('pin-A');
    coord.syncStationCardOpen(true);
    expect(mock.getCursor()).toBe(2);

    coord.deactivatePermanentHighlight();
    // No hace pop a la ficha abierta
    expect(mock.getCursor()).toBe(2);
    expect(isStationCardHistoryState(mock.history.state)).toBe(true);

    coord.syncStationCardOpen(false);
    expect(mock.getCursor()).toBe(0);
    expect(onClose).not.toHaveBeenCalled();

    // Subcaso 2: Quitar resaltado -> reactivar RESALTAR antes de cerrar -> Atrás limpia todo hasta R@0
    const mockReactivate = createMockBrowserHistory();
    const onClear2 = vi.fn();
    const coord2 = createOverlayHistoryCoordinator({
      getHistory: () => mockReactivate.history,
      getLocationHref: mockReactivate.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: onClear2,
    });
    mockReactivate.setOnPopState(() => coord2.handlePopState());

    coord2.activatePermanentHighlight('pin-A');
    coord2.syncStationCardOpen(true);
    coord2.deactivatePermanentHighlight();
    coord2.activatePermanentHighlight('pin-A2', { upgradeStationCard: true });
    expect(mockReactivate.getCursor()).toBe(2);

    mockReactivate.pressBrowserBack();
    expect(onClear2).toHaveBeenCalledTimes(1);
    expect(mockReactivate.getCursor()).toBe(0);
  });

  it('resuelve carreras de history.back() asíncrono (reabrir rápido, reabrir+cerrar, reabrir+RESALTAR, limpiar resaltado+abrir ficha)', () => {
    // Carrera 1: Cerrar A -> abrir B antes de popstate -> B permanece abierta en índice 1
    const mock1 = createMockBrowserHistory({ asyncBack: true });
    const onClose1 = vi.fn();
    const coord1 = createOverlayHistoryCoordinator({
      getHistory: () => mock1.history,
      getLocationHref: mock1.getLocationHref,
      onCloseStationCard: onClose1,
      onClearPermanentHighlight: vi.fn(),
    });
    mock1.setOnPopState(() => coord1.handlePopState());

    coord1.syncStationCardOpen(true);
    coord1.syncStationCardOpen(false);
    coord1.syncStationCardOpen(true);
    mock1.flushAllBacks();

    expect(onClose1).not.toHaveBeenCalled();
    expect(mock1.getCursor()).toBe(1);
    expect(isStationCardHistoryState(mock1.history.state)).toBe(true);

    mock1.pressBrowserBack();
    expect(onClose1).toHaveBeenCalledTimes(1);
    expect(mock1.getCursor()).toBe(0);

    // Carrera 2: Cerrar A -> abrir B -> cerrar B antes de popstate -> R@0 sin doble pop
    const mock2 = createMockBrowserHistory({ asyncBack: true });
    const coord2 = createOverlayHistoryCoordinator({
      getHistory: () => mock2.history,
      getLocationHref: mock2.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: vi.fn(),
    });
    mock2.setOnPopState(() => coord2.handlePopState());

    coord2.syncStationCardOpen(true);
    coord2.syncStationCardOpen(false);
    coord2.syncStationCardOpen(true);
    coord2.syncStationCardOpen(false);
    expect(mock2.getCounts().back).toBe(1);
    mock2.flushAllBacks();
    expect(mock2.getCursor()).toBe(0);

    // Carrera 3: Cerrar A -> abrir B -> RESALTAR B antes de popstate -> [R@0, H(pin-B)@1]
    const mock3 = createMockBrowserHistory({ asyncBack: true });
    const coord3 = createOverlayHistoryCoordinator({
      getHistory: () => mock3.history,
      getLocationHref: mock3.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: vi.fn(),
    });
    mock3.setOnPopState(() => coord3.handlePopState());

    coord3.syncStationCardOpen(true);
    coord3.syncStationCardOpen(false);
    coord3.syncStationCardOpen(true);
    coord3.activatePermanentHighlight('pin-B', { upgradeStationCard: true });
    mock3.flushAllBacks();
    expect(mock3.getCursor()).toBe(1);
    expect(readPermanentHighlightHistoryToken(mock3.history.state)).toBe(
      'pin-B',
    );
    expect(isStationCardHistoryState(mock3.history.state)).toBe(false);

    // Carrera 4: Limpiar resaltado A (history.back en vuelo) -> abrir ficha B -> [R@0, C(B)@1]
    const mock4 = createMockBrowserHistory({ asyncBack: true });
    const coord4 = createOverlayHistoryCoordinator({
      getHistory: () => mock4.history,
      getLocationHref: mock4.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: vi.fn(),
    });
    mock4.setOnPopState(() => coord4.handlePopState());

    coord4.activatePermanentHighlight('pin-A');
    coord4.deactivatePermanentHighlight();
    coord4.syncStationCardOpen(true);
    mock4.flushAllBacks();
    expect(mock4.getCursor()).toBe(1);
    expect(isStationCardHistoryState(mock4.history.state)).toBe(true);
    expect(readPermanentHighlightHistoryToken(mock4.history.state)).toBeNull();
  });

  it('usa el temporizador de respaldo (200 ms) cuando history.back() es un no-op y destroy() limpia temporizadores', () => {
    vi.useFakeTimers();
    const mock = createMockBrowserHistory({ noOpBack: true });
    const coord = createOverlayHistoryCoordinator({
      getHistory: () => mock.history,
      getLocationHref: mock.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: vi.fn(),
      pendingPopFallbackMs: 200,
    });

    coord.syncStationCardOpen(true);
    const firstToken = readStationCardHistoryToken(mock.history.state);
    coord.syncStationCardOpen(false);
    coord.syncStationCardOpen(true);

    vi.advanceTimersByTime(200);
    expect(mock.getCursor()).toBe(1);
    expect(mock.getCounts().replace).toBe(1);
    expect(readStationCardHistoryToken(mock.history.state)).not.toBe(firstToken);

    // destroy() cancela cualquier temporizador pendiente sin lanzar errores
    coord.syncStationCardOpen(false);
    coord.destroy();
    vi.advanceTimersByTime(500);
    expect(mock.getCursor()).toBe(1);
  });

  it('sincroniza cambios de modo Escritorio ↔ Móvil con la ficha abierta sin cerrarla al pasar a escritorio', () => {
    const mock = createMockBrowserHistory();
    const onClose = vi.fn();
    const coord = createOverlayHistoryCoordinator({
      getHistory: () => mock.history,
      getLocationHref: mock.getLocationHref,
      onCloseStationCard: onClose,
      onClearPermanentHighlight: vi.fn(),
    });
    mock.setOnPopState(() => coord.handlePopState());

    // Escritorio -> Móvil empuja ficha
    coord.syncStationCardOpen(true);
    expect(mock.getCursor()).toBe(1);

    // Móvil -> Escritorio retira la entrada de historial SIN cerrar la ficha lateral
    coord.syncStationCardOpen(false);
    expect(mock.getCursor()).toBe(0);
    expect(onClose).not.toHaveBeenCalled();

    // Escritorio -> Móvil de nuevo vuelve a empujar y Atrás ahora sí cierra la ficha
    coord.syncStationCardOpen(true);
    expect(mock.getCursor()).toBe(1);
    mock.pressBrowserBack();
    expect(mock.getCursor()).toBe(0);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('gestiona navegación de rutas, enlace profundo sobre ficha enterrada, edición manual de hash (state: null) y recarga con estado huérfano', () => {
    // 1. Navegación anidada / (Card A) -> /novedades@2 -> /eliminaciones@3 -> Atrás -> Atrás -> Atrás
    const mockNested = createMockBrowserHistory();
    const onCloseNested = vi.fn();
    const coordNested = createOverlayHistoryCoordinator({
      getHistory: () => mockNested.history,
      getLocationHref: mockNested.getLocationHref,
      onCloseStationCard: onCloseNested,
      onClearPermanentHighlight: vi.fn(),
    });
    mockNested.setOnPopState(() => coordNested.handlePopState());

    coordNested.syncStationCardOpen(true);
    mockNested.pushExternalRoute('https://lodix12.github.io/WEB-DE-ANTENAS/#/novedades', {
      __TSR_index: 2,
      key: 'nov-2',
      __TSR_key: 'nov-2',
    });
    mockNested.pushExternalRoute(
      'https://lodix12.github.io/WEB-DE-ANTENAS/#/eliminaciones',
      { __TSR_index: 3, key: 'elim-3', __TSR_key: 'elim-3' },
    );

    mockNested.pressBrowserBack(); // -> /novedades@2
    expect(onCloseNested).not.toHaveBeenCalled();
    mockNested.pressBrowserBack(); // -> Card A@1
    expect(onCloseNested).not.toHaveBeenCalled();
    mockNested.pressBrowserBack(); // -> Root@0
    expect(onCloseNested).toHaveBeenCalledTimes(1);

    // 2. / (Card A@1) -> /novedades@2 -> deep link #/?gid=B@3 (Card B@4) -> Atrás x3 auto-salta Card A@1
    const mockDeep = createMockBrowserHistory();
    const onCloseDeep = vi.fn();
    const coordDeep = createOverlayHistoryCoordinator({
      getHistory: () => mockDeep.history,
      getLocationHref: mockDeep.getLocationHref,
      onCloseStationCard: onCloseDeep,
      onClearPermanentHighlight: vi.fn(),
    });
    mockDeep.setOnPopState(() => coordDeep.handlePopState());

    coordDeep.syncStationCardOpen(true); // Card A@1
    mockDeep.pushExternalRoute('https://lodix12.github.io/WEB-DE-ANTENAS/#/novedades', {
      __TSR_index: 2,
      key: 'nov-2',
      __TSR_key: 'nov-2',
    });
    mockDeep.pushExternalRoute('https://lodix12.github.io/WEB-DE-ANTENAS/#/?gid=B', {
      __TSR_index: 3,
      key: 'map-3',
      __TSR_key: 'map-3',
    });
    coordDeep.syncStationCardOpen(true); // Card B@4 (marca Card A@1 como sustituida)
    expect(mockDeep.getCursor()).toBe(4);

    mockDeep.pressBrowserBack(); // cierra Card B -> map-3
    expect(onCloseDeep).toHaveBeenCalledTimes(1);
    expect(mockDeep.getCursor()).toBe(3);

    mockDeep.pressBrowserBack(); // -> /novedades@2
    expect(mockDeep.getCursor()).toBe(2);

    mockDeep.pressBrowserBack(); // pasa por Card A@1 sustituida -> auto-salta a Root@0
    expect(mockDeep.getCursor()).toBe(0);

    // 3. Edición manual de hash (state === null) cierra ficha y auto-salta al volver
    const mockHash = createMockBrowserHistory();
    const onCloseHash = vi.fn();
    const coordHash = createOverlayHistoryCoordinator({
      getHistory: () => mockHash.history,
      getLocationHref: mockHash.getLocationHref,
      onCloseStationCard: onCloseHash,
      onClearPermanentHighlight: vi.fn(),
    });
    mockHash.setOnPopState(() => coordHash.handlePopState());

    coordHash.syncStationCardOpen(true); // Card@1
    mockHash.simulateManualHashNavigation(
      'https://lodix12.github.io/WEB-DE-ANTENAS/#/novedades',
    );
    expect(onCloseHash).toHaveBeenCalledTimes(1);
    mockHash.pressBrowserBack(); // pasa por Card@1 sustituida -> auto-salta a Root@0
    expect(mockHash.getCursor()).toBe(0);

    // 4. Recarga con estado huérfano de ficha: reutiliza en index > 0, empuja en index === 0
    const mockOrphanNonRoot = createMockBrowserHistory({
      initialState: {
        __TSR_index: 1,
        key: 'old',
        __TSR_key: 'old',
        [STATION_CARD_HISTORY_KEY]: true,
        [STATION_CARD_HISTORY_TOKEN_KEY]: 'stale-card',
      },
    });
    const coordOrphanNonRoot = createOverlayHistoryCoordinator({
      getHistory: () => mockOrphanNonRoot.history,
      getLocationHref: mockOrphanNonRoot.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: vi.fn(),
    });
    coordOrphanNonRoot.syncStationCardOpen(true);
    expect(mockOrphanNonRoot.getCounts().replace).toBe(1);
    expect(mockOrphanNonRoot.getCounts().push).toBe(0);
    expect(readHistoryStateIndex(mockOrphanNonRoot.history.state)).toBe(1);

    const mockOrphanRoot = createMockBrowserHistory({
      initialState: {
        __TSR_index: 0,
        key: 'root-card',
        __TSR_key: 'root-card',
        [STATION_CARD_HISTORY_KEY]: true,
        [STATION_CARD_HISTORY_TOKEN_KEY]: 'stale-root-card',
      },
    });
    const coordOrphanRoot = createOverlayHistoryCoordinator({
      getHistory: () => mockOrphanRoot.history,
      getLocationHref: mockOrphanRoot.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: vi.fn(),
    });
    coordOrphanRoot.syncStationCardOpen(true);
    expect(mockOrphanRoot.getCounts().push).toBe(1);
    expect(readHistoryStateIndex(mockOrphanRoot.history.state)).toBe(1);
  });

  it('auto-desenrolla entradas zombi al pulsar Adelante (Forward) tras cerrar ficha, desactivar resaltado o sustituir resaltados', () => {
    // Repro 1: Card -> Back -> Forward -> Highlight -> Back (cursor === 0)
    const mock1 = createMockBrowserHistory();
    let cardOpen1 = false;
    const onClose1 = vi.fn(() => {
      cardOpen1 = false;
    });
    const onClear1 = vi.fn();
    const coord1 = createOverlayHistoryCoordinator({
      getHistory: () => mock1.history,
      getLocationHref: mock1.getLocationHref,
      onCloseStationCard: onClose1,
      onClearPermanentHighlight: onClear1,
    });
    mock1.setOnPopState(() => coord1.handlePopState());

    cardOpen1 = true;
    coord1.syncStationCardOpen(true);
    mock1.pressBrowserBack();
    expect(cardOpen1).toBe(false);
    expect(mock1.getCursor()).toBe(0);

    mock1.pressBrowserForward();
    expect(mock1.getCursor()).toBe(0);

    coord1.activatePermanentHighlight('pin-B');
    expect(mock1.getCursor()).toBe(1);
    mock1.pressBrowserBack();
    expect(onClear1).toHaveBeenCalledTimes(1);
    expect(mock1.getCursor()).toBe(0);

    // Repro 2: Highlight A -> Back -> Forward -> Highlight B -> Back (cursor === 0)
    const mock2 = createMockBrowserHistory();
    const onClear2 = vi.fn();
    const coord2 = createOverlayHistoryCoordinator({
      getHistory: () => mock2.history,
      getLocationHref: mock2.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: onClear2,
    });
    mock2.setOnPopState(() => coord2.handlePopState());

    coord2.activatePermanentHighlight('pin-A');
    mock2.pressBrowserBack();
    expect(mock2.getCursor()).toBe(0);

    mock2.pressBrowserForward();
    expect(mock2.getCursor()).toBe(0);

    coord2.activatePermanentHighlight('pin-B');
    expect(mock2.getCursor()).toBe(1);
    mock2.pressBrowserBack();
    expect(onClear2).toHaveBeenCalledTimes(2);
    expect(mock2.getCursor()).toBe(0);

    // Repro 3: Card -> cierre por X -> Forward (auto-vuelve a cursor === 0 sin reabrir)
    const mock3 = createMockBrowserHistory();
    let cardOpen3 = true;
    const coord3 = createOverlayHistoryCoordinator({
      getHistory: () => mock3.history,
      getLocationHref: mock3.getLocationHref,
      onCloseStationCard: () => {
        cardOpen3 = false;
      },
      onClearPermanentHighlight: vi.fn(),
    });
    mock3.setOnPopState(() => coord3.handlePopState());

    coord3.syncStationCardOpen(true);
    cardOpen3 = false;
    coord3.syncStationCardOpen(false);
    expect(mock3.getCursor()).toBe(0);

    mock3.pressBrowserForward();
    expect(mock3.getCursor()).toBe(0);
    expect(cardOpen3).toBe(false);

    // Repro 4: Highlight A -> Card B -> RESALTAR B -> Back -> Forward (incluso repetido) -> cursor === 0
    const mock4 = createMockBrowserHistory();
    const onClear4 = vi.fn();
    const coord4 = createOverlayHistoryCoordinator({
      getHistory: () => mock4.history,
      getLocationHref: mock4.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: onClear4,
    });
    mock4.setOnPopState(() => coord4.handlePopState());

    coord4.activatePermanentHighlight('pin-A');
    coord4.syncStationCardOpen(true);
    coord4.activatePermanentHighlight('pin-B', { upgradeStationCard: true });
    mock4.pressBrowserBack();
    expect(onClear4).toHaveBeenCalledTimes(1);
    expect(mock4.getCursor()).toBe(0);

    mock4.pressBrowserForward();
    expect(mock4.getCursor()).toBe(0);
    mock4.pressBrowserForward();
    expect(mock4.getCursor()).toBe(0);

    // Repro 5: Highlight A + Card B -> Back (cierra B, mantiene A@1) -> Forward (vuelve a A@1 manteniendo A activo)
    const mock5 = createMockBrowserHistory();
    const onClose5 = vi.fn();
    const onClear5 = vi.fn();
    const coord5 = createOverlayHistoryCoordinator({
      getHistory: () => mock5.history,
      getLocationHref: mock5.getLocationHref,
      onCloseStationCard: onClose5,
      onClearPermanentHighlight: onClear5,
    });
    mock5.setOnPopState(() => coord5.handlePopState());

    coord5.activatePermanentHighlight('pin-A');
    coord5.syncStationCardOpen(true);
    mock5.pressBrowserBack();
    expect(mock5.getCursor()).toBe(1);
    expect(onClose5).toHaveBeenCalledTimes(1);
    expect(onClear5).not.toHaveBeenCalled();

    mock5.pressBrowserForward();
    expect(mock5.getCursor()).toBe(1);
    expect(readPermanentHighlightHistoryToken(mock5.history.state)).toBe('pin-A');
    expect(onClear5).not.toHaveBeenCalled();
  });

  it('reemplaza in-place un resaltado permanente huérfano tras recarga en index > 0 (y empuja en index === 0)', () => {
    const rootFrame = {
      state: { __TSR_index: 0, key: 'root-0', __TSR_key: 'root-0' },
      url: 'https://lodix12.github.io/WEB-DE-ANTENAS/#/',
    };
    const orphanHighlightFrame = {
      state: {
        __TSR_index: 1,
        key: 'old-pin',
        __TSR_key: 'old-pin',
        [PERMANENT_HIGHLIGHT_HISTORY_KEY]: 'stale-pin',
      },
      url: 'https://lodix12.github.io/WEB-DE-ANTENAS/#/',
    };

    // 1. activatePermanentHighlight reemplaza in-place en index > 0
    const mockPin = createMockBrowserHistory({
      initialFrames: [rootFrame, orphanHighlightFrame],
      initialCursor: 1,
    });
    const coordPin = createOverlayHistoryCoordinator({
      getHistory: () => mockPin.history,
      getLocationHref: mockPin.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: vi.fn(),
    });
    mockPin.setOnPopState(() => coordPin.handlePopState());

    coordPin.activatePermanentHighlight('pin-new');
    expect(mockPin.getCounts()).toEqual({ push: 0, replace: 1, back: 0 });
    expect(mockPin.getCursor()).toBe(1);
    expect(readPermanentHighlightHistoryToken(mockPin.history.state)).toBe(
      'pin-new',
    );

    mockPin.pressBrowserBack();
    expect(mockPin.getCursor()).toBe(0);

    // 2. syncStationCardOpen(true) también reemplaza in-place un resaltado huérfano en index > 0
    const mockCard = createMockBrowserHistory({
      initialFrames: [rootFrame, orphanHighlightFrame],
      initialCursor: 1,
    });
    const coordCard = createOverlayHistoryCoordinator({
      getHistory: () => mockCard.history,
      getLocationHref: mockCard.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: vi.fn(),
    });
    mockCard.setOnPopState(() => coordCard.handlePopState());

    coordCard.syncStationCardOpen(true);
    expect(mockCard.getCounts()).toEqual({ push: 0, replace: 1, back: 0 });
    expect(mockCard.getCursor()).toBe(1);
    expect(isStationCardHistoryState(mockCard.history.state)).toBe(true);
    expect(readPermanentHighlightHistoryToken(mockCard.history.state)).toBeNull();

    // 3. Resaltado huérfano en raíz (index === 0) SÍ empuja para que Atrás nunca salga de la app
    const mockRootOrphan = createMockBrowserHistory({
      initialState: {
        __TSR_index: 0,
        key: 'root-pin',
        __TSR_key: 'root-pin',
        [PERMANENT_HIGHLIGHT_HISTORY_KEY]: 'stale-root-pin',
      },
    });
    const coordRootOrphan = createOverlayHistoryCoordinator({
      getHistory: () => mockRootOrphan.history,
      getLocationHref: mockRootOrphan.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: vi.fn(),
    });
    mockRootOrphan.setOnPopState(() => coordRootOrphan.handlePopState());

    coordRootOrphan.activatePermanentHighlight('pin-after-root');
    expect(mockRootOrphan.getCounts()).toEqual({ push: 1, replace: 0, back: 0 });
    expect(mockRootOrphan.getCursor()).toBe(1);
    mockRootOrphan.pressBrowserBack();
    expect(mockRootOrphan.getCursor()).toBe(0);
  });

  it('desenrolla limpiamente a cursor 0 cuando flushDeferredPushes desplaza una ficha o resaltado previo en carrera asíncrona', () => {
    // Repro determinista de 6 pasos con asyncBack: true
    const mock = createMockBrowserHistory({ asyncBack: true });
    const coord = createOverlayHistoryCoordinator({
      getHistory: () => mock.history,
      getLocationHref: mock.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: vi.fn(),
    });
    mock.setOnPopState(() => coord.handlePopState());

    // 1. Abrir ficha (C(c1)@1)
    coord.syncStationCardOpen(true);
    // 2. Activar resaltado encima sin upgrade (H(p1)@2)
    coord.activatePermanentHighlight('p1', { upgradeStationCard: false });
    // 3. Desactivar resaltado (history.back 2->1 en vuelo)
    coord.deactivatePermanentHighlight();
    // 4. Antes de que llegue popstate: encolar H(p2) y C(c2)
    coord.activatePermanentHighlight('p2', { upgradeStationCard: false });
    coord.syncStationCardOpen(true);
    // 5. Llega popstate 2->1 sobre C(c1)@1 y se aplica la cola diferida
    mock.flushAllBacks();
    expect(isStationCardHistoryState(mock.history.state)).toBe(true);

    // 6. Cerrar ficha + desactivar resaltado + vaciar backs asíncronos -> DEBE llegar limpiamente a cursor 0
    coord.syncStationCardOpen(false);
    coord.deactivatePermanentHighlight();
    mock.flushAllBacks();
    expect(mock.getCursor()).toBe(0);
    expect(readHistoryStateIndex(mock.history.state)).toBe(0);
  });

  it('continúa desenrollando una entrada sustituida cuando flushDeferredPushes("replace") descarta todos los elementos por predicado', () => {
    const mock = createMockBrowserHistory({ asyncBack: true });
    let cardOpenInMobile = true;
    const coord = createOverlayHistoryCoordinator({
      getHistory: () => mock.history,
      getLocationHref: mock.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: vi.fn(),
      isStationCardOpenInMobile: () => cardOpenInMobile,
    });
    mock.setOnPopState(() => coord.handlePopState());

    // Construir [R@0, H(pin-A)@1 (sustituida), H(pin-B)@2]
    coord.activatePermanentHighlight('pin-A');
    coord.syncStationCardOpen(true);
    coord.activatePermanentHighlight('pin-B', { upgradeStationCard: true });
    expect(mock.getCursor()).toBe(2);

    // Iniciar back asíncrono 2->1 y encolar ficha diferida cuyo predicado pasa a false antes de popstate
    coord.deactivatePermanentHighlight();
    coord.syncStationCardOpen(true);
    cardOpenInMobile = false;

    mock.flushAllBacks();
    expect(mock.getCursor()).toBe(0);
    expect(readHistoryStateIndex(mock.history.state)).toBe(0);
  });

  it('usa 500 ms por defecto como temporizador de respaldo para WebViews móviles lentos', () => {
    vi.useFakeTimers();
    const mock = createMockBrowserHistory({ noOpBack: true });
    const coord = createOverlayHistoryCoordinator({
      getHistory: () => mock.history,
      getLocationHref: mock.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: vi.fn(),
    });

    coord.syncStationCardOpen(true);
    const firstToken = readStationCardHistoryToken(mock.history.state);
    coord.syncStationCardOpen(false);
    coord.syncStationCardOpen(true);

    // A los 250 ms todavía espera al popstate real
    vi.advanceTimersByTime(250);
    expect(readStationCardHistoryToken(mock.history.state)).toBe(firstToken);
    expect(mock.getCounts().replace).toBe(0);

    // Al alcanzar 500 ms aplica el reemplazo de respaldo
    vi.advanceTimersByTime(250);
    expect(mock.getCounts().replace).toBe(1);
    expect(readStationCardHistoryToken(mock.history.state)).not.toBe(firstToken);
    coord.destroy();
  });

  it('evita encadenar history.back() en exceso ante Adelante (Forward) rápido asíncrono (PROBE A1, A2, A3 y PROBE B)', () => {
    const createSentinelHarness = (
      externalCount: number,
      appFrames: MockHistoryFrame[],
      initialAppCursor: number,
    ) => {
      const externalFrames: MockHistoryFrame[] = Array.from(
        { length: externalCount },
        (_, idx) => ({
          state: { __externalSentinel: -(externalCount - idx) },
          url: `https://external.example/page-${idx}`,
        }),
      );
      const mock = createMockBrowserHistory({
        initialFrames: [...externalFrames, ...appFrames],
        initialCursor: externalCount + initialAppCursor,
        asyncBack: true,
      });
      let poppedBelowRoot = 0;
      const origSetOnPopState = mock.setOnPopState;
      mock.setOnPopState = (listener) => {
        origSetOnPopState(() => {
          if (mock.getCursor() < externalCount) {
            poppedBelowRoot += 1;
            return;
          }
          listener();
        });
      };
      return {
        mock,
        getAppCursor: () => mock.getCursor() - externalCount,
        getPoppedBelowRoot: () => poppedBelowRoot,
      };
    };

    const rootFrame: MockHistoryFrame = {
      state: { __TSR_index: 0, key: 'root-0', __TSR_key: 'root-0' },
      url: 'https://lodix12.github.io/WEB-DE-ANTENAS/#/',
    };

    // PROBE A1: 2x Forward rápido en raíz con centinela External@-1
    const hA1 = createSentinelHarness(1, [rootFrame], 0);
    const coordA1 = createOverlayHistoryCoordinator({
      getHistory: () => hA1.mock.history,
      getLocationHref: hA1.mock.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: vi.fn(),
    });
    hA1.mock.setOnPopState(() => coordA1.handlePopState());

    coordA1.activatePermanentHighlight('pin-A');
    coordA1.syncStationCardOpen(true);
    coordA1.activatePermanentHighlight('pin-B', { upgradeStationCard: true });
    hA1.mock.pressBrowserBack();
    hA1.mock.flushAllBacks();
    expect(hA1.getAppCursor()).toBe(0);
    const backsBeforeA1 = hA1.mock.getCounts().back;

    hA1.mock.pressBrowserForward();
    hA1.mock.pressBrowserForward();
    hA1.mock.flushAllBacks();
    expect(hA1.mock.getCounts().back - backsBeforeA1).toBe(2);
    expect(hA1.getAppCursor()).toBe(0);
    expect(hA1.getPoppedBelowRoot()).toBe(0);

    // PROBE A2: 2x Forward rápido desde #/map@1 encima de #/novedades@0
    const mapFrame: MockHistoryFrame = {
      state: { __TSR_index: 1, key: 'map-1', __TSR_key: 'map-1' },
      url: 'https://lodix12.github.io/WEB-DE-ANTENAS/#/map',
    };
    const hA2 = createSentinelHarness(1, [rootFrame, mapFrame], 1);
    const coordA2 = createOverlayHistoryCoordinator({
      getHistory: () => hA2.mock.history,
      getLocationHref: hA2.mock.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: vi.fn(),
    });
    hA2.mock.setOnPopState(() => coordA2.handlePopState());

    coordA2.activatePermanentHighlight('pin-A');
    coordA2.syncStationCardOpen(true);
    coordA2.activatePermanentHighlight('pin-B', { upgradeStationCard: true });
    hA2.mock.pressBrowserBack();
    hA2.mock.flushAllBacks();
    expect(hA2.getAppCursor()).toBe(1);
    const backsBeforeA2 = hA2.mock.getCounts().back;

    hA2.mock.pressBrowserForward();
    hA2.mock.pressBrowserForward();
    hA2.mock.flushAllBacks();
    expect(hA2.mock.getCounts().back - backsBeforeA2).toBe(2);
    expect(hA2.getAppCursor()).toBe(1);
    expect(hA2.mock.getLocationHref()).toBe(
      'https://lodix12.github.io/WEB-DE-ANTENAS/#/map',
    );
    expect(hA2.getPoppedBelowRoot()).toBe(0);

    // PROBE A3: 3x Forward rápido sobre 3 frames muertos [Ext@-3..-1, R@0, H(A)@1, H(B)@2, H(C)@3]
    const hA3 = createSentinelHarness(3, [rootFrame], 0);
    const coordA3 = createOverlayHistoryCoordinator({
      getHistory: () => hA3.mock.history,
      getLocationHref: hA3.mock.getLocationHref,
      onCloseStationCard: vi.fn(),
      onClearPermanentHighlight: vi.fn(),
    });
    hA3.mock.setOnPopState(() => coordA3.handlePopState());

    coordA3.activatePermanentHighlight('pin-A');
    coordA3.syncStationCardOpen(true);
    coordA3.activatePermanentHighlight('pin-B', { upgradeStationCard: true });
    coordA3.syncStationCardOpen(true);
    coordA3.activatePermanentHighlight('pin-C', { upgradeStationCard: true });
    hA3.mock.pressBrowserBack();
    hA3.mock.flushAllBacks();
    expect(hA3.getAppCursor()).toBe(0);
    const backsBeforeA3 = hA3.mock.getCounts().back;

    hA3.mock.pressBrowserForward();
    hA3.mock.pressBrowserForward();
    hA3.mock.pressBrowserForward();
    hA3.mock.flushAllBacks();
    expect(hA3.mock.getCounts().back - backsBeforeA3).toBe(3);
    expect(hA3.getAppCursor()).toBe(0);
    expect(hA3.getPoppedBelowRoot()).toBe(0);

    // PROBE B: Forward interrumpiendo pendingPop en vuelo + deferredPushes (Card B)
    const hB = createSentinelHarness(1, [rootFrame], 0);
    let cardOpenB = false;
    const onCloseB = vi.fn(() => {
      cardOpenB = false;
    });
    const coordB = createOverlayHistoryCoordinator({
      getHistory: () => hB.mock.history,
      getLocationHref: hB.mock.getLocationHref,
      onCloseStationCard: onCloseB,
      onClearPermanentHighlight: vi.fn(),
      isStationCardOpenInMobile: () => cardOpenB,
    });
    hB.mock.setOnPopState(() => coordB.handlePopState());

    cardOpenB = true;
    coordB.syncStationCardOpen(true); // C(c1)@1
    const c1Token = readStationCardHistoryToken(hB.mock.history.state);
    hB.mock.pushExternalRoute(
      'https://lodix12.github.io/WEB-DE-ANTENAS/#/novedades',
      { __TSR_index: 2, key: 'nov-2', __TSR_key: 'nov-2' },
    );
    hB.mock.pressBrowserBack(); // -> C(c1)@1
    expect(hB.getAppCursor()).toBe(1);
    expect(onCloseB).not.toHaveBeenCalled();

    // Cerrar Card A (encola back 1->0), reabrir Card B (deferredPushes), y pulsar Forward (1->2) antes de que dispare back
    cardOpenB = false;
    coordB.syncStationCardOpen(false);
    cardOpenB = true;
    coordB.syncStationCardOpen(true);
    hB.mock.pressBrowserForward(); // -> R_nov@2 mientras pendingPop sigue activo
    hB.mock.flushAllBacks(); // back 2->1 aterriza en C(c1)@1 y reemplaza in-place con C(c2)@1

    expect(cardOpenB).toBe(true);
    expect(onCloseB).not.toHaveBeenCalled();
    expect(hB.getAppCursor()).toBe(1);
    expect(isStationCardHistoryState(hB.mock.history.state)).toBe(true);
    expect(readStationCardHistoryToken(hB.mock.history.state)).not.toBe(c1Token);
    expect(hB.getPoppedBelowRoot()).toBe(0);
  });

  it('supera 500 pruebas aleatorias Async + Forward sin restricciones + rutas + huérfanos sin cruzar nunca bajo raíz', () => {
    const createRng = (seed: number) => {
      let s = seed >>> 0;
      return () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 0x100000000;
      };
    };

    for (let seed = 1; seed <= 500; seed++) {
      const rand = createRng(seed);
      const startWithOrphan = seed % 5 === 0;
      const orphanKind = seed % 10 === 0 ? 'card' : 'highlight';
      const externalCount = 2;
      const externalFrames: MockHistoryFrame[] = [
        { state: { __ext: -2 }, url: 'https://external.example/0' },
        { state: { __ext: -1 }, url: 'https://external.example/1' },
      ];
      const rootFrame: MockHistoryFrame = {
        state: { __TSR_index: 0, key: 'root-0', __TSR_key: 'root-0' },
        url: 'https://lodix12.github.io/WEB-DE-ANTENAS/#/',
      };
      const initialAppFrames: MockHistoryFrame[] = startWithOrphan
        ? [
            rootFrame,
            {
              state:
                orphanKind === 'card'
                  ? {
                      __TSR_index: 1,
                      key: 'orphan-1',
                      __TSR_key: 'orphan-1',
                      [STATION_CARD_HISTORY_KEY]: true,
                      [STATION_CARD_HISTORY_TOKEN_KEY]: 'stale-card',
                    }
                  : {
                      __TSR_index: 1,
                      key: 'orphan-1',
                      __TSR_key: 'orphan-1',
                      [PERMANENT_HIGHLIGHT_HISTORY_KEY]: 'stale-pin',
                    },
              url: 'https://lodix12.github.io/WEB-DE-ANTENAS/#/',
            },
          ]
        : [rootFrame];

      const mock = createMockBrowserHistory({
        initialFrames: [...externalFrames, ...initialAppFrames],
        initialCursor: externalCount + initialAppFrames.length - 1,
        asyncBack: true,
      });

      let poppedBelowRoot = 0;
      let cardOpen = false;
      let highlightToken: string | null = null;
      let pinSeq = 0;
      let routeSeq = 0;

      const coord = createOverlayHistoryCoordinator({
        getHistory: () => mock.history,
        getLocationHref: mock.getLocationHref,
        onCloseStationCard: () => {
          cardOpen = false;
        },
        onClearPermanentHighlight: () => {
          highlightToken = null;
        },
        isStationCardOpenInMobile: () => cardOpen,
        isPermanentHighlightActive: () => highlightToken !== null,
      });

      mock.setOnPopState(() => {
        if (mock.getCursor() < externalCount) {
          poppedBelowRoot += 1;
          return;
        }
        coord.handlePopState();
      });

      for (let step = 0; step < 80; step++) {
        const r = rand();
        const appCursor = mock.getCursor() - externalCount;

        if (r < 0.16) {
          cardOpen = true;
          coord.syncStationCardOpen(true);
        } else if (r < 0.28) {
          cardOpen = false;
          coord.syncStationCardOpen(false);
        } else if (r < 0.42) {
          pinSeq += 1;
          const upgrade = cardOpen && rand() < 0.7;
          if (upgrade) {
            cardOpen = false;
          }
          highlightToken = `pin-${seed}-${pinSeq}`;
          coord.activatePermanentHighlight(highlightToken, {
            upgradeStationCard: upgrade,
          });
        } else if (r < 0.52) {
          highlightToken = null;
          coord.deactivatePermanentHighlight();
        } else if (r < 0.62) {
          routeSeq += 1;
          const prevIdx = readHistoryStateIndex(mock.history.state) ?? 0;
          mock.pushExternalRoute(
            `https://lodix12.github.io/WEB-DE-ANTENAS/#/route-${routeSeq}`,
            {
              __TSR_index: prevIdx + 1,
              key: `r-${routeSeq}`,
              __TSR_key: `r-${routeSeq}`,
            },
          );
        } else if (r < 0.74) {
          // Adelante (Forward) sin restricciones, incluso con pendingPop en vuelo
          mock.pressBrowserForward();
        } else if (r < 0.86) {
          // Atrás del usuario solo cuando estamos por encima de la raíz y sin backs pendientes en cola
          if (appCursor > 0 && !mock.flushNextBack()) {
            mock.pressBrowserBack();
          }
        } else {
          mock.flushNextBack();
        }

        expect(poppedBelowRoot, `seed=${seed} step=${step}`).toBe(0);
      }

      mock.flushAllBacks();
      expect(poppedBelowRoot, `seed=${seed} after flush`).toBe(0);
      expect(mock.getCursor(), `seed=${seed} final cursor`).toBeGreaterThanOrEqual(
        externalCount,
      );
      coord.destroy();
    }
  });
});

describe('contratos de integración en useEliminacionesData y WorkspaceProvider', () => {
  it('verifica que useEliminacionesData soporta { enabled?: boolean } por defecto true y WorkspaceProvider coordina historial móvil', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };

    const elimSource = readFileSync(
      new URL('../hooks/useEliminacionesData.ts', import.meta.url),
      'utf-8',
    );
    expect(elimSource).toContain('export interface UseEliminacionesDataOptions');
    expect(elimSource).toContain(
      'export function useEliminacionesData(options?: UseEliminacionesDataOptions)',
    );
    expect(elimSource).toContain('const enabled = options?.enabled ?? true;');
    expect(elimSource).toMatch(/queryKey:\s*\['eliminaciones-dataset'\],\s*enabled,/s);
    expect(elimSource).toMatch(/useLiveScanDelta\(\{\s*enabled,/s);

    const workspaceSource = readFileSync(
      new URL('../hooks/WorkspaceProvider.tsx', import.meta.url),
      'utf-8',
    );
    expect(workspaceSource).toContain('createOverlayHistoryCoordinator');
    expect(workspaceSource).toContain('buildStationCardHistoryState');
    expect(workspaceSource).toContain('shouldCloseStationCardOnPopState');
    expect(workspaceSource).toContain('upgradeStationCard: hasOpenMobileCard');
    expect(workspaceSource).toContain('buildRegionModalHistoryState');
    expect(workspaceSource).toContain('shouldCloseRegionModalOnPopState');
    expect(workspaceSource).toContain('syncRegionModalOpen');
  });
});

describe('OverlayHistoryCoordinator — modal Región (botón Atrás cierra solo el modal sin limpiar selecciones)', () => {
  it('empuja estado region-modal con __TSR_index+1 y Atrás cierra únicamente el modal sin tocar overlays subyacentes', () => {
    const token = createRegionModalHistoryToken(1700000000000);
    const pushed = buildRegionModalHistoryState(
      { __TSR_index: 2, key: 'k2', __TSR_key: 'k2' },
      token,
      'push',
    );
    expect(pushed[REGION_MODAL_HISTORY_KEY]).toBe(token);
    expect(readRegionModalHistoryToken(pushed)).toBe(token);
    expect(isRegionModalHistoryState(pushed)).toBe(true);
    expect(readHistoryStateIndex(pushed)).toBe(3);
    expect(
      shouldCloseRegionModalOnPopState({ token, index: 3 }, { __TSR_index: 2 }),
    ).toBe(true);
    expect(shouldCloseRegionModalOnPopState({ token, index: 3 }, pushed)).toBe(
      false,
    );

    const mock = createMockBrowserHistory();
    let regionModalOpen = false;
    let highlightActive = false;
    let regionCloseCalls = 0;

    const coord = createOverlayHistoryCoordinator({
      getHistory: () => mock.history,
      getLocationHref: () => mock.getLocationHref(),
      onCloseStationCard: () => {},
      onClearPermanentHighlight: () => {
        highlightActive = false;
      },
      onCloseRegionModal: () => {
        regionModalOpen = false;
        regionCloseCalls += 1;
      },
      isPermanentHighlightActive: () => highlightActive,
      isRegionModalOpen: () => regionModalOpen,
    });
    mock.setOnPopState(() => coord.handlePopState(mock.history.state));

    // 1. Abrir modal Región sobre resaltado permanente activo y pulsar Atrás: cierra SOLO el modal Región
    highlightActive = true;
    coord.activatePermanentHighlight('hl-region-test');
    expect(mock.getCursor()).toBe(1);

    regionModalOpen = true;
    coord.syncRegionModalOpen(true);
    expect(mock.getCursor()).toBe(2);
    expect(isRegionModalHistoryState(mock.history.state)).toBe(true);

    mock.pressBrowserBack();
    expect(regionModalOpen).toBe(false);
    expect(regionCloseCalls).toBe(1);
    expect(highlightActive).toBe(true);
    expect(mock.getCursor()).toBe(1);

    // 2. Reabrir y cerrar con botón X (programático): hace back limpio sin disparar onCloseRegionModal extra
    regionModalOpen = true;
    coord.syncRegionModalOpen(true);
    expect(mock.getCursor()).toBe(2);

    regionModalOpen = false;
    coord.syncRegionModalOpen(false);
    expect(mock.getCursor()).toBe(1);
    expect(regionCloseCalls).toBe(1);
    expect(highlightActive).toBe(true);

    // 3. Segundo Atrás limpia el resaltado permanente
    mock.pressBrowserBack();
    expect(highlightActive).toBe(false);
    expect(mock.getCursor()).toBe(0);

    coord.destroy();
  });
});

