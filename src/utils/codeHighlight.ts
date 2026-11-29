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

export const PERMANENT_HIGHLIGHT_HISTORY_KEY = '__webAntenasPinnedHighlight';

export const EMPTY_CODE_HIGHLIGHT_GEOJSON: FeatureCollection<
  Point,
  CodeHighlightFeatureProperties
> = {
  type: 'FeatureCollection',
  features: [],
};

const CODE_HIGHLIGHT_PULSE_CYCLE_MS = 1400;
const CODE_HIGHLIGHT_FADEOUT_MS = 1000;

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
  base[PERMANENT_HIGHLIGHT_HISTORY_KEY] = token;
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
