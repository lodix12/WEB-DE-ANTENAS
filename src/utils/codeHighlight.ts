import type { FeatureCollection, Point } from 'geojson';
import type { AntennaRecord, OperatorKey } from '../types/antena';
import {
  CODE_HIGHLIGHT_DURATION_MS,
  type HighlightedAntennaTarget,
} from '../types/map';

export interface CodeHighlightFeatureProperties {
  antennaId: string;
  gid: string;
  matchedCode: string;
  label: string;
  op: OperatorKey;
}

export interface CodeHighlightAnimationFrame {
  fade: number;
  pulse1Radius: number;
  pulse1FillOpacity: number;
  pulse1StrokeOpacity: number;
  pulse2Radius: number;
  pulse2FillOpacity: number;
  pulse2StrokeOpacity: number;
  ringFillOpacity: number;
  ringStrokeOpacity: number;
  casingStrokeOpacity: number;
  labelOpacity: number;
}

export interface PermanentHighlightHistoryEntry {
  token: string;
  index: number;
}

export interface StationCardHistoryEntry {
  token: string;
  index: number;
}

export const PERMANENT_HIGHLIGHT_HISTORY_KEY = '__webAntenasPinnedHighlight';
export const STATION_CARD_HISTORY_KEY = '__webAntenasStationCard';
export const STATION_CARD_HISTORY_TOKEN_KEY = '__webAntenasStationCardToken';

export const EMPTY_CODE_HIGHLIGHT_GEOJSON: FeatureCollection<
  Point,
  CodeHighlightFeatureProperties
> = {
  type: 'FeatureCollection',
  features: [],
};

const CODE_HIGHLIGHT_PULSE_CYCLE_MS = 1400;
const CODE_HIGHLIGHT_FADEOUT_MS = 1000;
const DEFAULT_PENDING_POP_FALLBACK_MS = 500;

/**
 * Indica si un objetivo de resaltado está fijado de forma permanente (por pulsación prolongada)
 * en lugar de ser un resaltado temporal de 10 s por búsqueda de código.
 */
export function isPermanentHighlightedAntenna(
  target: HighlightedAntennaTarget | null | undefined,
): boolean {
  return Boolean(
    target && (target.permanent === true || target.expiresAt === null),
  );
}

/**
 * Crea un objetivo de resaltado permanente para una antena mantenida pulsada en el mapa.
 */
export function createPermanentHighlightTarget(
  antenna: AntennaRecord,
  now: number = Date.now(),
  token: string = `pin-${now}-${Math.random().toString(36).slice(2, 7)}`,
): HighlightedAntennaTarget {
  return {
    antenna,
    matchedCode: antenna.gid,
    token,
    startedAt: now,
    expiresAt: null,
    permanent: true,
  };
}

/**
 * Crea un token único para entradas de historial asociadas a la ficha móvil a pantalla completa.
 */
export function createStationCardHistoryToken(
  now: number = Date.now(),
): string {
  return `card-${now}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Determina si una antena o emplazamiento compartido (`siteMemberIds`) corresponde
 * a la misma antena resaltada, contemplando mástiles multioperador colocados en el mismo icono.
 */
export function isSameHighlightedAntennaSite(
  candidateAntennaId: string | null | undefined,
  candidateMemberIds: readonly string[] | null | undefined,
  highlightedAntennaId: string | null | undefined,
  siteByMemberId?: ReadonlyMap<string, { siteId: string }> | null,
): boolean {
  if (!highlightedAntennaId) {
    return false;
  }
  if (candidateAntennaId && candidateAntennaId === highlightedAntennaId) {
    return true;
  }
  if (candidateMemberIds && candidateMemberIds.includes(highlightedAntennaId)) {
    return true;
  }
  if (candidateAntennaId && siteByMemberId) {
    const candidateSite = siteByMemberId.get(candidateAntennaId);
    const highlightedSite = siteByMemberId.get(highlightedAntennaId);
    if (
      candidateSite &&
      highlightedSite &&
      candidateSite.siteId === highlightedSite.siteId
    ) {
      return true;
    }
  }
  return false;
}

export function readPermanentHighlightHistoryToken(
  state: unknown,
): string | null {
  if (typeof state !== 'object' || state === null) {
    return null;
  }
  const raw = (state as Record<string, unknown>)[
    PERMANENT_HIGHLIGHT_HISTORY_KEY
  ];
  return typeof raw === 'string' && raw.length > 0 ? raw : null;
}

export function isStationCardHistoryState(state: unknown): boolean {
  if (typeof state !== 'object' || state === null) {
    return false;
  }
  const raw = (state as Record<string, unknown>)[STATION_CARD_HISTORY_KEY];
  return raw === true || (typeof raw === 'string' && raw.length > 0);
}

export function readStationCardHistoryToken(state: unknown): string | null {
  if (typeof state !== 'object' || state === null) {
    return null;
  }
  const record = state as Record<string, unknown>;
  const token = record[STATION_CARD_HISTORY_TOKEN_KEY];
  if (typeof token === 'string' && token.length > 0) {
    return token;
  }
  const direct = record[STATION_CARD_HISTORY_KEY];
  if (typeof direct === 'string' && direct.length > 0) {
    return direct;
  }
  return null;
}

export function readAnyOverlayHistoryToken(state: unknown): string | null {
  return (
    readStationCardHistoryToken(state) ??
    readPermanentHighlightHistoryToken(state)
  );
}

export function readHistoryStateIndex(state: unknown): number | null {
  if (typeof state !== 'object' || state === null) {
    return null;
  }
  const raw = (state as Record<string, unknown>).__TSR_index;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

/**
 * Construye el objeto `history.state` preservando los metadatos internos de TanStack Router
 * (`__TSR_index`, `key`, `__TSR_key`) para que el botón Atrás del navegador/dispositivo
 * desactive el resaltado permanente sin abandonar el mapa ni desincronizar el historial.
 */
export function buildPermanentHighlightHistoryState(
  currentState: unknown,
  token: string,
  mode: 'push' | 'replace',
): Record<string, unknown> {
  const base =
    typeof currentState === 'object' && currentState !== null
      ? { ...(currentState as Record<string, unknown>) }
      : {};
  if (mode === 'push') {
    const prevIndex = readHistoryStateIndex(base) ?? 0;
    const nextKey = `pin-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    base.__TSR_index = prevIndex + 1;
    base.key = nextKey;
    base.__TSR_key = nextKey;
  }
  delete base[STATION_CARD_HISTORY_KEY];
  delete base[STATION_CARD_HISTORY_TOKEN_KEY];
  base[PERMANENT_HIGHLIGHT_HISTORY_KEY] = token;
  return base;
}

/**
 * Construye el objeto `history.state` para la ficha informativa móvil a pantalla completa
 * preservando TanStack Router (`__TSR_index`, `key`, `__TSR_key`) y excluyendo el marcador
 * de resaltado permanente para evitar colisiones al apilar o reemplazar entradas.
 */
export function buildStationCardHistoryState(
  currentState: unknown,
  token: string,
  mode: 'push' | 'replace',
): Record<string, unknown> {
  const base =
    typeof currentState === 'object' && currentState !== null
      ? { ...(currentState as Record<string, unknown>) }
      : {};
  if (mode === 'push') {
    const prevIndex = readHistoryStateIndex(base) ?? 0;
    const nextKey = `card-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    base.__TSR_index = prevIndex + 1;
    base.key = nextKey;
    base.__TSR_key = nextKey;
  }
  delete base[PERMANENT_HIGHLIGHT_HISTORY_KEY];
  base[STATION_CARD_HISTORY_KEY] = true;
  base[STATION_CARD_HISTORY_TOKEN_KEY] = token;
  return base;
}

/**
 * Evalúa tras un evento `popstate` si se ha retrocedido por debajo de la entrada de historial
 * asociada al resaltado permanente activo y, por tanto, debe desactivarse el resaltado.
 */
export function shouldClearPermanentHighlightOnPopState(
  entry: PermanentHighlightHistoryEntry | null,
  currentState: unknown,
): boolean {
  if (!entry) {
    return false;
  }
  const currentToken = readPermanentHighlightHistoryToken(currentState);
  if (currentToken === entry.token) {
    return false;
  }
  const currentIndex = readHistoryStateIndex(currentState);
  if (currentIndex !== null && currentIndex >= entry.index) {
    return false;
  }
  return true;
}

/**
 * Evalúa tras un evento `popstate` si se ha retrocedido por debajo de la entrada de historial
 * asociada a la ficha móvil a pantalla completa y, por tanto, debe cerrarse la tarjeta.
 */
export function shouldCloseStationCardOnPopState(
  entry: StationCardHistoryEntry | null,
  currentState: unknown,
): boolean {
  if (!entry) {
    return false;
  }
  const currentToken = readStationCardHistoryToken(currentState);
  if (currentToken !== null && currentToken === entry.token) {
    return false;
  }
  if (
    currentToken === null &&
    entry.token.length === 0 &&
    isStationCardHistoryState(currentState)
  ) {
    return false;
  }
  const currentIndex = readHistoryStateIndex(currentState);
  if (currentIndex !== null && currentIndex >= entry.index) {
    return false;
  }
  return true;
}

export type OverlayHistoryKind = 'station-card' | 'permanent-highlight';

interface PendingHistoryPop {
  kind: OverlayHistoryKind;
  token: string;
}

interface DeferredHistoryPush {
  kind: OverlayHistoryKind;
  token: string;
}

export interface OverlayHistoryLike {
  readonly state: unknown;
  pushState(data: unknown, unused: string, url?: string | URL | null): void;
  replaceState(data: unknown, unused: string, url?: string | URL | null): void;
  back(): void;
}

export interface OverlayHistoryCoordinatorOptions {
  getHistory: () => OverlayHistoryLike | null;
  getLocationHref: () => string;
  onCloseStationCard: () => void;
  onClearPermanentHighlight: () => void;
  isStationCardOpenInMobile?: () => boolean;
  isPermanentHighlightActive?: () => boolean;
  buildHighlightState?: typeof buildPermanentHighlightHistoryState;
  shouldClearHighlightOnPopState?: typeof shouldClearPermanentHighlightOnPopState;
  buildCardState?: typeof buildStationCardHistoryState;
  shouldCloseCardOnPopState?: typeof shouldCloseStationCardOnPopState;
  pendingPopFallbackMs?: number;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
}

export interface OverlayHistoryCoordinator {
  syncStationCardOpen(isOpenInMobile: boolean): void;
  activatePermanentHighlight(
    token: string,
    options?: { upgradeStationCard?: boolean },
  ): void;
  deactivatePermanentHighlight(): void;
  handlePopState(): void;
  destroy(): void;
}

/**
 * Coordina de forma determinista la pila del historial del navegador entre la ficha móvil
 * a pantalla completa (`__webAntenasStationCard`) y el resaltado permanente
 * (`__webAntenasPinnedHighlight`), evitando condiciones de carrera con `history.back()`,
 * duplicados al cambiar de antena y entradas huérfanas al sustituir resaltados.
 */
export function createOverlayHistoryCoordinator(
  options: OverlayHistoryCoordinatorOptions,
): OverlayHistoryCoordinator {
  const buildHighlightState =
    options.buildHighlightState ?? buildPermanentHighlightHistoryState;
  const shouldClearHighlightOnPopState =
    options.shouldClearHighlightOnPopState ??
    shouldClearPermanentHighlightOnPopState;
  const buildCardState =
    options.buildCardState ?? buildStationCardHistoryState;
  const shouldCloseCardOnPopState =
    options.shouldCloseCardOnPopState ?? shouldCloseStationCardOnPopState;
  const pendingPopFallbackMs =
    options.pendingPopFallbackMs ?? DEFAULT_PENDING_POP_FALLBACK_MS;
  const setTimer =
    options.setTimer ??
    ((callback: () => void, ms: number) => globalThis.setTimeout(callback, ms));
  const clearTimer =
    options.clearTimer ??
    ((id: ReturnType<typeof setTimeout>) => globalThis.clearTimeout(id));

  let stationCard: StationCardHistoryEntry | null = null;
  let permanentHighlight: PermanentHighlightHistoryEntry | null = null;
  let pendingPop: PendingHistoryPop | null = null;
  let pendingPopTimer: ReturnType<typeof setTimeout> | null = null;
  let deferredPushes: DeferredHistoryPush[] = [];
  let lastObservedIndex: number | null = (() => {
    const initialHistory = options.getHistory();
    return initialHistory ? readHistoryStateIndex(initialHistory.state) : null;
  })();

  const isTrackedStationCardState = (state: unknown): boolean => {
    if (!stationCard || !isStationCardHistoryState(state)) {
      return false;
    }
    const token = readStationCardHistoryToken(state);
    const tokenMatches =
      token === stationCard.token ||
      (token === null && stationCard.token === '');
    if (!tokenMatches) {
      return false;
    }
    const stateIndex = readHistoryStateIndex(state);
    return stateIndex === null || stateIndex === stationCard.index;
  };

  const isTrackedPermanentHighlightState = (state: unknown): boolean => {
    if (!permanentHighlight) {
      return false;
    }
    const token = readPermanentHighlightHistoryToken(state);
    if (token === null || token !== permanentHighlight.token) {
      return false;
    }
    const stateIndex = readHistoryStateIndex(state);
    return stateIndex === null || stateIndex === permanentHighlight.index;
  };

  const isTrackedOverlayState = (state: unknown): boolean =>
    isTrackedStationCardState(state) || isTrackedPermanentHighlightState(state);

  const isAnyOverlayState = (state: unknown): boolean =>
    isStationCardHistoryState(state) ||
    readPermanentHighlightHistoryToken(state) !== null;

  const getOverlayKindFromState = (state: unknown): OverlayHistoryKind =>
    isStationCardHistoryState(state) ? 'station-card' : 'permanent-highlight';

  const isUntrackedOverlayAtNonRoot = (state: unknown): boolean => {
    if (!isAnyOverlayState(state) || isTrackedOverlayState(state)) {
      return false;
    }
    const currentIndex = readHistoryStateIndex(state) ?? 0;
    return currentIndex > 0;
  };

  const isStillAtPendingPopSlot = (
    state: unknown,
    stale: PendingHistoryPop,
  ): boolean => {
    if (stale.token.length > 0) {
      return readAnyOverlayHistoryToken(state) === stale.token;
    }
    return isAnyOverlayState(state) && !isTrackedOverlayState(state);
  };

  const clearPendingPopTimer = () => {
    if (pendingPopTimer !== null) {
      clearTimer(pendingPopTimer);
      pendingPopTimer = null;
    }
  };

  const removeDeferredPush = (kind: OverlayHistoryKind) => {
    deferredPushes = deferredPushes.filter((item) => item.kind !== kind);
  };

  const enqueueDeferredPush = (kind: OverlayHistoryKind, token: string) => {
    removeDeferredPush(kind);
    deferredPushes.push({ kind, token });
    deferredPushes.sort((a, b) => {
      if (a.kind === b.kind) return 0;
      return a.kind === 'permanent-highlight' ? -1 : 1;
    });
  };

  const applyHistoryPushOrReplace = (
    history: OverlayHistoryLike,
    kind: OverlayHistoryKind,
    token: string,
    mode: 'push' | 'replace',
  ): boolean => {
    const href = options.getLocationHref();
    const prevState = history.state;
    try {
      if (kind === 'station-card') {
        const nextState = buildCardState(prevState, token, mode);
        if (mode === 'replace') {
          history.replaceState(nextState, '', href);
        } else {
          history.pushState(nextState, '', href);
        }
        if (mode === 'replace' && isTrackedPermanentHighlightState(prevState)) {
          permanentHighlight = null;
        }
        const nextStateIndex = readHistoryStateIndex(nextState);
        stationCard = {
          token,
          index: nextStateIndex ?? (mode === 'push' ? 1 : 0),
        };
        lastObservedIndex = nextStateIndex;
      } else {
        const nextState = buildHighlightState(prevState, token, mode);
        if (mode === 'replace') {
          history.replaceState(nextState, '', href);
        } else {
          history.pushState(nextState, '', href);
        }
        if (mode === 'replace' && isTrackedStationCardState(prevState)) {
          stationCard = null;
        }
        const nextStateIndex = readHistoryStateIndex(nextState);
        permanentHighlight = {
          token,
          index: nextStateIndex ?? (mode === 'push' ? 1 : 0),
        };
        lastObservedIndex = nextStateIndex;
      }
      return true;
    } catch {
      if (kind === 'station-card') {
        stationCard = null;
      } else {
        permanentHighlight = null;
      }
      return false;
    }
  };

  const flushDeferredPushes = (
    firstMode: 'push' | 'replace' = 'push',
  ): boolean => {
    if (pendingPop !== null || deferredPushes.length === 0) {
      return false;
    }
    const history = options.getHistory();
    const queue = deferredPushes;
    deferredPushes = [];
    if (!history) {
      return false;
    }

    let mode: 'push' | 'replace' = firstMode;
    let appliedAny = false;
    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      if (item.kind === 'permanent-highlight') {
        if (
          options.isPermanentHighlightActive &&
          !options.isPermanentHighlightActive()
        ) {
          continue;
        }
        const effectiveMode =
          mode === 'replace' ||
          isUntrackedOverlayAtNonRoot(history.state) ||
          isTrackedPermanentHighlightState(history.state)
            ? 'replace'
            : 'push';
        if (
          applyHistoryPushOrReplace(
            history,
            'permanent-highlight',
            item.token,
            effectiveMode,
          )
        ) {
          appliedAny = true;
          mode = 'push';
        }
      } else {
        if (
          options.isStationCardOpenInMobile &&
          !options.isStationCardOpenInMobile()
        ) {
          continue;
        }
        const effectiveMode =
          mode === 'replace' ||
          isUntrackedOverlayAtNonRoot(history.state) ||
          isTrackedStationCardState(history.state)
            ? 'replace'
            : 'push';
        if (
          applyHistoryPushOrReplace(
            history,
            'station-card',
            item.token,
            effectiveMode,
          )
        ) {
          appliedAny = true;
          mode = 'push';
        }
      }
    }
    return appliedAny;
  };

  const handlePendingPopTimeout = () => {
    pendingPopTimer = null;
    const stale = pendingPop;
    pendingPop = null;
    if (!stale) {
      return;
    }
    const history = options.getHistory();
    if (history !== null) {
      lastObservedIndex = readHistoryStateIndex(history.state);
    }
    const stillAtStaleSlot =
      history !== null && isStillAtPendingPopSlot(history.state, stale);
    if (deferredPushes.length > 0) {
      flushDeferredPushes(
        stillAtStaleSlot ||
          (history !== null && isUntrackedOverlayAtNonRoot(history.state))
          ? 'replace'
          : 'push',
      );
    }
  };

  const startProgrammaticBack = (
    history: OverlayHistoryLike,
    kind: OverlayHistoryKind,
    token: string,
  ) => {
    lastObservedIndex = readHistoryStateIndex(history.state);
    pendingPop = { kind, token };
    clearPendingPopTimer();
    pendingPopTimer = setTimer(handlePendingPopTimeout, pendingPopFallbackMs);
    try {
      history.back();
    } catch {
      clearPendingPopTimer();
      const failed = pendingPop;
      pendingPop = null;
      lastObservedIndex = readHistoryStateIndex(history.state);
      const stillAtStaleSlot =
        failed !== null && isStillAtPendingPopSlot(history.state, failed);
      if (deferredPushes.length > 0) {
        flushDeferredPushes(
          stillAtStaleSlot || isUntrackedOverlayAtNonRoot(history.state)
            ? 'replace'
            : 'push',
        );
      }
    }
  };

  const syncStationCardOpen = (isOpenInMobile: boolean) => {
    if (!isOpenInMobile) {
      removeDeferredPush('station-card');
      const entry = stationCard;
      if (!entry) {
        return;
      }
      const history = options.getHistory();
      const cardOnTop =
        history !== null && isTrackedStationCardState(history.state);
      stationCard = null;
      if (history && cardOnTop && pendingPop === null) {
        startProgrammaticBack(history, 'station-card', entry.token);
      }
      return;
    }

    if (pendingPop !== null) {
      const alreadyDeferred = deferredPushes.some(
        (item) => item.kind === 'station-card',
      );
      if (!alreadyDeferred) {
        enqueueDeferredPush('station-card', createStationCardHistoryToken());
      }
      return;
    }

    const history = options.getHistory();
    if (!history) {
      return;
    }

    if (isTrackedStationCardState(history.state)) {
      return;
    }

    if (stationCard !== null) {
      stationCard = null;
    }

    const nextToken = createStationCardHistoryToken();
    const shouldReplace = isUntrackedOverlayAtNonRoot(history.state);

    applyHistoryPushOrReplace(
      history,
      'station-card',
      nextToken,
      shouldReplace ? 'replace' : 'push',
    );
  };

  const activatePermanentHighlight = (
    token: string,
    activateOptions?: { upgradeStationCard?: boolean },
  ) => {
    const upgradeStationCard = activateOptions?.upgradeStationCard === true;

    if (pendingPop !== null) {
      if (upgradeStationCard) {
        removeDeferredPush('station-card');
        stationCard = null;
      }
      permanentHighlight = null;
      enqueueDeferredPush('permanent-highlight', token);
      return;
    }

    const history = options.getHistory();
    if (!history) {
      if (upgradeStationCard) {
        stationCard = null;
      }
      return;
    }

    if (upgradeStationCard && stationCard !== null) {
      const cardOnTop = isTrackedStationCardState(history.state);
      if (cardOnTop) {
        permanentHighlight = null;
        stationCard = null;
        applyHistoryPushOrReplace(
          history,
          'permanent-highlight',
          token,
          'replace',
        );
        return;
      }
      stationCard = null;
    }

    if (isTrackedPermanentHighlightState(history.state)) {
      applyHistoryPushOrReplace(history, 'permanent-highlight', token, 'replace');
      return;
    }

    if (permanentHighlight !== null) {
      permanentHighlight = null;
    }

    const shouldReplace = isUntrackedOverlayAtNonRoot(history.state);
    applyHistoryPushOrReplace(
      history,
      'permanent-highlight',
      token,
      shouldReplace ? 'replace' : 'push',
    );
  };

  const deactivatePermanentHighlight = () => {
    removeDeferredPush('permanent-highlight');
    const entry = permanentHighlight;
    if (!entry) {
      return;
    }
    const history = options.getHistory();
    const highlightOnTop =
      history !== null && isTrackedPermanentHighlightState(history.state);
    permanentHighlight = null;
    if (history && highlightOnTop && pendingPop === null) {
      startProgrammaticBack(history, 'permanent-highlight', entry.token);
    }
  };

  const handlePopState = () => {
    const history = options.getHistory();
    const currentState = history ? history.state : null;
    const currentIndex = readHistoryStateIndex(currentState);
    const movedForward =
      currentIndex !== null &&
      lastObservedIndex !== null &&
      currentIndex > lastObservedIndex;

    if (pendingPop !== null && !movedForward) {
      pendingPop = null;
      clearPendingPopTimer();
    }

    lastObservedIndex = currentIndex;

    if (
      stationCard !== null &&
      shouldCloseCardOnPopState(stationCard, currentState)
    ) {
      stationCard = null;
      options.onCloseStationCard();
    }

    if (
      permanentHighlight !== null &&
      shouldClearHighlightOnPopState(permanentHighlight, currentState)
    ) {
      permanentHighlight = null;
      options.onClearPermanentHighlight();
    }

    if (pendingPop !== null) {
      return;
    }

    if (history && isUntrackedOverlayAtNonRoot(history.state)) {
      if (deferredPushes.length > 0 && flushDeferredPushes('replace')) {
        return;
      }
      if (pendingPop === null && isUntrackedOverlayAtNonRoot(history.state)) {
        const topToken = readAnyOverlayHistoryToken(history.state) ?? '';
        const kind = getOverlayKindFromState(history.state);
        startProgrammaticBack(history, kind, topToken);
        return;
      }
    }

    if (deferredPushes.length > 0) {
      flushDeferredPushes('push');
    }
  };

  const destroy = () => {
    clearPendingPopTimer();
    pendingPop = null;
    deferredPushes = [];
  };

  return {
    syncStationCardOpen,
    activatePermanentHighlight,
    deactivatePermanentHighlight,
    handlePopState,
    destroy,
  };
}

/**
 * Construye el GeoJSON puntual (sin clustering) del marcador resaltado
 * (temporal de 10 s tras búsqueda por código o permanente por pulsación prolongada).
 */
export function buildCodeHighlightGeoJson(
  target: HighlightedAntennaTarget | null | undefined,
  resolvedCoords?: { lat: number; lon: number } | null,
): FeatureCollection<Point, CodeHighlightFeatureProperties> {
  if (!target) {
    return EMPTY_CODE_HIGHLIGHT_GEOJSON;
  }
  const lat = resolvedCoords?.lat ?? target.antenna.lat;
  const lon = resolvedCoords?.lon ?? target.antenna.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return EMPTY_CODE_HIGHLIGHT_GEOJSON;
  }
  const displayCode = target.matchedCode.trim() || target.antenna.gid.trim();
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [lon, lat],
        },
        properties: {
          antennaId: target.antenna.id,
          gid: target.antenna.gid,
          matchedCode: displayCode,
          label: displayCode ? `#${displayCode}` : '',
          op: target.antenna.op,
        },
      },
    ],
  };
}

/**
 * Calcula los parámetros de radio y opacidad de las ondas de pulso radar y del aro
 * de contraste durante el resaltado temporal (10 s con desvanecimiento en el último segundo)
 * o permanente (`durationMs = Infinity`, con `fade = 1` constante).
 */
export function computeCodeHighlightAnimationFrame(
  elapsedMs: number,
  durationMs: number = CODE_HIGHLIGHT_DURATION_MS,
  reducedMotion = false,
): CodeHighlightAnimationFrame {
  const isInfinite = !Number.isFinite(durationMs);
  const safeDuration = isInfinite
    ? Number.POSITIVE_INFINITY
    : Math.max(1, durationMs);
  const clampedElapsed = isInfinite
    ? Math.max(0, elapsedMs)
    : Math.max(0, Math.min(elapsedMs, safeDuration));
  let fade = 1;
  if (!isInfinite) {
    const remaining = Math.max(0, safeDuration - clampedElapsed);
    fade =
      remaining < CODE_HIGHLIGHT_FADEOUT_MS
        ? Math.max(0, Math.min(1, remaining / CODE_HIGHLIGHT_FADEOUT_MS))
        : 1;
  }

  if (reducedMotion) {
    return {
      fade,
      pulse1Radius: 27,
      pulse1FillOpacity: 0.14 * fade,
      pulse1StrokeOpacity: 0.72 * fade,
      pulse2Radius: 19,
      pulse2FillOpacity: 0,
      pulse2StrokeOpacity: 0,
      ringFillOpacity: 0.16 * fade,
      ringStrokeOpacity: 1 * fade,
      casingStrokeOpacity: 0.92 * fade,
      labelOpacity: fade,
    };
  }

  const p1 =
    (clampedElapsed % CODE_HIGHLIGHT_PULSE_CYCLE_MS) /
    CODE_HIGHLIGHT_PULSE_CYCLE_MS;
  const e1 = 1 - (1 - p1) * (1 - p1);
  const p2 =
    ((clampedElapsed + CODE_HIGHLIGHT_PULSE_CYCLE_MS / 2) %
      CODE_HIGHLIGHT_PULSE_CYCLE_MS) /
    CODE_HIGHLIGHT_PULSE_CYCLE_MS;
  const e2 = 1 - (1 - p2) * (1 - p2);
  const breathe = 0.5 + 0.5 * Math.sin((clampedElapsed / 420) * Math.PI);

  return {
    fade,
    pulse1Radius: 15 + e1 * 34,
    pulse1FillOpacity: (1 - p1) * 0.22 * fade,
    pulse1StrokeOpacity: (1 - p1) * 0.92 * fade,
    pulse2Radius: 15 + e2 * 34,
    pulse2FillOpacity: (1 - p2) * 0.14 * fade,
    pulse2StrokeOpacity: (1 - p2) * 0.76 * fade,
    ringFillOpacity: (0.1 + 0.1 * breathe) * fade,
    ringStrokeOpacity: 1 * fade,
    casingStrokeOpacity: 0.92 * fade,
    labelOpacity: fade,
  };
}
