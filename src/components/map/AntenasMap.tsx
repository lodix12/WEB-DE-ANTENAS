import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type {
  Feature,
  FeatureCollection,
  LineString,
  Point,
} from 'geojson';
import {
  DEFAULT_GOOGLE_DARK_ENABLED,
  DEFAULT_GOOGLE_TRANSIT_ENABLED,
  OPERATOR_META,
  computeHighQualityMapPixelRatio,
  getGoogleMapsSourceId,
  getGoogleMapsTileUrls,
  getMapStyleOption,
  isEffectiveDarkMapStyle,
  isGoogleMapsStyleId,
  resolveMapStyleInput,
  type AntennaRecord,
  type OperatorKey,
} from '../../types/antena';
import { isRedesMuyRuralesOperatorKey } from '../../hooks/useRedesMuyRurales5gData';
import { isUnicoOperatorKey } from '../../hooks/useUnico5gData';
import {
  isUnicoBackhaulMatchableOperatorKey,
  isUnicoBackhaulOperatorKey,
} from '../../hooks/useUnicoBackhaulData';
import {
  ANTENNA_LONG_PRESS_DURATION_MS,
  ANTENNA_LONG_PRESS_MOVE_TOLERANCE_PX,
  DEFAULT_CLUSTERING_LEVEL,
  DEFAULT_MICROS_MODE,
  MAX_MEASURE_POINTS,
  getClusteringLevelConfig,
  resolveBackhaulProjectsLayerStyle,
  resolveProjectCoordLayerStyle,
  type AntenasMapProps,
  type ClusteringLevel,
  type MeasurePoint,
  type ProjectCoordLayerStyle,
} from '../../types/map';
import {
  RMR_OPERATOR_ORDER,
  type RedesMuyRuralesAntennaRecord,
  type RedesMuyRuralesOperatorKey,
} from '../../types/redesMuyRurales5g';
import {
  UNICO_OPERATOR_ORDER,
  type UnicoAntennaRecord,
  type UnicoFase,
  type UnicoOperatorKey,
} from '../../types/unico5g';
import {
  UNICO_BACKHAUL_MATCHABLE_OPERATORS,
  UNICO_BACKHAUL_OPERATOR_ORDER,
  type UnicoBackhaulOperatorKey,
  type UnicoBackhaulSite,
} from '../../types/unicoBackhaul';
import {
  BAND_CARD_PIXEL_RATIO,
  NEW_ANTENNA_BORDER_COLOR_DARK,
  NEW_ANTENNA_BORDER_COLOR_LIGHT,
  buildSiteBandCardKey,
  getOrCreateBandCardSprite,
  isBandCardKey,
  type BandCardBorderVariant,
} from '../../utils/bandCard';
import {
  EMPTY_CODE_HIGHLIGHT_GEOJSON,
  buildCodeHighlightGeoJson,
  computeCodeHighlightAnimationFrame,
  isPermanentHighlightedAntenna,
  isSameHighlightedAntennaSite,
  type CodeHighlightFeatureProperties,
} from '../../utils/codeHighlight';
import {
  MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
  SPAIN_REGION_PRESETS,
  formatDistance,
  groupColocatedAntennasForMap,
  haversineDistanceKm,
  type MapSiteEntry,
} from '../../utils/geo';
import { createLongPressTracker } from '../../utils/longPress';
import {
  RMR_COORD_ICON_PREFIX,
  RMR_COORD_PENDING_ICON_PREFIX,
  RMR_PROJECT_ICON_ANCHOR,
  RMR_PROJECT_ICON_OFFSET,
  RMR_PROJECT_ICON_STOPS,
  RMR_PROJECT_PENDING_ICON_STOPS,
  RMR_PROJECT_SPRITE_PIXEL_RATIO,
  buildRmrProjectsGeoJson,
  buildRmrProjectsPopupHtml,
  getOrCreateRmrProjectSprite,
  type RmrProjectFeatureProperties,
} from '../../utils/redesMuyRuralesMap';
import {
  UNICO_BACKHAUL_ICON_ANCHOR,
  UNICO_BACKHAUL_ICON_OFFSET,
  UNICO_BACKHAUL_ICON_PREFIX,
  UNICO_BACKHAUL_ICON_STOPS,
  UNICO_BACKHAUL_LAYER_ID,
  UNICO_BACKHAUL_PENDING_ICON_PREFIX,
  UNICO_BACKHAUL_PENDING_ICON_STOPS,
  UNICO_BACKHAUL_SOURCE_ID,
  UNICO_BACKHAUL_SPRITE_PIXEL_RATIO,
  buildUnicoBackhaulProjectsGeoJson,
  formatUnicoBackhaulPinPopupHtml,
  getOrCreateUnicoBackhaulPinSprite,
  getUnicoBackhaulPendingPinIconKey,
  getUnicoBackhaulPinIconKey,
  groupUnicoBackhaulSitesAtCoords,
  parseUnicoBackhaulPendingPinIconKey,
  parseUnicoBackhaulPinIconKey,
  type UnicoBackhaulFeatureProperties,
} from '../../utils/unicoBackhaulMap';
import {
  UNICO_COORD_ICON_PREFIX,
  UNICO_COORD_PENDING_ICON_PREFIX,
  UNICO_PROJECT_ICON_ANCHOR,
  UNICO_PROJECT_ICON_OFFSET,
  UNICO_PROJECT_ICON_STOPS,
  UNICO_PROJECT_PENDING_ICON_STOPS,
  UNICO_PROJECT_SPRITE_PIXEL_RATIO,
  buildUnicoProjectsGeoJson,
  buildUnicoProjectsPopupHtml,
  getOrCreateUnicoProjectSprite,
  type UnicoProjectFeatureProperties,
} from '../../utils/unicoProjectsMap';
import { MapOverlays } from './MapOverlays';
import '../../styles/map.css';

// Configuración explícita del Web Worker ESM de MapLibre GL JS v6.18.0:
// - En `vite dev`, `maplibreWorkerUrl` arranca con `/` (ej. `/node_modules/...`).
// - En `vite build` con `base: './'`, Vite resuelve `maplibreWorkerUrl` vía `import.meta.url`
//   a una URL absoluta válida bajo cualquier subruta (ej. `https://.../WEB-DE-ANTENAS/assets/...`).
// `new URL(maplibreWorkerUrl, window.location.href).href` resuelve ambos casos de forma determinista.
if (typeof window !== 'undefined') {
  maplibregl.setWorkerUrl(
    new URL(maplibreWorkerUrl, window.location.href).href,
  );
}

const ANTENAS_SOURCE_ID = 'antenas-source';
const UNICO_PROJECTS_SOURCE_ID = 'unico-projects-source';
const RMR_PROJECTS_SOURCE_ID = 'rmr-projects-source';
const CODE_HIGHLIGHT_SOURCE_ID = 'code-highlight-source';
const MEASURE_SOURCE_ID = 'measure-source';

const LAYER_MEASURE_CASING = 'measure-line-casing';
const LAYER_MEASURE_LINE = 'measure-line';
const LAYER_MEASURE_POINTS_HALO = 'measure-points-halo';
const LAYER_MEASURE_POINTS = 'measure-points';
const LAYER_MEASURE_POINT_LABELS = 'measure-point-labels';
const LAYER_MEASURE_DISTANCE_LABEL = 'measure-distance-label';
const LAYER_MEASURE_TOTAL_LABEL = 'measure-total-label';

const LAYER_CLUSTERS = 'antenas-clusters';
const LAYER_CLUSTER_COUNT = 'antenas-cluster-count';
const LAYER_BACKHAUL_DECLARED_HALO = 'antenas-backhaul-declared-halo';
const LAYER_BACKHAUL_DECLARED_RING = 'antenas-backhaul-declared-ring';
const LAYER_BACKHAUL_DECLARED_COINCIDENT_RING =
  'antenas-backhaul-declared-coincident-ring';
const LAYER_UNICO_DECLARED_HALO = 'antenas-unico-declared-halo';
const LAYER_UNICO_DECLARED_RING = 'antenas-unico-declared-ring';
const LAYER_RMR_DECLARED_HALO = 'antenas-rmr-declared-halo';
const LAYER_RMR_DECLARED_RING = 'antenas-rmr-declared-ring';
const LAYER_UNCLUSTERED = 'antenas-unclustered';
const LAYER_UNCLUSTERED_MULTI = 'antenas-unclustered-multi';
const LAYER_UNCLUSTERED_CARTEL_5G = 'antenas-unclustered-cartel-5g';
const LAYER_UNCLUSTERED_MICRO = 'antenas-unclustered-micro';
const LAYER_UNCLUSTERED_MICRO_MULTI = 'antenas-unclustered-micro-multi';
const LAYER_UNICO_PROJECTS = 'unico-projects-points';
const LAYER_RMR_PROJECTS = 'rmr-projects-points';
const LAYER_SELECTED_HALO = 'antenas-selected-halo';
const LAYER_SELECTED_RING = 'antenas-selected-ring';
const LAYER_UNCLUSTERED_BANDS = 'antenas-unclustered-bands';
const LAYER_UNCLUSTERED_CARTEL_5G_BANDS = 'antenas-unclustered-cartel-5g-bands';
const LAYER_UNCLUSTERED_MICRO_BANDS = 'antenas-unclustered-micro-bands';
const LAYER_CODE_HIGHLIGHT_PULSE = 'antenas-code-highlight-pulse';
const LAYER_CODE_HIGHLIGHT_PULSE_SECONDARY =
  'antenas-code-highlight-pulse-secondary';
const LAYER_CODE_HIGHLIGHT_LABEL = 'antenas-code-highlight-label';

function buildBackhaulStandaloneFilter(
  highlightUnico: boolean,
  highlightRmr: boolean,
): maplibregl.FilterSpecification {
  const clauses: unknown[] = [
    'all',
    ['!', ['has', 'point_count']],
    ['==', ['get', 'backhaulDeclared'], 1],
  ];
  if (highlightUnico) {
    clauses.push(['!=', ['get', 'isUnicoDeclared'], true]);
  }
  if (highlightRmr) {
    clauses.push(['!=', ['get', 'isRmrDeclared'], true]);
  }
  return clauses as maplibregl.FilterSpecification;
}

function buildBackhaulCoincidentFilter(
  highlightUnico: boolean,
  highlightRmr: boolean,
): maplibregl.FilterSpecification {
  const otherClauses: unknown[] = [];
  if (highlightUnico) {
    otherClauses.push(['==', ['get', 'isUnicoDeclared'], true]);
  }
  if (highlightRmr) {
    otherClauses.push(['==', ['get', 'isRmrDeclared'], true]);
  }
  if (otherClauses.length === 0) {
    return ['==', ['get', 'backhaulDeclared'], -1];
  }
  const coincidentClause =
    otherClauses.length === 1 ? otherClauses[0] : ['any', ...otherClauses];
  return [
    'all',
    ['!', ['has', 'point_count']],
    ['==', ['get', 'backhaulDeclared'], 1],
    coincidentClause,
  ] as maplibregl.FilterSpecification;
}

function buildDeclaredHaloFilter(
  baseFilter: maplibregl.FilterSpecification,
  highlightBackhaul: boolean,
): maplibregl.FilterSpecification {
  if (!highlightBackhaul) {
    return baseFilter;
  }
  return [
    'all',
    baseFilter,
    ['!=', ['get', 'backhaulDeclared'], 1],
  ] as maplibregl.FilterSpecification;
}

const UNICO_DECLARED_FILTER: maplibregl.FilterSpecification = [
  'all',
  ['!', ['has', 'point_count']],
  ['==', ['get', 'isUnicoDeclared'], true],
];

const RMR_DECLARED_FILTER: maplibregl.FilterSpecification = [
  'all',
  ['!', ['has', 'point_count']],
  ['==', ['get', 'isRmrDeclared'], true],
];

const UNICO_PIN_POPUP_OFFSET: maplibregl.Offset = {
  center: [0, -14],
  top: [0, 8],
  'top-left': [0, 8],
  'top-right': [0, 8],
  bottom: [0, -28],
  'bottom-left': [0, -28],
  'bottom-right': [0, -28],
  left: [14, -14],
  right: [-14, -14],
};

const NONE_SELECTED_SENTINEL = '__none_selected__';
const MULTI_SPRITE_CACHE = new Map<string, ImageData>();
const MICRO_MULTI_SPRITE_CACHE = new Map<string, ImageData>();

interface AntennaFeatureProperties {
  id: string;
  op: OperatorKey;
  isMultiOp: boolean;
  isCartel5g: boolean;
  isMicro: boolean;
  isUnicoDeclared: boolean;
  isRmrDeclared: boolean;
  backhaulDeclared: 0 | 1;
  isNewAntenna: boolean;
  iconKey: string;
  bandCardKey: string;
  stationCount: number;
  memberIdsPipe: string;
}

export interface MeasureFeatureProperties {
  kind: 'measure-line' | 'measure-point' | 'measure-midpoint' | 'measure-total';
  pointTag?: string;
  distanceLabel?: string;
  segmentIndex?: number;
}

function applyPitchLock(map: maplibregl.Map, locked: boolean): void {
  if (locked) {
    if (map.getPitch() !== 0) {
      map.jumpTo({ pitch: 0 });
    }
    map.setMaxPitch(0);
    map.touchPitch?.disable();
  } else {
    map.setMaxPitch(85);
    map.touchPitch?.enable();
  }
}

function formatMeasureDistanceLabel(km: number): string {
  const meters = km * 1000;
  if (meters < 100) {
    return `${meters.toLocaleString('es-ES', {
      minimumFractionDigits: meters < 10 ? 2 : 1,
      maximumFractionDigits: meters < 10 ? 2 : 1,
    })} m`;
  }
  if (km < 1) {
    return `${Math.round(meters).toLocaleString('es-ES')} m`;
  }
  return formatDistance(km);
}

function isValidOperatorKey(value: unknown): value is OperatorKey {
  return (
    value === 'movistar' ||
    value === 'orange' ||
    value === 'vodafone' ||
    value === 'digi' ||
    value === 'otros'
  );
}

const MULTI_ICON_KEY_PREFIX = 'multi:';
const MULTI_CEMETERY_ICON_KEY_PREFIX = 'multi-cemetery:';
const MULTI_NEW_LIGHT_ICON_KEY_PREFIX = 'multi-new-light:';
const MULTI_NEW_DARK_ICON_KEY_PREFIX = 'multi-new-dark:';

function resolveMultiOperatorIconSpec(iconKey: string): {
  prefix: string;
  borderColor: string;
  newBorderColor: string | null;
  cachePrefix: string;
} | null {
  if (iconKey.startsWith(MULTI_CEMETERY_ICON_KEY_PREFIX)) {
    return {
      prefix: MULTI_CEMETERY_ICON_KEY_PREFIX,
      borderColor: CEMETERY_ANTENNA_BORDER_COLOR,
      newBorderColor: null,
      cachePrefix: 'cemetery-border',
    };
  }
  if (iconKey.startsWith(MULTI_NEW_LIGHT_ICON_KEY_PREFIX)) {
    return {
      prefix: MULTI_NEW_LIGHT_ICON_KEY_PREFIX,
      borderColor: ANTENNA_BORDER_COLOR,
      newBorderColor: NEW_ANTENNA_BORDER_COLOR_LIGHT,
      cachePrefix: 'new-light-border',
    };
  }
  if (iconKey.startsWith(MULTI_NEW_DARK_ICON_KEY_PREFIX)) {
    return {
      prefix: MULTI_NEW_DARK_ICON_KEY_PREFIX,
      borderColor: ANTENNA_BORDER_COLOR,
      newBorderColor: NEW_ANTENNA_BORDER_COLOR_DARK,
      cachePrefix: 'new-dark-border',
    };
  }
  if (iconKey.startsWith(MULTI_ICON_KEY_PREFIX)) {
    return {
      prefix: MULTI_ICON_KEY_PREFIX,
      borderColor: ANTENNA_BORDER_COLOR,
      newBorderColor: null,
      cachePrefix: 'yellow-border',
    };
  }
  return null;
}

function parseMultiOperatorIconKey(iconKey: string): {
  operators: OperatorKey[];
  newOperatorMask: number;
} {
  const spec = resolveMultiOperatorIconSpec(iconKey);
  if (!spec) {
    return { operators: [], newOperatorMask: 0 };
  }
  const payload = iconKey.slice(spec.prefix.length);
  const tildeIdx = payload.indexOf('~');
  const rawOperators = tildeIdx >= 0 ? payload.slice(0, tildeIdx) : payload;
  const parts = rawOperators.split('|');
  const operators: OperatorKey[] = [];
  for (let i = 0; i < parts.length; i++) {
    const item = parts[i];
    if (isValidOperatorKey(item) && !operators.includes(item)) {
      operators.push(item);
    }
  }
  const allMask = operators.length > 0 ? (1 << operators.length) - 1 : 0;
  let newOperatorMask = 0;
  if (spec.newBorderColor !== null) {
    if (tildeIdx >= 0) {
      const parsed = Number.parseInt(payload.slice(tildeIdx + 1).trim(), 16);
      if (Number.isFinite(parsed) && parsed > 0) {
        newOperatorMask = parsed & allMask;
      }
    } else {
      newOperatorMask = allMask;
    }
  }
  return { operators, newOperatorMask };
}

function isSiteTotallyNew(
  site: Pick<MapSiteEntry, 'memberIds'>,
  newAntennaIds: ReadonlySet<string> | undefined,
): boolean {
  if (
    !newAntennaIds ||
    newAntennaIds.size === 0 ||
    site.memberIds.length === 0
  ) {
    return false;
  }
  for (let i = 0; i < site.memberIds.length; i++) {
    if (!newAntennaIds.has(site.memberIds[i])) {
      return false;
    }
  }
  return true;
}

function computeSiteNewOperatorMask(
  site: Pick<MapSiteEntry, 'operators' | 'members' | 'memberIds'>,
  newAntennaIds: ReadonlySet<string> | undefined,
): number {
  if (
    !newAntennaIds ||
    newAntennaIds.size === 0 ||
    site.operators.length === 0 ||
    site.members.length === 0
  ) {
    return 0;
  }
  if (site.operators.length === 1) {
    return isSiteTotallyNew(site, newAntennaIds) ? 1 : 0;
  }
  let mask = 0;
  for (let opIdx = 0; opIdx < site.operators.length; opIdx++) {
    const op = site.operators[opIdx];
    let hasMemberForOp = false;
    let allNewForOp = true;
    for (let m = 0; m < site.members.length; m++) {
      const member = site.members[m];
      if (member.op !== op) {
        continue;
      }
      hasMemberForOp = true;
      if (!newAntennaIds.has(member.id)) {
        allNewForOp = false;
        break;
      }
    }
    if (hasMemberForOp && allNewForOp) {
      mask |= 1 << opIdx;
    }
  }
  return mask;
}

function buildUnclusteredStrokeColorExpr(
  cemeteryMode: boolean,
  isDark: boolean,
): string | maplibregl.ExpressionSpecification {
  if (cemeteryMode) {
    return CEMETERY_ANTENNA_BORDER_COLOR;
  }
  return [
    'case',
    ['==', ['get', 'isNewAntenna'], true],
    isDark ? NEW_ANTENNA_BORDER_COLOR_DARK : NEW_ANTENNA_BORDER_COLOR_LIGHT,
    ANTENNA_BORDER_COLOR,
  ] as maplibregl.ExpressionSpecification;
}

const ANTENNA_BORDER_COLOR = '#FACC15';
const CEMETERY_ANTENNA_BORDER_COLOR = '#0F172A';
const MULTI_SPRITE_RADIUS_PX = 27;
const MULTI_SPRITE_PIXEL_RATIO = 2;
const MULTI_SPRITE_BORDER_WIDTH_PX = 2.4;
/** Radio base en píxeles CSS del relleno del icono multicolor cuando `icon-size` = 1 (`27 / 2 = 13.5` px) */
const MULTI_SPRITE_BASE_CSS_RADIUS =
  MULTI_SPRITE_RADIUS_PX / MULTI_SPRITE_PIXEL_RATIO;
/** Grosor base en píxeles CSS del borde amarillo exterior cuando `icon-size` = 1 (`2.4 / 2 = 1.2` px) */
const MULTI_SPRITE_BORDER_BASE_CSS_WIDTH =
  MULTI_SPRITE_BORDER_WIDTH_PX / MULTI_SPRITE_PIXEL_RATIO;

const CLUSTERED_MULTI_ICON_STOPS: readonly [number, number][] = [
  [5, 0.3264],
  [8, 0.4224],
  [11, 0.5184],
  [14, 0.6528],
  [17, 0.8448],
];

const UNCLUSTERED_MULTI_ICON_STOPS: readonly [number, number][] = [
  [3, 0.1248],
  [5, 0.1824],
  [7, 0.2784],
  [9, 0.384],
  [11, 0.5088],
  [14, 0.6528],
  [17, 0.8448],
];

/** Paradas conservadas al tamaño previo para small cells ("Micros" y "Carteles 5G") */
const CLUSTERED_SMALL_CELL_ICON_STOPS: readonly [number, number][] = [
  [5, 0.408],
  [8, 0.528],
  [11, 0.648],
  [14, 0.816],
  [17, 1.056],
];

const UNCLUSTERED_SMALL_CELL_ICON_STOPS: readonly [number, number][] = [
  [3, 0.156],
  [5, 0.228],
  [7, 0.348],
  [9, 0.48],
  [11, 0.636],
  [14, 0.816],
  [17, 1.056],
];

/**
 * Genera en Canvas 2D (`64x64` px, `pixelRatio: 2`) un icono circular multicolor repartiendo en
 * sectores iguales los colores de los operadores integrados, con bordeado fino exterior
 * (`#FACC15` por defecto o `#0F172A` en modo Cementerio) y finas líneas radiales separando cada operadora.
 */
function createMultiOperatorSprite(
  operators: OperatorKey[],
  borderColor = '#FACC15',
): ImageData {
  const size = 64;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 27;
  const borderWidth = 2.4;
  const separatorWidth = 2.2;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new ImageData(size, size);
  }

  const ops: OperatorKey[] = operators.length > 0 ? operators : ['otros'];
  const firstColor = OPERATOR_META[ops[0]]?.color ?? OPERATOR_META.otros.color;

  // Círculo base completo con el primer operador para un antialiasing exterior uniforme y sin huecos
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = firstColor;
  ctx.fill();

  if (ops.length >= 2) {
    const sliceAngle = (Math.PI * 2) / ops.length;
    const startBase = -Math.PI / 2;

    for (let i = 0; i < ops.length; i++) {
      const startAngle = startBase + i * sliceAngle;
      const endAngle =
        startAngle + sliceAngle + (i < ops.length - 1 ? 0.014 : 0);
      const meta = OPERATOR_META[ops[i]] ?? OPERATOR_META.otros;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, startAngle, endAngle);
      ctx.closePath();
      ctx.fillStyle = meta.color;
      ctx.fill();
    }

    // Separadores radiales finos entre las distintas operadoras del círculo
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = separatorWidth;
    ctx.lineCap = 'round';
    for (let i = 0; i < ops.length; i++) {
      const angle = startBase + i * sliceAngle;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
      ctx.stroke();
    }
  }

  // Bordeado fino exterior (encaja exactamente con el `circle-stroke-width` de antenas de 1 operadora)
  ctx.beginPath();
  ctx.arc(cx, cy, radius + borderWidth / 2, 0, Math.PI * 2);
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = borderWidth;
  ctx.stroke();

  return ctx.getImageData(0, 0, size, size);
}

/**
 * Variante de icono circular multioperador para emplazamientos mixtos donde al menos una
 * operadora declaró antena nueva (`newOperatorMask`) y otra ya existía: conserva el borde y
 * separadores amarillos base (`baseBorderColor`) y rodea/separa en verde fosforito
 * (`newBorderColor`) únicamente el "trozo de queso" de cada operadora nueva.
 */
function createPartialNewMultiOperatorSprite(
  operators: OperatorKey[],
  baseBorderColor: string,
  newBorderColor: string,
  newOperatorMask: number,
): ImageData {
  const size = 64;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 27;
  const borderWidth = 2.4;
  const outerRadius = radius + borderWidth / 2;
  const separatorWidth = 2.2;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new ImageData(size, size);
  }

  const ops: OperatorKey[] = operators.length > 0 ? operators : ['otros'];
  const firstColor = OPERATOR_META[ops[0]]?.color ?? OPERATOR_META.otros.color;
  const sliceAngle = (Math.PI * 2) / ops.length;
  const startBase = -Math.PI / 2;
  const isRayNew = (rayIdx: number): boolean => {
    const prevIdx = (rayIdx - 1 + ops.length) % ops.length;
    return (
      (newOperatorMask & (1 << rayIdx)) !== 0 ||
      (newOperatorMask & (1 << prevIdx)) !== 0
    );
  };

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = firstColor;
  ctx.fill();

  for (let i = 0; i < ops.length; i++) {
    const startAngle = startBase + i * sliceAngle;
    const endAngle = startAngle + sliceAngle + (i < ops.length - 1 ? 0.014 : 0);
    const meta = OPERATOR_META[ops[i]] ?? OPERATOR_META.otros;

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, startAngle, endAngle);
    ctx.closePath();
    ctx.fillStyle = meta.color;
    ctx.fill();
  }

  // Aro exterior base amarillo continuo para antialiasing uniforme
  ctx.beginPath();
  ctx.arc(cx, cy, outerRadius, 0, Math.PI * 2);
  ctx.strokeStyle = baseBorderColor;
  ctx.lineWidth = borderWidth;
  ctx.stroke();

  // 1. Separadores amarillos solo en radios que NO limitan con ningún sector nuevo
  ctx.strokeStyle = baseBorderColor;
  ctx.lineWidth = separatorWidth;
  ctx.lineCap = 'round';
  for (let i = 0; i < ops.length; i++) {
    if (isRayNew(i)) {
      continue;
    }
    const angle = startBase + i * sliceAngle;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
    ctx.stroke();
  }

  // 2. Arcos exteriores en verde fosforito para los sectores con antena nueva
  ctx.strokeStyle = newBorderColor;
  ctx.lineWidth = borderWidth;
  ctx.lineCap = 'butt';
  for (let i = 0; i < ops.length; i++) {
    if ((newOperatorMask & (1 << i)) === 0) {
      continue;
    }
    const startAngle = startBase + i * sliceAngle;
    ctx.beginPath();
    ctx.arc(cx, cy, outerRadius, startAngle, startAngle + sliceAngle);
    ctx.stroke();
  }

  // 3. Separadores radiales en verde fosforito hasta el centro del aro exterior para cerrar el "trozo de queso"
  ctx.strokeStyle = newBorderColor;
  ctx.lineWidth = separatorWidth;
  ctx.lineCap = 'round';
  for (let i = 0; i < ops.length; i++) {
    if (!isRayNew(i)) {
      continue;
    }
    const angle = startBase + i * sliceAngle;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(
      cx + Math.cos(angle) * outerRadius,
      cy + Math.sin(angle) * outerRadius,
    );
    ctx.stroke();
  }

  return ctx.getImageData(0, 0, size, size);
}

function registerMultiOperatorSprite(
  map: maplibregl.Map,
  iconKey: string,
): void {
  const spec = resolveMultiOperatorIconSpec(iconKey);
  if (!spec || map.hasImage(iconKey)) {
    return;
  }
  const { operators, newOperatorMask } = parseMultiOperatorIconKey(iconKey);
  if (operators.length === 0) {
    return;
  }
  const cacheKey = `${spec.cachePrefix}:${iconKey}`;
  let imageData = MULTI_SPRITE_CACHE.get(cacheKey);
  if (!imageData) {
    const allOpsMask = (1 << operators.length) - 1;
    const isAllNew =
      spec.newBorderColor !== null &&
      (newOperatorMask & allOpsMask) === allOpsMask;
    const isPartialNew =
      spec.newBorderColor !== null &&
      !isAllNew &&
      (newOperatorMask & allOpsMask) !== 0 &&
      operators.length >= 2;
    if (isPartialNew && spec.newBorderColor !== null) {
      imageData = createPartialNewMultiOperatorSprite(
        operators,
        spec.borderColor,
        spec.newBorderColor,
        newOperatorMask & allOpsMask,
      );
    } else {
      imageData = createMultiOperatorSprite(
        operators,
        isAllNew && spec.newBorderColor !== null
          ? spec.newBorderColor
          : spec.borderColor,
      );
    }
    MULTI_SPRITE_CACHE.set(cacheKey, imageData);
  }
  if (!map.hasImage(iconKey)) {
    map.addImage(iconKey, imageData, { pixelRatio: MULTI_SPRITE_PIXEL_RATIO });
  }
}

const CARTEL_5G_ICON_KEY = 'cartel5g:movistar';
const CARTEL_5G_BORDER_COLOR = '#5C2D0C';
const CARTEL_5G_SIZE_SCALE = 0.5;
const CARTEL_5G_SPRITE_CANVAS_PX = 36;
/**
 * Lado total exterior en píxeles 2× del cuadrado Cartel 5G: exactamente la mitad (`0.5×`)
 * del diámetro total de un marcador circular normal (`2 * (27 + 2.4) = 58.8 px` -> `29.4 px`).
 */
const CARTEL_5G_OUTER_SIDE_PX =
  2 *
  (MULTI_SPRITE_RADIUS_PX + MULTI_SPRITE_BORDER_WIDTH_PX) *
  CARTEL_5G_SIZE_SCALE;
const CARTEL_5G_BORDER_WIDTH_PX = 4.8;

let cachedCartel5gSprite: ImageData | null = null;

/**
 * Genera en Canvas 2D (`36×36` px, `pixelRatio: 2`) el marcador cuadrado de los "Carteles 5G"
 * de Telefónica: relleno azul Movistar (`#0066CC`), tamaño `0.5×` respecto a una antena
 * circular normal y bordeado marrón oscuro (`#5C2D0C`) reforzado en vez de amarillo.
 */
function createCartel5gSquareSprite(): ImageData {
  const size = CARTEL_5G_SPRITE_CANVAS_PX;
  const strokeSide = CARTEL_5G_OUTER_SIDE_PX - CARTEL_5G_BORDER_WIDTH_PX;
  const origin = (size - strokeSide) / 2;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new ImageData(size, size);
  }

  ctx.fillStyle = OPERATOR_META.movistar.color;
  ctx.fillRect(origin, origin, strokeSide, strokeSide);

  ctx.strokeStyle = CARTEL_5G_BORDER_COLOR;
  ctx.lineWidth = CARTEL_5G_BORDER_WIDTH_PX;
  ctx.lineJoin = 'miter';
  ctx.strokeRect(origin, origin, strokeSide, strokeSide);

  return ctx.getImageData(0, 0, size, size);
}

function registerCartel5gSprite(map: maplibregl.Map): void {
  if (map.hasImage(CARTEL_5G_ICON_KEY)) {
    return;
  }
  if (!cachedCartel5gSprite) {
    cachedCartel5gSprite = createCartel5gSquareSprite();
  }
  if (!map.hasImage(CARTEL_5G_ICON_KEY)) {
    map.addImage(CARTEL_5G_ICON_KEY, cachedCartel5gSprite, {
      pixelRatio: MULTI_SPRITE_PIXEL_RATIO,
    });
  }
}

const MICRO_MULTI_ICON_KEY_PREFIX = 'micro-multi:';
const MICRO_BORDER_COLOR = '#0F172A';
const MICRO_MULTI_SPRITE_SEPARATOR_COLOR = ANTENNA_BORDER_COLOR;
/** Radio base en píxeles CSS del relleno circular Micro cuando `icon-size` = 1 (`5.39625 + 1.21875 = 6.615` px = `0.9×` de `7.35` px) */
const MICRO_FILL_BASE_CSS_RADIUS = 5.39625;
/** Grosor base en píxeles CSS del borde negro oscuro Micro cuando `icon-size` = 1 (`0.5×` de `2.4375` px) */
const MICRO_BORDER_BASE_CSS_WIDTH = 1.21875;
const MICRO_MULTI_SPRITE_PIXEL_RATIO = 4;
const MICRO_MULTI_SPRITE_CANVAS_PX = 64;
const MICRO_MULTI_SPRITE_FILL_RADIUS_PX =
  MICRO_FILL_BASE_CSS_RADIUS * MICRO_MULTI_SPRITE_PIXEL_RATIO;
const MICRO_MULTI_SPRITE_BORDER_WIDTH_PX =
  MICRO_BORDER_BASE_CSS_WIDTH * MICRO_MULTI_SPRITE_PIXEL_RATIO;
const MICRO_MULTI_SPRITE_SEPARATOR_WIDTH_PX = 4;

function parseMicroMultiOperatorsFromIconKey(iconKey: string): OperatorKey[] {
  if (!iconKey.startsWith(MICRO_MULTI_ICON_KEY_PREFIX)) {
    return [];
  }
  const parts = iconKey.slice(MICRO_MULTI_ICON_KEY_PREFIX.length).split('|');
  const operators: OperatorKey[] = [];
  for (let i = 0; i < parts.length; i++) {
    const item = parts[i];
    if (isValidOperatorKey(item) && !operators.includes(item)) {
      operators.push(item);
    }
  }
  return operators;
}

/**
 * Genera en Canvas 2D (`64×64` px, `pixelRatio: 4` -> `16×16` px CSS) un icono circular
 * multicolor para antenas Micro (`0.9×` del diámetro Micro previo, radio exterior `6.615` px CSS =
 * `5.39625` px de relleno + `1.21875` px de borde negro oscuro `#0F172A`, `50%` más fino),
 * repartiendo en sectores iguales los colores de las operadoras integradas con separadores
 * radiales amarillos `#FACC15` (`1` px CSS, igual que las antenas macro).
 */
function createMicroMultiOperatorSprite(operators: OperatorKey[]): ImageData {
  const size = MICRO_MULTI_SPRITE_CANVAS_PX;
  const cx = size / 2;
  const cy = size / 2;
  const radius = MICRO_MULTI_SPRITE_FILL_RADIUS_PX;
  const borderColor = MICRO_BORDER_COLOR;
  const borderWidth = MICRO_MULTI_SPRITE_BORDER_WIDTH_PX;
  const separatorColor = MICRO_MULTI_SPRITE_SEPARATOR_COLOR;
  const separatorWidth = MICRO_MULTI_SPRITE_SEPARATOR_WIDTH_PX;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new ImageData(size, size);
  }

  const ops: OperatorKey[] = operators.length > 0 ? operators : ['otros'];
  const firstColor = OPERATOR_META[ops[0]]?.color ?? OPERATOR_META.otros.color;

  // Círculo base completo con el primer operador para un antialiasing exterior uniforme
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = firstColor;
  ctx.fill();

  if (ops.length >= 2) {
    const sliceAngle = (Math.PI * 2) / ops.length;
    const startBase = -Math.PI / 2;

    for (let i = 0; i < ops.length; i++) {
      const startAngle = startBase + i * sliceAngle;
      const endAngle =
        startAngle + sliceAngle + (i < ops.length - 1 ? 0.014 : 0);
      const meta = OPERATOR_META[ops[i]] ?? OPERATOR_META.otros;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, startAngle, endAngle);
      ctx.closePath();
      ctx.fillStyle = meta.color;
      ctx.fill();
    }

    // Separadores radiales amarillos (#FACC15, igual que las antenas macro) entre las operadoras de la Micro
    ctx.strokeStyle = separatorColor;
    ctx.lineWidth = separatorWidth;
    ctx.lineCap = 'round';
    for (let i = 0; i < ops.length; i++) {
      const angle = startBase + i * sliceAngle;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
      ctx.stroke();
    }
  }

  // Bordeado fino exterior en negro oscuro (encaja con el `circle-stroke-width` de Micro individual)
  ctx.beginPath();
  ctx.arc(cx, cy, radius + borderWidth / 2, 0, Math.PI * 2);
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = borderWidth;
  ctx.stroke();

  return ctx.getImageData(0, 0, size, size);
}

function registerMicroMultiOperatorSprite(
  map: maplibregl.Map,
  iconKey: string,
): void {
  if (
    !iconKey.startsWith(MICRO_MULTI_ICON_KEY_PREFIX) ||
    map.hasImage(iconKey)
  ) {
    return;
  }
  const operators = parseMicroMultiOperatorsFromIconKey(iconKey);
  if (operators.length === 0) {
    return;
  }
  const cacheKey = `micro-dark-border-yellow-sep:${iconKey}`;
  let imageData = MICRO_MULTI_SPRITE_CACHE.get(cacheKey);
  if (!imageData) {
    imageData = createMicroMultiOperatorSprite(operators);
    MICRO_MULTI_SPRITE_CACHE.set(cacheKey, imageData);
  }
  if (!map.hasImage(iconKey)) {
    map.addImage(iconKey, imageData, {
      pixelRatio: MICRO_MULTI_SPRITE_PIXEL_RATIO,
    });
  }
}

function registerBandCardSprite(map: maplibregl.Map, key: string): void {
  if (!isBandCardKey(key) || map.hasImage(key)) {
    return;
  }
  const imageData = getOrCreateBandCardSprite(key);
  if (!imageData) {
    return;
  }
  if (!map.hasImage(key)) {
    map.addImage(key, imageData, { pixelRatio: BAND_CARD_PIXEL_RATIO });
  }
}

function isUnicoProjectSpriteKey(iconKey: string): boolean {
  return (
    iconKey.startsWith(UNICO_COORD_ICON_PREFIX) ||
    iconKey.startsWith(UNICO_COORD_PENDING_ICON_PREFIX)
  );
}

function registerUnicoProjectSprite(
  map: maplibregl.Map,
  iconKey: string,
): void {
  if (!isUnicoProjectSpriteKey(iconKey) || map.hasImage(iconKey)) {
    return;
  }
  const imageData = getOrCreateUnicoProjectSprite(iconKey);
  if (!imageData) {
    return;
  }
  if (!map.hasImage(iconKey)) {
    map.addImage(iconKey, imageData, {
      pixelRatio: UNICO_PROJECT_SPRITE_PIXEL_RATIO,
    });
  }
}

function registerAllUnicoProjectSprites(map: maplibregl.Map): void {
  for (let i = 0; i < UNICO_OPERATOR_ORDER.length; i++) {
    registerUnicoProjectSprite(
      map,
      `${UNICO_COORD_ICON_PREFIX}${UNICO_OPERATOR_ORDER[i]}`,
    );
  }
}

function registerAllUnicoProjectPendingSprites(map: maplibregl.Map): void {
  for (let i = 0; i < UNICO_OPERATOR_ORDER.length; i++) {
    registerUnicoProjectSprite(
      map,
      `${UNICO_COORD_PENDING_ICON_PREFIX}${UNICO_OPERATOR_ORDER[i]}`,
    );
  }
}

function isRmrProjectSpriteKey(iconKey: string): boolean {
  return (
    iconKey.startsWith(RMR_COORD_ICON_PREFIX) ||
    iconKey.startsWith(RMR_COORD_PENDING_ICON_PREFIX)
  );
}

function registerRmrProjectSprite(
  map: maplibregl.Map,
  iconKey: string,
): void {
  if (!isRmrProjectSpriteKey(iconKey) || map.hasImage(iconKey)) {
    return;
  }
  const imageData = getOrCreateRmrProjectSprite(iconKey);
  if (!imageData) {
    return;
  }
  if (!map.hasImage(iconKey)) {
    map.addImage(iconKey, imageData, {
      pixelRatio: RMR_PROJECT_SPRITE_PIXEL_RATIO,
    });
  }
}

function registerAllRmrProjectSprites(map: maplibregl.Map): void {
  for (let i = 0; i < RMR_OPERATOR_ORDER.length; i++) {
    registerRmrProjectSprite(
      map,
      `${RMR_COORD_ICON_PREFIX}${RMR_OPERATOR_ORDER[i]}`,
    );
  }
}

function registerAllRmrProjectPendingSprites(map: maplibregl.Map): void {
  for (let i = 0; i < RMR_OPERATOR_ORDER.length; i++) {
    registerRmrProjectSprite(
      map,
      `${RMR_COORD_PENDING_ICON_PREFIX}${RMR_OPERATOR_ORDER[i]}`,
    );
  }
}

function isBackhaulProjectSpriteKey(iconKey: string): boolean {
  return (
    parseUnicoBackhaulPinIconKey(iconKey) !== null ||
    parseUnicoBackhaulPendingPinIconKey(iconKey) !== null
  );
}

function registerBackhaulProjectSprite(
  map: maplibregl.Map,
  iconKey: string,
): void {
  if (!isBackhaulProjectSpriteKey(iconKey) || map.hasImage(iconKey)) {
    return;
  }
  const imageData = getOrCreateUnicoBackhaulPinSprite(iconKey);
  if (!imageData) {
    return;
  }
  if (!map.hasImage(iconKey)) {
    map.addImage(iconKey, imageData, {
      pixelRatio: UNICO_BACKHAUL_SPRITE_PIXEL_RATIO,
    });
  }
}

function registerAllBackhaulProjectSprites(map: maplibregl.Map): void {
  for (let i = 0; i < UNICO_BACKHAUL_OPERATOR_ORDER.length; i++) {
    registerBackhaulProjectSprite(
      map,
      getUnicoBackhaulPinIconKey(UNICO_BACKHAUL_OPERATOR_ORDER[i]),
    );
  }
}

function registerAllBackhaulProjectPendingSprites(map: maplibregl.Map): void {
  for (let i = 0; i < UNICO_BACKHAUL_MATCHABLE_OPERATORS.length; i++) {
    registerBackhaulProjectSprite(
      map,
      getUnicoBackhaulPendingPinIconKey(UNICO_BACKHAUL_MATCHABLE_OPERATORS[i]),
    );
  }
}

function buildSelectedFilter(
  selectedId: string | null | undefined,
): maplibregl.FilterSpecification {
  const token = `|${selectedId ?? NONE_SELECTED_SENTINEL}|`;
  return [
    'all',
    ['!', ['has', 'point_count']],
    ['in', token, ['get', 'memberIdsPipe']],
  ];
}

/* oxlint-disable react/only-export-components */
export function buildClusterExactCountExpr(): maplibregl.ExpressionSpecification {
  return [
    'round',
    ['coalesce', ['get', 'stationSum'], ['get', 'point_count']],
  ] as maplibregl.ExpressionSpecification;
}

export function buildClusterCountTextFieldExpr(): maplibregl.ExpressionSpecification {
  return [
    'to-string',
    buildClusterExactCountExpr(),
  ] as maplibregl.ExpressionSpecification;
}

export function buildClusterCircleRadiusExpr(): maplibregl.ExpressionSpecification {
  return [
    'step',
    buildClusterExactCountExpr(),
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
  ] as maplibregl.ExpressionSpecification;
}

export function buildClusterCountTextSizeExpr(): maplibregl.ExpressionSpecification {
  return [
    'step',
    buildClusterExactCountExpr(),
    11,
    250,
    11.5,
  ] as maplibregl.ExpressionSpecification;
}

export function evaluateClusterCountLabel(props: {
  stationSum?: number;
  point_count?: number;
}): string {
  return String(
    Math.max(
      0,
      Math.round(
        typeof props.stationSum === 'number' &&
          Number.isFinite(props.stationSum)
          ? props.stationSum
          : typeof props.point_count === 'number' &&
              Number.isFinite(props.point_count)
            ? props.point_count
            : 0,
      ),
    ),
  );
}

export { MAX_MEASURE_POINTS };

export function appendMeasurePointWithLimit(
  currentPoints: readonly MeasurePoint[],
  newPoint: MeasurePoint,
  maxPoints: number = MAX_MEASURE_POINTS,
): MeasurePoint[] {
  if (currentPoints.length >= maxPoints) {
    return currentPoints as MeasurePoint[];
  }
  return [...currentPoints, newPoint];
}

export function buildMeasureGeoJson(
  points: readonly MeasurePoint[],
): FeatureCollection<Point | LineString, MeasureFeatureProperties> {
  const features: Feature<Point | LineString, MeasureFeatureProperties>[] = [];
  const validPts = points.filter(
    (p) => Number.isFinite(p.lat) && Number.isFinite(p.lon),
  );
  const pts = validPts.slice(0, MAX_MEASURE_POINTS);

  if (pts.length >= 2) {
    const segmentDistancesKm: number[] = [];
    let totalKm = 0;

    for (let i = 0; i < pts.length - 1; i++) {
      const segKm = haversineDistanceKm(
        pts[i].lat,
        pts[i].lon,
        pts[i + 1].lat,
        pts[i + 1].lon,
      );
      segmentDistancesKm.push(segKm);
      totalKm += segKm;
    }

    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: pts.map((p) => [p.lon, p.lat]),
      },
      properties: {
        kind: 'measure-line',
        distanceLabel: formatMeasureDistanceLabel(totalKm),
      },
    });

    for (let i = 0; i < pts.length - 1; i++) {
      features.push({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [
            (pts[i].lon + pts[i + 1].lon) / 2,
            (pts[i].lat + pts[i + 1].lat) / 2,
          ],
        },
        properties: {
          kind: 'measure-midpoint',
          segmentIndex: i + 1,
          distanceLabel: formatMeasureDistanceLabel(segmentDistancesKm[i]),
        },
      });
    }

    if (pts.length >= 3) {
      const lastPt = pts[pts.length - 1];
      features.push({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [lastPt.lon, lastPt.lat],
        },
        properties: {
          kind: 'measure-total',
          distanceLabel: `Total: ${formatMeasureDistanceLabel(totalKm)}`,
        },
      });
    }
  }

  for (let i = 0; i < pts.length; i++) {
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [pts[i].lon, pts[i].lat],
      },
      properties: {
        kind: 'measure-point',
        pointTag: String(i + 1),
      },
    });
  }

  return {
    type: 'FeatureCollection',
    features,
  };
}
/* oxlint-enable react/only-export-components */

function resolveUnicoProjectsLayerStyle(
  showAll: boolean,
  showMissing: boolean,
): ProjectCoordLayerStyle {
  return resolveProjectCoordLayerStyle(
    showAll,
    showMissing,
    UNICO_PROJECT_ICON_STOPS,
    UNICO_PROJECT_PENDING_ICON_STOPS,
  );
}

function resolveRmrProjectsLayerStyle(
  showAll: boolean,
  showMissing: boolean,
): ProjectCoordLayerStyle {
  return resolveProjectCoordLayerStyle(
    showAll,
    showMissing,
    RMR_PROJECT_ICON_STOPS,
    RMR_PROJECT_PENDING_ICON_STOPS,
  );
}

function resolveBackhaulLayerStyle(
  showAll: boolean,
  showMissing: boolean,
): ProjectCoordLayerStyle {
  return resolveBackhaulProjectsLayerStyle(
    showAll,
    showMissing,
    UNICO_BACKHAUL_ICON_STOPS,
    UNICO_BACKHAUL_PENDING_ICON_STOPS,
  );
}

function syncProjectCoordLayer(
  map: maplibregl.Map,
  layerId: string,
  layerStyle: ProjectCoordLayerStyle,
): void {
  if (!map.getLayer(layerId)) {
    return;
  }
  map.setFilter(layerId, layerStyle.filter);
  map.setLayoutProperty(
    layerId,
    'visibility',
    layerStyle.visible ? 'visible' : 'none',
  );
  map.setLayoutProperty(layerId, 'icon-image', layerStyle.iconImage);
  map.setLayoutProperty(layerId, 'icon-size', layerStyle.iconSize);
  map.setLayoutProperty(layerId, 'symbol-sort-key', layerStyle.symbolSortKey);
  map.setPaintProperty(layerId, 'icon-opacity', layerStyle.iconOpacity);
}

function parseUnicoProjectFeature(
  feature: maplibregl.MapGeoJSONFeature,
): UnicoProjectFeatureProperties | null {
  if (feature.geometry.type !== 'Point') {
    return null;
  }
  const raw = feature.properties as Record<string, unknown> | undefined;
  if (!raw) {
    return null;
  }
  const [geomLon, geomLat] = feature.geometry.coordinates;
  const lat = Number(raw.lat ?? geomLat);
  const lon = Number(raw.lon ?? geomLon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return null;
  }
  const rawFase = Number(raw.fase);
  const fase: UnicoFase = rawFase === 2 ? 2 : 1;
  const op: UnicoOperatorKey = isUnicoOperatorKey(raw.op) ? raw.op : 'orange';
  const declaredBits = Number(raw.declaredBits ?? 0);
  const matchedDistanceKm = Number(raw.matchedDistanceKm ?? -1);

  return {
    idx: Number(raw.idx ?? 0),
    id: String(raw.id ?? ''),
    fase,
    op,
    empresa: String(raw.empresa ?? ''),
    ccaa: String(raw.ccaa ?? ''),
    prov: String(raw.prov ?? ''),
    mun: String(raw.mun ?? ''),
    lat,
    lon,
    iconKey: String(raw.iconKey ?? `${UNICO_COORD_ICON_PREFIX}${op}`),
    pendingIconKey: String(
      raw.pendingIconKey ?? `${UNICO_COORD_PENDING_ICON_PREFIX}${op}`,
    ),
    declaredBits: Number.isFinite(declaredBits) ? declaredBits : 0,
    isDeclared:
      raw.isDeclared === true ||
      raw.isDeclared === 'true' ||
      (Number.isFinite(declaredBits) && declaredBits !== 0),
    matchedAntennaId: String(raw.matchedAntennaId ?? ''),
    matchedDistanceKm: Number.isFinite(matchedDistanceKm)
      ? matchedDistanceKm
      : -1,
  };
}

function collectUnicoProjectsAtSameCoord(
  hits: readonly maplibregl.MapGeoJSONFeature[],
  anchor?: { lat: number; lon: number },
  onlyMissing = false,
): UnicoProjectFeatureProperties[] {
  const result: UnicoProjectFeatureProperties[] = [];
  const seenIds = new Set<string>();
  let anchorLat: number | null = anchor ? anchor.lat : null;
  let anchorLon: number | null = anchor ? anchor.lon : null;

  for (let i = 0; i < hits.length; i++) {
    const hit = hits[i];
    if (hit.layer.id !== LAYER_UNICO_PROJECTS) {
      continue;
    }
    const parsed = parseUnicoProjectFeature(hit);
    if (!parsed || (onlyMissing && parsed.isDeclared)) {
      continue;
    }
    if (parsed.id && seenIds.has(parsed.id)) {
      continue;
    }
    if (anchorLat === null || anchorLon === null) {
      anchorLat = parsed.lat;
      anchorLon = parsed.lon;
    } else if (
      Math.abs(parsed.lat - anchorLat) > 1e-6 ||
      Math.abs(parsed.lon - anchorLon) > 1e-6
    ) {
      continue;
    }
    if (parsed.id) {
      seenIds.add(parsed.id);
    }
    result.push(parsed);
  }
  if (result.length > 1) {
    result.sort((a, b) => a.idx - b.idx || a.id.localeCompare(b.id));
  }
  return result;
}

function parseRmrProjectFeature(
  feature: maplibregl.MapGeoJSONFeature,
): RmrProjectFeatureProperties | null {
  if (feature.geometry.type !== 'Point') {
    return null;
  }
  const raw = feature.properties as Record<string, unknown> | undefined;
  if (!raw) {
    return null;
  }
  const [geomLon, geomLat] = feature.geometry.coordinates;
  const lat = Number(raw.lat ?? geomLat);
  const lon = Number(raw.lon ?? geomLon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return null;
  }
  const op: RedesMuyRuralesOperatorKey = isRedesMuyRuralesOperatorKey(raw.op)
    ? raw.op
    : 'orange';
  const declaredBits = Number(raw.declaredBits ?? 0);
  const matchedDistanceKm = Number(raw.matchedDistanceKm ?? -1);

  return {
    idx: Number(raw.idx ?? 0),
    id: String(raw.id ?? ''),
    op,
    empresa: String(raw.empresa ?? ''),
    ccaa: String(raw.ccaa ?? ''),
    prov: String(raw.prov ?? ''),
    mun: String(raw.mun ?? ''),
    lat,
    lon,
    iconKey: String(raw.iconKey ?? `${RMR_COORD_ICON_PREFIX}${op}`),
    pendingIconKey: String(
      raw.pendingIconKey ?? `${RMR_COORD_PENDING_ICON_PREFIX}${op}`,
    ),
    declaredBits: Number.isFinite(declaredBits) ? declaredBits : 0,
    isDeclared:
      raw.isDeclared === true ||
      raw.isDeclared === 'true' ||
      (Number.isFinite(declaredBits) && declaredBits !== 0),
    matchedAntennaId: String(raw.matchedAntennaId ?? ''),
    matchedDistanceKm: Number.isFinite(matchedDistanceKm)
      ? matchedDistanceKm
      : -1,
  };
}

function collectRmrProjectsAtSameCoord(
  hits: readonly maplibregl.MapGeoJSONFeature[],
  anchor?: { lat: number; lon: number },
  onlyMissing = false,
): RmrProjectFeatureProperties[] {
  const result: RmrProjectFeatureProperties[] = [];
  const seenIds = new Set<string>();
  let anchorLat: number | null = anchor ? anchor.lat : null;
  let anchorLon: number | null = anchor ? anchor.lon : null;

  for (let i = 0; i < hits.length; i++) {
    const hit = hits[i];
    if (hit.layer.id !== LAYER_RMR_PROJECTS) {
      continue;
    }
    const parsed = parseRmrProjectFeature(hit);
    if (!parsed || (onlyMissing && parsed.isDeclared)) {
      continue;
    }
    if (parsed.id && seenIds.has(parsed.id)) {
      continue;
    }
    if (anchorLat === null || anchorLon === null) {
      anchorLat = parsed.lat;
      anchorLon = parsed.lon;
    } else if (
      Math.abs(parsed.lat - anchorLat) > 1e-6 ||
      Math.abs(parsed.lon - anchorLon) > 1e-6
    ) {
      continue;
    }
    if (parsed.id) {
      seenIds.add(parsed.id);
    }
    result.push(parsed);
  }
  if (result.length > 1) {
    result.sort((a, b) => a.idx - b.idx || a.id.localeCompare(b.id));
  }
  return result;
}

function parseBackhaulProjectFeature(
  feature: maplibregl.MapGeoJSONFeature,
): UnicoBackhaulFeatureProperties | null {
  if (feature.geometry.type !== 'Point') {
    return null;
  }
  const raw = feature.properties as Record<string, unknown> | undefined;
  if (!raw) {
    return null;
  }
  const [geomLon, geomLat] = feature.geometry.coordinates;
  const lat = Number(raw.lat ?? geomLat);
  const lon = Number(raw.lon ?? geomLon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return null;
  }
  const op: UnicoBackhaulOperatorKey = isUnicoBackhaulOperatorKey(raw.op)
    ? raw.op
    : 'lyntia';
  const matchedDistanceKm = Number(raw.matchedDistanceKm ?? -1);
  const isDeclared: 0 | 1 =
    raw.isDeclared === 1 ||
    raw.isDeclared === '1' ||
    raw.isDeclared === true ||
    raw.isDeclared === 'true'
      ? 1
      : 0;
  const isMatchable: 0 | 1 = isUnicoBackhaulMatchableOperatorKey(op) ? 1 : 0;
  const isMissing: 0 | 1 =
    raw.isMissing === 1 ||
    raw.isMissing === '1' ||
    raw.isMissing === true ||
    raw.isMissing === 'true'
      ? 1
      : raw.isMissing === 0 ||
          raw.isMissing === '0' ||
          raw.isMissing === false ||
          raw.isMissing === 'false'
        ? 0
        : isMatchable === 1 && isDeclared === 0
          ? 1
          : 0;

  return {
    idx: Number(raw.idx ?? 0),
    id: String(raw.id ?? ''),
    op,
    empresa: String(raw.empresa ?? ''),
    mun: String(raw.mun ?? ''),
    prov: String(raw.prov ?? ''),
    ccaa: String(raw.ccaa ?? ''),
    lat,
    lon,
    iconKey: String(raw.iconKey ?? getUnicoBackhaulPinIconKey(op)),
    pendingIconKey: String(
      raw.pendingIconKey ?? `${UNICO_BACKHAUL_PENDING_ICON_PREFIX}${op}`,
    ),
    isDeclared,
    isMatchable,
    isMissing,
    matchedAntennaId: String(raw.matchedAntennaId ?? ''),
    matchedDistanceKm: Number.isFinite(matchedDistanceKm)
      ? matchedDistanceKm
      : -1,
  };
}

function collectBackhaulProjectsAtSameCoord(
  hits: readonly maplibregl.MapGeoJSONFeature[],
  anchor?: { lat: number; lon: number },
  onlyMissing = false,
): UnicoBackhaulFeatureProperties[] {
  const parsedList: UnicoBackhaulFeatureProperties[] = [];
  const seenIds = new Set<string>();
  let anchorLat: number | null = anchor ? anchor.lat : null;
  let anchorLon: number | null = anchor ? anchor.lon : null;

  for (let i = 0; i < hits.length; i++) {
    const hit = hits[i];
    if (hit.layer.id !== UNICO_BACKHAUL_LAYER_ID) {
      continue;
    }
    const parsed = parseBackhaulProjectFeature(hit);
    if (!parsed || (onlyMissing && parsed.isMissing !== 1)) {
      continue;
    }
    if (parsed.id && seenIds.has(parsed.id)) {
      continue;
    }
    if (anchorLat === null || anchorLon === null) {
      anchorLat = parsed.lat;
      anchorLon = parsed.lon;
    }
    if (parsed.id) {
      seenIds.add(parsed.id);
    }
    parsedList.push(parsed);
  }
  if (anchorLat === null || anchorLon === null) {
    return [];
  }
  const grouped = groupUnicoBackhaulSitesAtCoords(
    parsedList,
    anchorLat,
    anchorLon,
  );
  if (grouped.length > 1) {
    grouped.sort((a, b) => a.idx - b.idx || a.id.localeCompare(b.id));
  }
  return grouped;
}

function buildUnclusteredCircleRadiusExpr(
  disableClustering: boolean,
): maplibregl.ExpressionSpecification {
  const stops = disableClustering
    ? UNCLUSTERED_MULTI_ICON_STOPS
    : CLUSTERED_MULTI_ICON_STOPS;
  const expr: unknown[] = ['interpolate', ['linear'], ['zoom']];
  for (let i = 0; i < stops.length; i++) {
    const [zoom, iconScale] = stops[i];
    expr.push(
      zoom,
      Number((MULTI_SPRITE_BASE_CSS_RADIUS * iconScale).toFixed(4)),
    );
  }
  return expr as maplibregl.ExpressionSpecification;
}

function buildUnclusteredCircleStrokeWidthExpr(
  disableClustering: boolean,
): maplibregl.ExpressionSpecification {
  const stops = disableClustering
    ? UNCLUSTERED_MULTI_ICON_STOPS
    : CLUSTERED_MULTI_ICON_STOPS;
  const expr: unknown[] = ['interpolate', ['linear'], ['zoom']];
  for (let i = 0; i < stops.length; i++) {
    const [zoom, iconScale] = stops[i];
    expr.push(
      zoom,
      Number((MULTI_SPRITE_BORDER_BASE_CSS_WIDTH * iconScale).toFixed(4)),
    );
  }
  return expr as maplibregl.ExpressionSpecification;
}

function buildUnclusteredMicroCircleRadiusExpr(
  disableClustering: boolean,
): maplibregl.ExpressionSpecification {
  const stops = disableClustering
    ? UNCLUSTERED_SMALL_CELL_ICON_STOPS
    : CLUSTERED_SMALL_CELL_ICON_STOPS;
  const expr: unknown[] = ['interpolate', ['linear'], ['zoom']];
  for (let i = 0; i < stops.length; i++) {
    const [zoom, iconScale] = stops[i];
    expr.push(
      zoom,
      Number((MICRO_FILL_BASE_CSS_RADIUS * iconScale).toFixed(4)),
    );
  }
  return expr as maplibregl.ExpressionSpecification;
}

function buildUnclusteredMicroCircleStrokeWidthExpr(
  disableClustering: boolean,
): maplibregl.ExpressionSpecification {
  const stops = disableClustering
    ? UNCLUSTERED_SMALL_CELL_ICON_STOPS
    : CLUSTERED_SMALL_CELL_ICON_STOPS;
  const expr: unknown[] = ['interpolate', ['linear'], ['zoom']];
  for (let i = 0; i < stops.length; i++) {
    const [zoom, iconScale] = stops[i];
    expr.push(
      zoom,
      Number((MICRO_BORDER_BASE_CSS_WIDTH * iconScale).toFixed(4)),
    );
  }
  return expr as maplibregl.ExpressionSpecification;
}

function buildUnclusteredMultiIconSizeExpr(
  disableClustering: boolean,
): maplibregl.ExpressionSpecification {
  const stops = disableClustering
    ? UNCLUSTERED_MULTI_ICON_STOPS
    : CLUSTERED_MULTI_ICON_STOPS;
  const expr: unknown[] = ['interpolate', ['linear'], ['zoom']];
  for (let i = 0; i < stops.length; i++) {
    const [zoom, iconScale] = stops[i];
    expr.push(zoom, iconScale);
  }
  return expr as maplibregl.ExpressionSpecification;
}

function buildUnclusteredSmallCellIconSizeExpr(
  disableClustering: boolean,
): maplibregl.ExpressionSpecification {
  const stops = disableClustering
    ? UNCLUSTERED_SMALL_CELL_ICON_STOPS
    : CLUSTERED_SMALL_CELL_ICON_STOPS;
  const expr: unknown[] = ['interpolate', ['linear'], ['zoom']];
  for (let i = 0; i < stops.length; i++) {
    const [zoom, iconScale] = stops[i];
    expr.push(zoom, iconScale);
  }
  return expr as maplibregl.ExpressionSpecification;
}

const CLUSTERED_UNICO_RING_GAPS: readonly number[] = [1.0, 1.2, 1.4, 1.6, 2.0];
const UNCLUSTERED_UNICO_RING_GAPS: readonly number[] = [
  0.5, 0.7, 1.0, 1.2, 1.4, 1.6, 2.0,
];
const CLUSTERED_UNICO_RING_STROKES: readonly number[] = [
  1.7, 2.0, 2.4, 2.8, 3.2,
];
const UNCLUSTERED_UNICO_RING_STROKES: readonly number[] = [
  1.0, 1.3, 1.7, 2.0, 2.4, 2.8, 3.2,
];
const CLUSTERED_UNICO_HALO_PADS: readonly number[] = [4.8, 5.8, 6.8, 8.0, 9.6];
const UNCLUSTERED_UNICO_HALO_PADS: readonly number[] = [
  2.2, 3.0, 4.4, 5.6, 6.8, 8.0, 9.6,
];

function buildBackhaulCoincidentRingRadiusExpr(
  disableClustering: boolean,
): maplibregl.ExpressionSpecification {
  const stops = disableClustering
    ? UNCLUSTERED_MULTI_ICON_STOPS
    : CLUSTERED_MULTI_ICON_STOPS;
  const gaps = disableClustering
    ? UNCLUSTERED_UNICO_RING_GAPS
    : CLUSTERED_UNICO_RING_GAPS;
  const strokes = disableClustering
    ? UNCLUSTERED_UNICO_RING_STROKES
    : CLUSTERED_UNICO_RING_STROKES;
  const expr: unknown[] = ['interpolate', ['linear'], ['zoom']];
  for (let i = 0; i < stops.length; i++) {
    const [zoom, iconScale] = stops[i];
    const baseRadius =
      (MULTI_SPRITE_BASE_CSS_RADIUS + MULTI_SPRITE_BORDER_BASE_CSS_WIDTH) *
      iconScale;
    expr.push(zoom, Number((baseRadius + gaps[i] + strokes[i]).toFixed(4)));
  }
  return expr as maplibregl.ExpressionSpecification;
}

function buildBackhaulCoincidentRingStrokeWidthExpr(
  disableClustering: boolean,
): maplibregl.ExpressionSpecification {
  const stops = disableClustering
    ? UNCLUSTERED_MULTI_ICON_STOPS
    : CLUSTERED_MULTI_ICON_STOPS;
  const gaps = disableClustering
    ? UNCLUSTERED_UNICO_RING_GAPS
    : CLUSTERED_UNICO_RING_GAPS;
  const strokes = disableClustering
    ? UNCLUSTERED_UNICO_RING_STROKES
    : CLUSTERED_UNICO_RING_STROKES;
  const expr: unknown[] = ['interpolate', ['linear'], ['zoom']];
  for (let i = 0; i < stops.length; i++) {
    expr.push(stops[i][0], Number((gaps[i] + strokes[i]).toFixed(4)));
  }
  return expr as maplibregl.ExpressionSpecification;
}

function buildUnicoRingRadiusExpr(
  disableClustering: boolean,
): maplibregl.ExpressionSpecification {
  const stops = disableClustering
    ? UNCLUSTERED_MULTI_ICON_STOPS
    : CLUSTERED_MULTI_ICON_STOPS;
  const gaps = disableClustering
    ? UNCLUSTERED_UNICO_RING_GAPS
    : CLUSTERED_UNICO_RING_GAPS;
  const expr: unknown[] = ['interpolate', ['linear'], ['zoom']];
  for (let i = 0; i < stops.length; i++) {
    const [zoom, iconScale] = stops[i];
    const baseRadius =
      (MULTI_SPRITE_BASE_CSS_RADIUS + MULTI_SPRITE_BORDER_BASE_CSS_WIDTH) *
      iconScale;
    expr.push(zoom, Number((baseRadius + gaps[i]).toFixed(4)));
  }
  return expr as maplibregl.ExpressionSpecification;
}

function buildUnicoRingStrokeWidthExpr(
  disableClustering: boolean,
): maplibregl.ExpressionSpecification {
  const stops = disableClustering
    ? UNCLUSTERED_MULTI_ICON_STOPS
    : CLUSTERED_MULTI_ICON_STOPS;
  const strokes = disableClustering
    ? UNCLUSTERED_UNICO_RING_STROKES
    : CLUSTERED_UNICO_RING_STROKES;
  const expr: unknown[] = ['interpolate', ['linear'], ['zoom']];
  for (let i = 0; i < stops.length; i++) {
    expr.push(stops[i][0], strokes[i]);
  }
  return expr as maplibregl.ExpressionSpecification;
}

function buildUnicoHaloRadiusExpr(
  disableClustering: boolean,
): maplibregl.ExpressionSpecification {
  const stops = disableClustering
    ? UNCLUSTERED_MULTI_ICON_STOPS
    : CLUSTERED_MULTI_ICON_STOPS;
  const pads = disableClustering
    ? UNCLUSTERED_UNICO_HALO_PADS
    : CLUSTERED_UNICO_HALO_PADS;
  const expr: unknown[] = ['interpolate', ['linear'], ['zoom']];
  for (let i = 0; i < stops.length; i++) {
    const [zoom, iconScale] = stops[i];
    const baseRadius =
      (MULTI_SPRITE_BASE_CSS_RADIUS + MULTI_SPRITE_BORDER_BASE_CSS_WIDTH) *
      iconScale;
    expr.push(zoom, Number((baseRadius + pads[i]).toFixed(4)));
  }
  return expr as maplibregl.ExpressionSpecification;
}

function buildUnicoHaloStrokeWidthExpr(
  disableClustering: boolean,
): maplibregl.ExpressionSpecification {
  if (disableClustering) {
    return [
      'interpolate',
      ['linear'],
      ['zoom'],
      3,
      0.5,
      7,
      0.8,
      11,
      1.1,
      17,
      1.4,
    ] as maplibregl.ExpressionSpecification;
  }
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    5,
    0.8,
    11,
    1.1,
    17,
    1.4,
  ] as maplibregl.ExpressionSpecification;
}

interface SourceClusterOptions {
  cluster: boolean;
  clusterMaxZoom: number;
  clusterRadius: number;
}

function buildSourceClusterOptions(
  level: ClusteringLevel,
): SourceClusterOptions {
  const cfg = getClusteringLevelConfig(level);
  return {
    cluster: cfg.cluster,
    clusterMaxZoom: cfg.clusterMaxZoom,
    clusterRadius: cfg.clusterRadius,
  };
}

function hasMatchingClusterOptions(
  current: maplibregl.GetClusterOptions | undefined,
  target: SourceClusterOptions,
): boolean {
  if (!current || current.cluster !== target.cluster) {
    return false;
  }
  if (!target.cluster) {
    return true;
  }
  return (
    current.clusterMaxZoom === target.clusterMaxZoom &&
    Math.abs(current.clusterRadius - target.clusterRadius) < 0.5
  );
}

function syncClusteringVisualLayers(
  map: maplibregl.Map,
  disableClustering: boolean,
): void {
  const clusterVisibility = disableClustering ? 'none' : 'visible';
  if (map.getLayer(LAYER_CLUSTERS)) {
    map.setLayoutProperty(LAYER_CLUSTERS, 'visibility', clusterVisibility);
  }
  if (map.getLayer(LAYER_CLUSTER_COUNT)) {
    map.setLayoutProperty(LAYER_CLUSTER_COUNT, 'visibility', clusterVisibility);
  }
  if (map.getLayer(LAYER_BACKHAUL_DECLARED_HALO)) {
    map.setPaintProperty(
      LAYER_BACKHAUL_DECLARED_HALO,
      'circle-radius',
      buildUnicoHaloRadiusExpr(disableClustering),
    );
    map.setPaintProperty(
      LAYER_BACKHAUL_DECLARED_HALO,
      'circle-stroke-width',
      buildUnicoHaloStrokeWidthExpr(disableClustering),
    );
  }
  if (map.getLayer(LAYER_BACKHAUL_DECLARED_RING)) {
    map.setPaintProperty(
      LAYER_BACKHAUL_DECLARED_RING,
      'circle-radius',
      buildUnicoRingRadiusExpr(disableClustering),
    );
    map.setPaintProperty(
      LAYER_BACKHAUL_DECLARED_RING,
      'circle-stroke-width',
      buildUnicoRingStrokeWidthExpr(disableClustering),
    );
  }
  if (map.getLayer(LAYER_BACKHAUL_DECLARED_COINCIDENT_RING)) {
    map.setPaintProperty(
      LAYER_BACKHAUL_DECLARED_COINCIDENT_RING,
      'circle-radius',
      buildBackhaulCoincidentRingRadiusExpr(disableClustering),
    );
    map.setPaintProperty(
      LAYER_BACKHAUL_DECLARED_COINCIDENT_RING,
      'circle-stroke-width',
      buildBackhaulCoincidentRingStrokeWidthExpr(disableClustering),
    );
  }
  if (map.getLayer(LAYER_UNICO_DECLARED_HALO)) {
    map.setPaintProperty(
      LAYER_UNICO_DECLARED_HALO,
      'circle-radius',
      buildUnicoHaloRadiusExpr(disableClustering),
    );
    map.setPaintProperty(
      LAYER_UNICO_DECLARED_HALO,
      'circle-stroke-width',
      buildUnicoHaloStrokeWidthExpr(disableClustering),
    );
  }
  if (map.getLayer(LAYER_UNICO_DECLARED_RING)) {
    map.setPaintProperty(
      LAYER_UNICO_DECLARED_RING,
      'circle-radius',
      buildUnicoRingRadiusExpr(disableClustering),
    );
    map.setPaintProperty(
      LAYER_UNICO_DECLARED_RING,
      'circle-stroke-width',
      buildUnicoRingStrokeWidthExpr(disableClustering),
    );
  }
  if (map.getLayer(LAYER_RMR_DECLARED_HALO)) {
    map.setPaintProperty(
      LAYER_RMR_DECLARED_HALO,
      'circle-radius',
      buildUnicoHaloRadiusExpr(disableClustering),
    );
    map.setPaintProperty(
      LAYER_RMR_DECLARED_HALO,
      'circle-stroke-width',
      buildUnicoHaloStrokeWidthExpr(disableClustering),
    );
  }
  if (map.getLayer(LAYER_RMR_DECLARED_RING)) {
    map.setPaintProperty(
      LAYER_RMR_DECLARED_RING,
      'circle-radius',
      buildUnicoRingRadiusExpr(disableClustering),
    );
    map.setPaintProperty(
      LAYER_RMR_DECLARED_RING,
      'circle-stroke-width',
      buildUnicoRingStrokeWidthExpr(disableClustering),
    );
  }
  if (map.getLayer(LAYER_UNCLUSTERED)) {
    map.setPaintProperty(
      LAYER_UNCLUSTERED,
      'circle-radius',
      buildUnclusteredCircleRadiusExpr(disableClustering),
    );
    map.setPaintProperty(
      LAYER_UNCLUSTERED,
      'circle-stroke-width',
      buildUnclusteredCircleStrokeWidthExpr(disableClustering),
    );
  }
  if (map.getLayer(LAYER_UNCLUSTERED_MULTI)) {
    map.setLayoutProperty(
      LAYER_UNCLUSTERED_MULTI,
      'icon-size',
      buildUnclusteredMultiIconSizeExpr(disableClustering),
    );
  }
  if (map.getLayer(LAYER_UNCLUSTERED_CARTEL_5G)) {
    map.setLayoutProperty(
      LAYER_UNCLUSTERED_CARTEL_5G,
      'icon-size',
      buildUnclusteredSmallCellIconSizeExpr(disableClustering),
    );
  }
  if (map.getLayer(LAYER_UNCLUSTERED_MICRO)) {
    map.setPaintProperty(
      LAYER_UNCLUSTERED_MICRO,
      'circle-radius',
      buildUnclusteredMicroCircleRadiusExpr(disableClustering),
    );
    map.setPaintProperty(
      LAYER_UNCLUSTERED_MICRO,
      'circle-stroke-width',
      buildUnclusteredMicroCircleStrokeWidthExpr(disableClustering),
    );
  }
  if (map.getLayer(LAYER_UNCLUSTERED_MICRO_MULTI)) {
    map.setLayoutProperty(
      LAYER_UNCLUSTERED_MICRO_MULTI,
      'icon-size',
      buildUnclusteredSmallCellIconSizeExpr(disableClustering),
    );
  }
}

const EMPTY_MEASURE_POINTS: MeasurePoint[] = [];
const EMPTY_UNICO_PROJECTS: readonly UnicoAntennaRecord[] = [];
const EMPTY_UNICO_PROJECTS_GEOJSON: FeatureCollection<
  Point,
  UnicoProjectFeatureProperties
> = {
  type: 'FeatureCollection',
  features: [],
};
const EMPTY_RMR_PROJECTS: readonly RedesMuyRuralesAntennaRecord[] = [];
const EMPTY_RMR_PROJECTS_GEOJSON: FeatureCollection<
  Point,
  RmrProjectFeatureProperties
> = {
  type: 'FeatureCollection',
  features: [],
};
const EMPTY_BACKHAUL_PROJECTS: readonly UnicoBackhaulSite[] = [];
const EMPTY_BACKHAUL_PROJECTS_GEOJSON: FeatureCollection<
  Point,
  UnicoBackhaulFeatureProperties
> = {
  type: 'FeatureCollection',
  features: [],
};
const EMPTY_ANTENAS_GEOJSON: FeatureCollection<
  Point,
  AntennaFeatureProperties
> = {
  type: 'FeatureCollection',
  features: [],
};
const UNICO_COALESCE_FALLBACK_MS = 300;
const CODE_HIGHLIGHT_FADEOUT_WINDOW_MS = 1000;

function syncDeclaredHighlightLayers(
  map: maplibregl.Map,
  highlightUnico: boolean,
  highlightRmr: boolean,
  highlightBackhaul: boolean,
): void {
  const unicoVisibility = highlightUnico ? 'visible' : 'none';
  const rmrVisibility = highlightRmr ? 'visible' : 'none';
  const backhaulVisibility = highlightBackhaul ? 'visible' : 'none';
  const backhaulCoincidentVisibility =
    highlightBackhaul && (highlightUnico || highlightRmr)
      ? 'visible'
      : 'none';
  const standaloneFilter = buildBackhaulStandaloneFilter(
    highlightUnico,
    highlightRmr,
  );
  const coincidentFilter = buildBackhaulCoincidentFilter(
    highlightUnico,
    highlightRmr,
  );
  const unicoHaloFilter = buildDeclaredHaloFilter(
    UNICO_DECLARED_FILTER,
    highlightBackhaul,
  );
  const rmrHaloFilter = buildDeclaredHaloFilter(
    RMR_DECLARED_FILTER,
    highlightBackhaul,
  );

  if (map.getLayer(LAYER_UNICO_DECLARED_HALO)) {
    map.setLayoutProperty(
      LAYER_UNICO_DECLARED_HALO,
      'visibility',
      unicoVisibility,
    );
    map.setFilter(LAYER_UNICO_DECLARED_HALO, unicoHaloFilter);
  }
  if (map.getLayer(LAYER_UNICO_DECLARED_RING)) {
    map.setLayoutProperty(
      LAYER_UNICO_DECLARED_RING,
      'visibility',
      unicoVisibility,
    );
  }
  if (map.getLayer(LAYER_RMR_DECLARED_HALO)) {
    map.setLayoutProperty(LAYER_RMR_DECLARED_HALO, 'visibility', rmrVisibility);
    map.setFilter(LAYER_RMR_DECLARED_HALO, rmrHaloFilter);
  }
  if (map.getLayer(LAYER_RMR_DECLARED_RING)) {
    map.setLayoutProperty(LAYER_RMR_DECLARED_RING, 'visibility', rmrVisibility);
  }
  if (map.getLayer(LAYER_BACKHAUL_DECLARED_HALO)) {
    map.setLayoutProperty(
      LAYER_BACKHAUL_DECLARED_HALO,
      'visibility',
      backhaulVisibility,
    );
    map.setFilter(LAYER_BACKHAUL_DECLARED_HALO, standaloneFilter);
  }
  if (map.getLayer(LAYER_BACKHAUL_DECLARED_RING)) {
    map.setLayoutProperty(
      LAYER_BACKHAUL_DECLARED_RING,
      'visibility',
      backhaulVisibility,
    );
    map.setFilter(LAYER_BACKHAUL_DECLARED_RING, standaloneFilter);
  }
  if (map.getLayer(LAYER_BACKHAUL_DECLARED_COINCIDENT_RING)) {
    map.setLayoutProperty(
      LAYER_BACKHAUL_DECLARED_COINCIDENT_RING,
      'visibility',
      backhaulCoincidentVisibility,
    );
    map.setFilter(LAYER_BACKHAUL_DECLARED_COINCIDENT_RING, coincidentFilter);
  }
}

function applyDarkModeLayerPaint(
  map: maplibregl.Map,
  isDark: boolean,
  cemeteryMode = false,
): void {
  if (map.getLayer(LAYER_UNCLUSTERED)) {
    map.setPaintProperty(
      LAYER_UNCLUSTERED,
      'circle-stroke-color',
      buildUnclusteredStrokeColorExpr(cemeteryMode, isDark),
    );
  }

  if (map.getLayer(LAYER_BACKHAUL_DECLARED_HALO)) {
    map.setPaintProperty(
      LAYER_BACKHAUL_DECLARED_HALO,
      'circle-color',
      isDark ? '#FFFF00' : '#FFEE00',
    );
    map.setPaintProperty(
      LAYER_BACKHAUL_DECLARED_HALO,
      'circle-opacity',
      isDark ? 0.38 : 0.36,
    );
    map.setPaintProperty(
      LAYER_BACKHAUL_DECLARED_HALO,
      'circle-stroke-color',
      isDark ? '#FFFF00' : '#FFE600',
    );
  }

  if (map.getLayer(LAYER_BACKHAUL_DECLARED_RING)) {
    map.setPaintProperty(
      LAYER_BACKHAUL_DECLARED_RING,
      'circle-color',
      isDark ? '#FFFF00' : '#FFEE00',
    );
    map.setPaintProperty(
      LAYER_BACKHAUL_DECLARED_RING,
      'circle-stroke-color',
      isDark ? '#FFFF00' : '#FFEE00',
    );
  }

  if (map.getLayer(LAYER_BACKHAUL_DECLARED_COINCIDENT_RING)) {
    map.setPaintProperty(
      LAYER_BACKHAUL_DECLARED_COINCIDENT_RING,
      'circle-color',
      isDark ? '#FFFF00' : '#FFEE00',
    );
    map.setPaintProperty(
      LAYER_BACKHAUL_DECLARED_COINCIDENT_RING,
      'circle-stroke-color',
      isDark ? '#FFFF00' : '#FFEE00',
    );
  }

  if (map.getLayer(LAYER_UNICO_DECLARED_HALO)) {
    map.setPaintProperty(
      LAYER_UNICO_DECLARED_HALO,
      'circle-color',
      isDark ? '#22C55E' : '#10B981',
    );
    map.setPaintProperty(
      LAYER_UNICO_DECLARED_HALO,
      'circle-opacity',
      isDark ? 0.28 : 0.24,
    );
    map.setPaintProperty(
      LAYER_UNICO_DECLARED_HALO,
      'circle-stroke-color',
      isDark ? 'rgba(74, 222, 128, 0.52)' : 'rgba(22, 163, 74, 0.48)',
    );
  }

  if (map.getLayer(LAYER_UNICO_DECLARED_RING)) {
    map.setPaintProperty(
      LAYER_UNICO_DECLARED_RING,
      'circle-color',
      isDark ? '#4ADE80' : '#16A34A',
    );
    map.setPaintProperty(
      LAYER_UNICO_DECLARED_RING,
      'circle-stroke-color',
      isDark ? '#4ADE80' : '#16A34A',
    );
  }

  if (map.getLayer(LAYER_RMR_DECLARED_HALO)) {
    map.setPaintProperty(
      LAYER_RMR_DECLARED_HALO,
      'circle-color',
      isDark ? '#A1622B' : '#8B4513',
    );
    map.setPaintProperty(
      LAYER_RMR_DECLARED_HALO,
      'circle-opacity',
      isDark ? 0.38 : 0.34,
    );
    map.setPaintProperty(
      LAYER_RMR_DECLARED_HALO,
      'circle-stroke-color',
      isDark ? 'rgba(205, 138, 82, 0.88)' : 'rgba(107, 52, 16, 0.82)',
    );
  }

  if (map.getLayer(LAYER_RMR_DECLARED_RING)) {
    map.setPaintProperty(
      LAYER_RMR_DECLARED_RING,
      'circle-color',
      isDark ? '#4ADE80' : '#16A34A',
    );
    map.setPaintProperty(
      LAYER_RMR_DECLARED_RING,
      'circle-stroke-color',
      isDark ? '#4ADE80' : '#16A34A',
    );
  }

  if (map.getLayer(LAYER_SELECTED_RING)) {
    map.setPaintProperty(
      LAYER_SELECTED_RING,
      'circle-stroke-color',
      isDark ? '#38BDF8' : '#0F172A',
    );
  }

  if (map.getLayer(LAYER_CODE_HIGHLIGHT_PULSE)) {
    map.setPaintProperty(
      LAYER_CODE_HIGHLIGHT_PULSE,
      'circle-color',
      isDark ? '#FDE047' : '#FACC15',
    );
    map.setPaintProperty(
      LAYER_CODE_HIGHLIGHT_PULSE,
      'circle-stroke-color',
      isDark ? '#FDE047' : '#D97706',
    );
  }

  if (map.getLayer(LAYER_CODE_HIGHLIGHT_PULSE_SECONDARY)) {
    map.setPaintProperty(
      LAYER_CODE_HIGHLIGHT_PULSE_SECONDARY,
      'circle-color',
      isDark ? '#FDE047' : '#FACC15',
    );
    map.setPaintProperty(
      LAYER_CODE_HIGHLIGHT_PULSE_SECONDARY,
      'circle-stroke-color',
      isDark ? '#FACC15' : '#EA580C',
    );
  }

  if (map.getLayer(LAYER_MEASURE_CASING)) {
    map.setPaintProperty(
      LAYER_MEASURE_CASING,
      'line-color',
      isDark ? 'rgba(2, 6, 23, 0.9)' : 'rgba(255, 255, 255, 0.94)',
    );
  }

  if (map.getLayer(LAYER_MEASURE_LINE)) {
    map.setPaintProperty(
      LAYER_MEASURE_LINE,
      'line-color',
      isDark ? '#C084FC' : '#7C3AED',
    );
  }

  if (map.getLayer(LAYER_MEASURE_POINTS_HALO)) {
    map.setPaintProperty(
      LAYER_MEASURE_POINTS_HALO,
      'circle-color',
      isDark ? '#C084FC' : '#7C3AED',
    );
  }

  if (map.getLayer(LAYER_MEASURE_POINTS)) {
    map.setPaintProperty(
      LAYER_MEASURE_POINTS,
      'circle-color',
      isDark ? '#9333EA' : '#7C3AED',
    );
  }

  if (map.getLayer(LAYER_MEASURE_DISTANCE_LABEL)) {
    map.setPaintProperty(
      LAYER_MEASURE_DISTANCE_LABEL,
      'text-color',
      isDark ? '#FAF5FF' : '#3B0764',
    );
    map.setPaintProperty(
      LAYER_MEASURE_DISTANCE_LABEL,
      'text-halo-color',
      isDark ? '#0F172A' : '#FFFFFF',
    );
  }

  if (map.getLayer(LAYER_MEASURE_TOTAL_LABEL)) {
    map.setPaintProperty(
      LAYER_MEASURE_TOTAL_LABEL,
      'text-color',
      isDark ? '#F3E8FF' : '#4C1D95',
    );
    map.setPaintProperty(
      LAYER_MEASURE_TOTAL_LABEL,
      'text-halo-color',
      isDark ? '#0F172A' : '#FFFFFF',
    );
  }
}

export function AntenasMap(props: AntenasMapProps) {
  const {
    antenas,
    selectedAntenna,
    onSelectAntenna,
    styleId,
    onStyleChange,
    showGoogleTransit,
    onToggleShowGoogleTransit,
    googleDarkMode,
    onToggleGoogleDarkMode,
    flyToTarget,
    measurePoints,
    onMeasurePointsChange,
    measureModeActive,
    onToggleMeasureMode,
    lock3dPitch,
    onToggleLock3dPitch,
    cemeteryMode = false,
    onToggleCemeteryMode,
    showBandsOnMap,
    onToggleShowBandsOnMap,
    clusteringLevel,
    onClusteringLevelChange,
    carteles5gMode,
    onCarteles5gModeChange,
    microsMode = DEFAULT_MICROS_MODE,
    onMicrosModeChange,
    activeUnicoFases,
    onToggleUnicoFase,
    unicoDeclaredById,
    highlightUnicoDeclared,
    onToggleHighlightUnicoDeclared,
    unicoProjects = EMPTY_UNICO_PROJECTS,
    unicoDeclaredMasks,
    showUnicoProjects,
    onToggleShowUnicoProjects,
    showUnicoMissingProjects,
    onToggleShowUnicoMissingProjects,
    unicoProjectOperators,
    onUnicoProjectOperatorsChange,
    onFocusUnicoMatchedAntenna,
    rmrDeclaredById,
    highlightRmrDeclared,
    onToggleHighlightRmrDeclared,
    rmrProjects = EMPTY_RMR_PROJECTS,
    rmrDeclaredMasks,
    showRmrProjects,
    onToggleShowRmrProjects,
    showRmrMissingProjects,
    onToggleShowRmrMissingProjects,
    rmrProjectOperators,
    onRmrProjectOperatorsChange,
    onFocusRmrMatchedAntenna,
    backhaulDeclaredById,
    highlightUnicoBackhaul,
    onToggleHighlightUnicoBackhaul,
    backhaulProjects = EMPTY_BACKHAUL_PROJECTS,
    backhaulDeclaredProjectIds,
    backhaulMatchedAntennaIdByProjectId,
    backhaulProjectsGeoJson,
    showUnicoBackhaulProjects,
    onToggleShowUnicoBackhaulProjects,
    showUnicoBackhaulMissingProjects,
    onToggleShowUnicoBackhaulMissingProjects,
    backhaulProjectOperators,
    onBackhaulProjectOperatorsChange,
    onFocusBackhaulMatchedAntenna,
    highlightedAntenna,
    onTogglePermanentHighlight,
    onClearHighlightedAntenna,
    bandCodeMasksById,
    n78PlusAntennaIds,
    novedadBandMasksById,
    futureBandMasksById,
    newAntennaIds,
    colocatedSiteIndex,
    isUnicoDeclaredPending = false,
    isRmrDeclaredPending = false,
    isBackhaulDeclaredPending = false,
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const pinnedUnicoPopupRef = useRef<maplibregl.Popup | null>(null);
  const pinnedUnicoCoordKeyRef = useRef<string | null>(null);
  const pinnedCoordProgramRef = useRef<'unico' | 'rmr' | 'backhaul' | null>(
    null,
  );
  const isUnicoPopupPinnedRef = useRef<boolean>(false);
  const isPointerOverUnicoPopupRef = useRef<boolean>(false);
  const unicoHoverCloseTimerRef = useRef<number | null>(null);
  const unicoCopyResetTimerRef = useRef<number | null>(null);
  const appliedStyleIdRef = useRef<AntenasMapProps['styleId']>(styleId);
  const lastFlyTokenRef = useRef<number | string | null>(null);
  const hasLoadedOnceRef = useRef(false);
  const styleLoadedRef = useRef(false);
  const lastCursorRef = useRef<string>('');
  const isUnicoDeclaredPendingRef = useRef<boolean>(isUnicoDeclaredPending);
  const isRmrDeclaredPendingRef = useRef<boolean>(isRmrDeclaredPending);
  const isBackhaulDeclaredPendingRef = useRef<boolean>(
    isBackhaulDeclaredPending,
  );
  const hasAppliedInitialAntenasRef = useRef(false);
  const unicoCoalesceExpiredRef = useRef(false);
  const unicoCoalesceTimerRef = useRef<number | null>(null);
  const lastAppliedGeoJsonRef = useRef<FeatureCollection<
    Point,
    AntennaFeatureProperties
  > | null>(null);
  const lastAppliedUnicoGeoJsonRef = useRef<FeatureCollection<
    Point,
    UnicoProjectFeatureProperties
  > | null>(null);
  const prevUnicoProjectsRef =
    useRef<readonly UnicoAntennaRecord[]>(unicoProjects);
  const lastAppliedRmrGeoJsonRef = useRef<FeatureCollection<
    Point,
    RmrProjectFeatureProperties
  > | null>(null);
  const lastAppliedBackhaulGeoJsonRef = useRef<FeatureCollection<
    Point,
    UnicoBackhaulFeatureProperties
  > | null>(null);

  const setCanvasCursor = useCallback(
    (map: maplibregl.Map, nextCursor: string) => {
      if (lastCursorRef.current === nextCursor) {
        return;
      }
      lastCursorRef.current = nextCursor;
      map.getCanvas().style.cursor = nextCursor;
    },
    [],
  );

  const cancelUnicoCoalesceTimer = useCallback(() => {
    if (unicoCoalesceTimerRef.current !== null) {
      window.clearTimeout(unicoCoalesceTimerRef.current);
      unicoCoalesceTimerRef.current = null;
    }
  }, []);

  const clearUnicoCopyTimer = useCallback(() => {
    if (unicoCopyResetTimerRef.current !== null) {
      window.clearTimeout(unicoCopyResetTimerRef.current);
      unicoCopyResetTimerRef.current = null;
    }
  }, []);

  const cancelUnicoHoverCloseTimer = useCallback(() => {
    if (unicoHoverCloseTimerRef.current !== null) {
      window.clearTimeout(unicoHoverCloseTimerRef.current);
      unicoHoverCloseTimerRef.current = null;
    }
  }, []);

  const clearPinnedUnicoPopup = useCallback(() => {
    cancelUnicoHoverCloseTimer();
    clearUnicoCopyTimer();
    isPointerOverUnicoPopupRef.current = false;
    if (pinnedUnicoPopupRef.current) {
      pinnedUnicoPopupRef.current.remove();
      pinnedUnicoPopupRef.current = null;
    }
    pinnedUnicoCoordKeyRef.current = null;
    pinnedCoordProgramRef.current = null;
    isUnicoPopupPinnedRef.current = false;
  }, [cancelUnicoHoverCloseTimer, clearUnicoCopyTimer]);

  const scheduleUnicoHoverClose = useCallback(() => {
    if (
      pinnedUnicoPopupRef.current === null ||
      isUnicoPopupPinnedRef.current ||
      isPointerOverUnicoPopupRef.current
    ) {
      return;
    }
    cancelUnicoHoverCloseTimer();
    unicoHoverCloseTimerRef.current = window.setTimeout(() => {
      unicoHoverCloseTimerRef.current = null;
      if (
        pinnedUnicoPopupRef.current !== null &&
        !isUnicoPopupPinnedRef.current &&
        !isPointerOverUnicoPopupRef.current
      ) {
        clearPinnedUnicoPopup();
      }
    }, 220);
  }, [cancelUnicoHoverCloseTimer, clearPinnedUnicoPopup]);

  // Bloqueo 3D / vertical activado SIEMPRE por defecto al cargar la web (nunca se lee de localStorage)
  const [internalLock3dPitch, setInternalLock3dPitch] = useState<boolean>(true);
  const effectiveLock3dPitch = lock3dPitch ?? internalLock3dPitch;
  const lock3dPitchRef = useRef<boolean>(effectiveLock3dPitch);

  const handleToggleLock3dPitch = useCallback(() => {
    if (onToggleLock3dPitch) {
      onToggleLock3dPitch();
    } else {
      setInternalLock3dPitch((prev) => !prev);
    }
  }, [onToggleLock3dPitch]);

  // Modo Cementerio (estaciones eliminadas con borde oscuro #0F172A y sin estilos especiales de Micro/Cartel 5G/UNICO/RMR)
  const cemeteryModeRef = useRef<boolean>(cemeteryMode);

  // Capa oficial de transporte público (Metro, Metro Ligero y Cercanías) en Google Maps (activa por defecto)
  const [internalShowGoogleTransit, setInternalShowGoogleTransit] =
    useState<boolean>(DEFAULT_GOOGLE_TRANSIT_ENABLED);
  const effectiveShowGoogleTransit =
    showGoogleTransit ?? internalShowGoogleTransit;
  const showGoogleTransitRef = useRef<boolean>(effectiveShowGoogleTransit);
  const appliedGoogleTransitRef = useRef<boolean>(effectiveShowGoogleTransit);

  const handleToggleShowGoogleTransit = useCallback(() => {
    if (onToggleShowGoogleTransit) {
      onToggleShowGoogleTransit();
    } else {
      setInternalShowGoogleTransit((prev) => !prev);
    }
  }, [onToggleShowGoogleTransit]);

  // Modo oscuro independiente para Google Maps estándar (desactivado por defecto)
  const [internalGoogleDarkMode, setInternalGoogleDarkMode] = useState<boolean>(
    DEFAULT_GOOGLE_DARK_ENABLED,
  );
  const effectiveGoogleDarkMode = googleDarkMode ?? internalGoogleDarkMode;
  const googleDarkModeRef = useRef<boolean>(effectiveGoogleDarkMode);
  const appliedGoogleDarkModeRef = useRef<boolean>(effectiveGoogleDarkMode);

  const handleToggleGoogleDarkMode = useCallback(() => {
    if (onToggleGoogleDarkMode) {
      onToggleGoogleDarkMode();
    } else {
      setInternalGoogleDarkMode((prev) => !prev);
    }
  }, [onToggleGoogleDarkMode]);

  // Soporte híbrido controlado o autónomo para etiquetas de bandas flotantes en el mapa ("Ver bandas")
  const [internalShowBandsOnMap, setInternalShowBandsOnMap] =
    useState<boolean>(false);
  const effectiveShowBandsOnMap = showBandsOnMap ?? internalShowBandsOnMap;
  const showBandsOnMapRef = useRef<boolean>(effectiveShowBandsOnMap);

  const handleToggleShowBandsOnMap = useCallback(() => {
    if (onToggleShowBandsOnMap) {
      onToggleShowBandsOnMap();
    } else {
      setInternalShowBandsOnMap((prev) => !prev);
    }
  }, [onToggleShowBandsOnMap]);

  // Soporte híbrido controlado o autónomo para los 4 niveles de clustering ('none' | 'normal' | 'high' | 'max')
  const [internalClusteringLevel, setInternalClusteringLevel] =
    useState<ClusteringLevel>(() => clusteringLevel ?? DEFAULT_CLUSTERING_LEVEL);
  const isClusteringLevelControlled =
    clusteringLevel !== undefined && onClusteringLevelChange !== undefined;
  const effectiveClusteringLevel = isClusteringLevelControlled
    ? clusteringLevel
    : internalClusteringLevel;
  const clusteringLevelRef = useRef<ClusteringLevel>(effectiveClusteringLevel);

  const handleClusteringLevelChange = useCallback(
    (nextLevel: ClusteringLevel) => {
      if (isClusteringLevelControlled) {
        onClusteringLevelChange(nextLevel);
      } else {
        setInternalClusteringLevel(nextLevel);
        onClusteringLevelChange?.(nextLevel);
      }
    },
    [isClusteringLevelControlled, onClusteringLevelChange],
  );

  // Resaltado visual de antenas seleccionadas como declaración UNICO 5G (activo por defecto)
  const [internalHighlightUnicoDeclared, setInternalHighlightUnicoDeclared] =
    useState<boolean>(true);
  const effectiveHighlightUnicoDeclared =
    highlightUnicoDeclared ?? internalHighlightUnicoDeclared;
  const highlightUnicoDeclaredRef = useRef<boolean>(
    effectiveHighlightUnicoDeclared,
  );

  const handleToggleHighlightUnicoDeclared = useCallback(() => {
    if (onToggleHighlightUnicoDeclared) {
      onToggleHighlightUnicoDeclared();
    } else {
      setInternalHighlightUnicoDeclared((prev) => !prev);
    }
  }, [onToggleHighlightUnicoDeclared]);

  // Capa de puntos con coordenadas oficiales exactas de los proyectos UNICO 5G (desactivada por defecto)
  const [internalShowUnicoProjects, setInternalShowUnicoProjects] =
    useState<boolean>(false);
  const effectiveShowUnicoProjects =
    showUnicoProjects ?? internalShowUnicoProjects;
  const showUnicoProjectsRef = useRef<boolean>(effectiveShowUnicoProjects);

  const handleToggleShowUnicoProjects = useCallback(() => {
    if (onToggleShowUnicoProjects) {
      onToggleShowUnicoProjects();
    } else {
      setInternalShowUnicoProjects((prev) => !prev);
    }
  }, [onToggleShowUnicoProjects]);

  // Capa "FALTAN" de proyectos UNICO 5G sin declarar (desactivada por defecto)
  const [
    internalShowUnicoMissingProjects,
    setInternalShowUnicoMissingProjects,
  ] = useState<boolean>(false);
  const effectiveShowUnicoMissingProjects =
    showUnicoMissingProjects ?? internalShowUnicoMissingProjects;
  const showUnicoMissingProjectsRef = useRef<boolean>(
    effectiveShowUnicoMissingProjects,
  );
  const effectiveShowUnicoLayer =
    effectiveShowUnicoProjects || effectiveShowUnicoMissingProjects;

  const handleToggleShowUnicoMissingProjects = useCallback(() => {
    if (onToggleShowUnicoMissingProjects) {
      onToggleShowUnicoMissingProjects();
    } else {
      setInternalShowUnicoMissingProjects((prev) => !prev);
    }
  }, [onToggleShowUnicoMissingProjects]);

  // Resaltado visual de antenas seleccionadas como declaración 5G Redes Muy Rurales (activo por defecto)
  const [internalHighlightRmrDeclared, setInternalHighlightRmrDeclared] =
    useState<boolean>(true);
  const effectiveHighlightRmrDeclared =
    highlightRmrDeclared ?? internalHighlightRmrDeclared;
  const highlightRmrDeclaredRef = useRef<boolean>(
    effectiveHighlightRmrDeclared,
  );

  const handleToggleHighlightRmrDeclared = useCallback(() => {
    if (onToggleHighlightRmrDeclared) {
      onToggleHighlightRmrDeclared();
    } else {
      setInternalHighlightRmrDeclared((prev) => !prev);
    }
  }, [onToggleHighlightRmrDeclared]);

  // Capa de puntos con coordenadas oficiales exactas de los proyectos 5G Redes Muy Rurales (desactivada por defecto)
  const [internalShowRmrProjects, setInternalShowRmrProjects] =
    useState<boolean>(false);
  const effectiveShowRmrProjects =
    showRmrProjects ?? internalShowRmrProjects;
  const showRmrProjectsRef = useRef<boolean>(effectiveShowRmrProjects);

  const handleToggleShowRmrProjects = useCallback(() => {
    if (onToggleShowRmrProjects) {
      onToggleShowRmrProjects();
    } else {
      setInternalShowRmrProjects((prev) => !prev);
    }
  }, [onToggleShowRmrProjects]);

  // Capa "FALTAN" de proyectos 5G Redes Muy Rurales sin declarar (desactivada por defecto)
  const [internalShowRmrMissingProjects, setInternalShowRmrMissingProjects] =
    useState<boolean>(false);
  const effectiveShowRmrMissingProjects =
    showRmrMissingProjects ?? internalShowRmrMissingProjects;
  const showRmrMissingProjectsRef = useRef<boolean>(
    effectiveShowRmrMissingProjects,
  );
  const effectiveShowRmrLayer =
    effectiveShowRmrProjects || effectiveShowRmrMissingProjects;

  const handleToggleShowRmrMissingProjects = useCallback(() => {
    if (onToggleShowRmrMissingProjects) {
      onToggleShowRmrMissingProjects();
    } else {
      setInternalShowRmrMissingProjects((prev) => !prev);
    }
  }, [onToggleShowRmrMissingProjects]);

  // Resaltado visual concéntrico amarillo de antenas enlazadas con UNICO 5G Backhaul (activo por defecto)
  const [internalHighlightBackhaul, setInternalHighlightBackhaul] =
    useState<boolean>(true);
  const effectiveHighlightBackhaul =
    highlightUnicoBackhaul ?? internalHighlightBackhaul;
  const highlightBackhaulRef = useRef<boolean>(effectiveHighlightBackhaul);

  const handleToggleHighlightBackhaul = useCallback(() => {
    if (onToggleHighlightUnicoBackhaul) {
      onToggleHighlightUnicoBackhaul();
    } else {
      setInternalHighlightBackhaul((prev) => !prev);
    }
  }, [onToggleHighlightUnicoBackhaul]);

  // Capa de pines con ubicaciones oficiales de UNICO 5G Backhaul (desactivada por defecto)
  const [internalShowBackhaulProjects, setInternalShowBackhaulProjects] =
    useState<boolean>(false);
  const effectiveShowBackhaulProjects =
    showUnicoBackhaulProjects ?? internalShowBackhaulProjects;
  const showBackhaulProjectsRef = useRef<boolean>(
    effectiveShowBackhaulProjects,
  );

  const handleToggleShowBackhaulProjects = useCallback(() => {
    if (onToggleShowUnicoBackhaulProjects) {
      onToggleShowUnicoBackhaulProjects();
    } else {
      setInternalShowBackhaulProjects((prev) => !prev);
    }
  }, [onToggleShowUnicoBackhaulProjects]);

  // Capa "FALTAN" de emplazamientos UNICO 5G Backhaul de Telefónica y Orange (+ Totem) sin declarar (desactivada por defecto)
  const [
    internalShowBackhaulMissingProjects,
    setInternalShowBackhaulMissingProjects,
  ] = useState<boolean>(false);
  const effectiveShowBackhaulMissingProjects =
    showUnicoBackhaulMissingProjects ?? internalShowBackhaulMissingProjects;
  const showBackhaulMissingProjectsRef = useRef<boolean>(
    effectiveShowBackhaulMissingProjects,
  );
  const effectiveShowBackhaulLayer =
    effectiveShowBackhaulProjects || effectiveShowBackhaulMissingProjects;

  const handleToggleShowBackhaulMissingProjects = useCallback(() => {
    if (onToggleShowUnicoBackhaulMissingProjects) {
      onToggleShowUnicoBackhaulMissingProjects();
    } else {
      setInternalShowBackhaulMissingProjects((prev) => !prev);
    }
  }, [onToggleShowUnicoBackhaulMissingProjects]);

  // Filtro híbrido controlado o autónomo de empresas visibles en las 3 capas de chinchetas
  const [internalUnicoProjectOperators, setInternalUnicoProjectOperators] =
    useState<UnicoOperatorKey[]>(() =>
      unicoProjectOperators
        ? [...unicoProjectOperators]
        : [...UNICO_OPERATOR_ORDER],
    );
  const isUnicoProjectOperatorsControlled =
    unicoProjectOperators !== undefined &&
    onUnicoProjectOperatorsChange !== undefined;
  const effectiveUnicoProjectOperators = isUnicoProjectOperatorsControlled
    ? unicoProjectOperators
    : internalUnicoProjectOperators;

  const handleUnicoProjectOperatorsChange = useCallback(
    (ops: UnicoOperatorKey[]) => {
      const selected = new Set<UnicoOperatorKey>(ops);
      const next = UNICO_OPERATOR_ORDER.filter((key) => selected.has(key));
      if (isUnicoProjectOperatorsControlled) {
        onUnicoProjectOperatorsChange(next);
      } else {
        setInternalUnicoProjectOperators(next);
        onUnicoProjectOperatorsChange?.(next);
      }
    },
    [isUnicoProjectOperatorsControlled, onUnicoProjectOperatorsChange],
  );

  const [internalRmrProjectOperators, setInternalRmrProjectOperators] =
    useState<RedesMuyRuralesOperatorKey[]>(() =>
      rmrProjectOperators ? [...rmrProjectOperators] : [...RMR_OPERATOR_ORDER],
    );
  const isRmrProjectOperatorsControlled =
    rmrProjectOperators !== undefined &&
    onRmrProjectOperatorsChange !== undefined;
  const effectiveRmrProjectOperators = isRmrProjectOperatorsControlled
    ? rmrProjectOperators
    : internalRmrProjectOperators;

  const handleRmrProjectOperatorsChange = useCallback(
    (ops: RedesMuyRuralesOperatorKey[]) => {
      const selected = new Set<RedesMuyRuralesOperatorKey>(ops);
      const next = RMR_OPERATOR_ORDER.filter((key) => selected.has(key));
      if (isRmrProjectOperatorsControlled) {
        onRmrProjectOperatorsChange(next);
      } else {
        setInternalRmrProjectOperators(next);
        onRmrProjectOperatorsChange?.(next);
      }
    },
    [isRmrProjectOperatorsControlled, onRmrProjectOperatorsChange],
  );

  const [
    internalBackhaulProjectOperators,
    setInternalBackhaulProjectOperators,
  ] = useState<UnicoBackhaulOperatorKey[]>(() =>
    backhaulProjectOperators
      ? [...backhaulProjectOperators]
      : [...UNICO_BACKHAUL_OPERATOR_ORDER],
  );
  const isBackhaulProjectOperatorsControlled =
    backhaulProjectOperators !== undefined &&
    onBackhaulProjectOperatorsChange !== undefined;
  const effectiveBackhaulProjectOperators = isBackhaulProjectOperatorsControlled
    ? backhaulProjectOperators
    : internalBackhaulProjectOperators;

  const handleBackhaulProjectOperatorsChange = useCallback(
    (ops: UnicoBackhaulOperatorKey[]) => {
      const selected = new Set<UnicoBackhaulOperatorKey>(ops);
      const next = UNICO_BACKHAUL_OPERATOR_ORDER.filter((key) =>
        selected.has(key),
      );
      if (isBackhaulProjectOperatorsControlled) {
        onBackhaulProjectOperatorsChange(next);
      } else {
        setInternalBackhaulProjectOperators(next);
        onBackhaulProjectOperatorsChange?.(next);
      }
    },
    [isBackhaulProjectOperatorsControlled, onBackhaulProjectOperatorsChange],
  );

  // Soporte híbrido controlado o autónomo para la regla de distancia multi-punto (0..10 puntos, "Medir en mapa")
  const [internalMeasurePoints, setInternalMeasurePoints] = useState<
    MeasurePoint[]
  >([]);
  const [internalMeasureMode, setInternalMeasureMode] = useState(false);

  const isMeasureControlled =
    onMeasurePointsChange !== undefined || onToggleMeasureMode !== undefined;
  const effectiveMeasurePoints = isMeasureControlled
    ? (measurePoints ?? EMPTY_MEASURE_POINTS)
    : internalMeasurePoints;
  const effectiveMeasureModeActive = isMeasureControlled
    ? Boolean(measureModeActive)
    : internalMeasureMode;

  const handleMeasurePointsChange = useCallback(
    (nextPoints: MeasurePoint[]) => {
      if (onMeasurePointsChange) {
        onMeasurePointsChange(nextPoints);
      } else {
        setInternalMeasurePoints(nextPoints);
      }
    },
    [onMeasurePointsChange],
  );

  const handleToggleMeasureMode = useCallback(() => {
    if (onToggleMeasureMode) {
      if (effectiveMeasureModeActive) {
        onMeasurePointsChange?.([]);
      }
      onToggleMeasureMode();
    } else {
      setInternalMeasureMode((prev) => {
        setInternalMeasurePoints([]);
        return !prev;
      });
    }
  }, [onToggleMeasureMode, effectiveMeasureModeActive, onMeasurePointsChange]);

  const currentStyleOption = useMemo(
    () => getMapStyleOption(styleId),
    [styleId],
  );
  const effectiveIsDarkStyle = isEffectiveDarkMapStyle(currentStyleOption, {
    googleDark: effectiveGoogleDarkMode,
  });

  // Agrupación espacial en memoria (fusión defensiva Vodafone < 35 m + misma coordenada exacta por operadora + multioperador < 18 m)
  // desacoplada del estado UNICO para no recalcular clustering al cargar unico-5g.json
  const {
    groupedSites,
    antenasById,
    sitesById,
    siteByMemberId,
  } = useMemo(() => {
    const byId = new Map<string, AntennaRecord>();
    for (let i = 0; i < antenas.length; i++) {
      const ant = antenas[i];
      if (Number.isFinite(ant.lat) && Number.isFinite(ant.lon)) {
        byId.set(ant.id, ant);
      }
    }

    const sites = groupColocatedAntennasForMap(
      antenas,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
      colocatedSiteIndex,
    );
    const bySiteId = new Map<string, MapSiteEntry>();
    const byMemberId = new Map<string, MapSiteEntry>();

    for (let i = 0; i < sites.length; i++) {
      const site = sites[i];
      bySiteId.set(site.siteId, site);
      for (let m = 0; m < site.memberIds.length; m++) {
        byMemberId.set(site.memberIds[m], site);
      }
    }

    return {
      groupedSites: sites,
      antenasById: byId,
      sitesById: bySiteId,
      siteByMemberId: byMemberId,
    };
  }, [antenas, colocatedSiteIndex]);

  // Cálculo ligero de banderas de antena totalmente nueva y claves de icono multioperador
  // desacoplado de la agrupación espacial para no recalcular clustering al cambiar estilo/filtro.
  const { siteNewOpMasks, siteNewIconKeys, multiIconKeys } = useMemo(() => {
    const hasNewLookup =
      !cemeteryMode && Boolean(newAntennaIds && newAntennaIds.size > 0);
    const masks = hasNewLookup ? new Uint8Array(groupedSites.length) : null;
    const customMultiKeys = hasNewLookup
      ? new Array<string | null>(groupedSites.length).fill(null)
      : null;
    const iconKeys = new Set<string>();
    const newMultiPrefix = effectiveIsDarkStyle
      ? MULTI_NEW_DARK_ICON_KEY_PREFIX
      : MULTI_NEW_LIGHT_ICON_KEY_PREFIX;

    for (let i = 0; i < groupedSites.length; i++) {
      const site = groupedSites[i];
      const newOpMask =
        masks !== null ? computeSiteNewOperatorMask(site, newAntennaIds) : 0;
      if (newOpMask !== 0 && masks) {
        masks[i] = newOpMask;
      }
      if (site.isMultiOperator) {
        if (cemeteryMode) {
          iconKeys.add(
            `${MULTI_CEMETERY_ICON_KEY_PREFIX}${site.operators.join('|')}`,
          );
        } else if (newOpMask !== 0 && !site.isMicro) {
          const opsJoined = site.operators.join('|');
          const allOpsMask = (1 << site.operators.length) - 1;
          const isAllNew =
            newOpMask === allOpsMask && isSiteTotallyNew(site, newAntennaIds);
          const customKey = isAllNew
            ? `${newMultiPrefix}${opsJoined}`
            : `${newMultiPrefix}${opsJoined}~${newOpMask.toString(16)}`;
          if (customMultiKeys) {
            customMultiKeys[i] = customKey;
          }
          iconKeys.add(customKey);
        } else {
          iconKeys.add(site.iconKey);
        }
      }
    }

    return {
      siteNewOpMasks: masks,
      siteNewIconKeys: customMultiKeys,
      multiIconKeys: Array.from(iconKeys),
    };
  }, [groupedSites, newAntennaIds, cemeteryMode, effectiveIsDarkStyle]);

  // Cálculo perezoso de claves de tarjetas de bandas (0 ms mientras "Ver bandas" está desactivado; O(1) por máscara al activarse)
  const siteBandCardKeys = useMemo<string[] | null>(() => {
    if (!effectiveShowBandsOnMap) {
      return null;
    }
    const newBorderVariant: BandCardBorderVariant = effectiveIsDarkStyle
      ? 'new-dark'
      : 'new-light';
    const keys = new Array<string>(groupedSites.length);
    for (let i = 0; i < groupedSites.length; i++) {
      const site = groupedSites[i];
      const hasAnyNewOp =
        !cemeteryMode && siteNewOpMasks !== null && siteNewOpMasks[i] !== 0;
      keys[i] = buildSiteBandCardKey(
        cemeteryMode && site.isMicro ? { ...site, isMicro: false } : site,
        bandCodeMasksById,
        novedadBandMasksById,
        n78PlusAntennaIds,
        hasAnyNewOp ? newBorderVariant : 'default',
        futureBandMasksById,
      );
    }
    return keys;
  }, [
    groupedSites,
    siteNewOpMasks,
    effectiveShowBandsOnMap,
    bandCodeMasksById,
    novedadBandMasksById,
    futureBandMasksById,
    n78PlusAntennaIds,
    cemeteryMode,
    effectiveIsDarkStyle,
  ]);

  // Construcción ligera de geometrías puntuales para el motor WebGL de MapLibre GL JS
  const antenasGeoJson = useMemo<
    FeatureCollection<Point, AntennaFeatureProperties>
  >(() => {
    const features: Feature<Point, AntennaFeatureProperties>[] = [];
    const hasUnicoLookup =
      !cemeteryMode && Boolean(unicoDeclaredById && unicoDeclaredById.size > 0);
    const hasRmrLookup =
      !cemeteryMode && Boolean(rmrDeclaredById && rmrDeclaredById.size > 0);
    const hasBackhaulLookup =
      !cemeteryMode &&
      Boolean(backhaulDeclaredById && backhaulDeclaredById.size > 0);

    for (let i = 0; i < groupedSites.length; i++) {
      const site = groupedSites[i];

      let isUnicoDeclared = false;
      if (hasUnicoLookup && unicoDeclaredById) {
        for (let m = 0; m < site.memberIds.length; m++) {
          if (unicoDeclaredById.has(site.memberIds[m])) {
            isUnicoDeclared = true;
            break;
          }
        }
      }

      let isRmrDeclared = false;
      if (hasRmrLookup && rmrDeclaredById) {
        for (let m = 0; m < site.memberIds.length; m++) {
          if (rmrDeclaredById.has(site.memberIds[m])) {
            isRmrDeclared = true;
            break;
          }
        }
      }

      let backhaulDeclared: 0 | 1 = 0;
      if (hasBackhaulLookup && backhaulDeclaredById) {
        for (let m = 0; m < site.memberIds.length; m++) {
          if (backhaulDeclaredById.has(site.memberIds[m])) {
            backhaulDeclared = 1;
            break;
          }
        }
      }

      const primary = site.primary;
      const bandCardKey = siteBandCardKeys ? siteBandCardKeys[i] : '';
      const memberIdsPipe = `|${site.memberIds.join('|')}|`;
      const newOpMask =
        !cemeteryMode && siteNewOpMasks !== null ? siteNewOpMasks[i] : 0;
      const isNewAntenna = !site.isMultiOperator && newOpMask !== 0;
      const normalIconKey =
        siteNewIconKeys !== null && siteNewIconKeys[i] !== null
          ? siteNewIconKeys[i]!
          : site.iconKey;
      features.push({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [site.lon, site.lat],
        },
        properties: cemeteryMode
          ? {
              id: site.siteId,
              op: primary.op,
              isMultiOp: site.isMultiOperator,
              isCartel5g: false,
              isMicro: false,
              isUnicoDeclared: false,
              isRmrDeclared: false,
              backhaulDeclared: 0,
              isNewAntenna: false,
              iconKey: site.isMultiOperator
                ? `${MULTI_CEMETERY_ICON_KEY_PREFIX}${site.operators.join('|')}`
                : `single:${primary.op}`,
              bandCardKey,
              stationCount: site.members.length,
              memberIdsPipe,
            }
          : {
              id: site.siteId,
              op: primary.op,
              isMultiOp: site.isMultiOperator,
              isCartel5g: site.isCartel5g,
              isMicro: site.isMicro,
              isUnicoDeclared,
              isRmrDeclared,
              backhaulDeclared,
              isNewAntenna,
              iconKey: normalIconKey,
              bandCardKey,
              stationCount: site.members.length,
              memberIdsPipe,
            },
      });
    }

    return {
      type: 'FeatureCollection',
      features,
    };
  }, [
    groupedSites,
    siteNewOpMasks,
    siteNewIconKeys,
    siteBandCardKeys,
    unicoDeclaredById,
    rmrDeclaredById,
    backhaulDeclaredById,
    cemeteryMode,
  ]);

  // Construcción perezosa del GeoJSON puntual con las 9.291 coordenadas oficiales exactas de proyectos UNICO 5G
  const unicoProjectsGeoJson = useMemo<
    FeatureCollection<Point, UnicoProjectFeatureProperties>
  >(() => {
    if (!effectiveShowUnicoLayer || unicoProjects.length === 0) {
      return EMPTY_UNICO_PROJECTS_GEOJSON;
    }
    return buildUnicoProjectsGeoJson(
      unicoProjects,
      unicoDeclaredMasks,
      unicoDeclaredById,
      effectiveUnicoProjectOperators,
    );
  }, [
    effectiveShowUnicoLayer,
    unicoProjects,
    unicoDeclaredMasks,
    unicoDeclaredById,
    effectiveUnicoProjectOperators,
  ]);

  const unicoProjectCountsByOperator = useMemo<
    Partial<Record<UnicoOperatorKey, number>>
  >(() => {
    const counts: Partial<Record<UnicoOperatorKey, number>> = {};
    for (let i = 0; i < unicoProjects.length; i++) {
      const rawOp = unicoProjects[i].op;
      const op: UnicoOperatorKey = isUnicoOperatorKey(rawOp) ? rawOp : 'orange';
      counts[op] = (counts[op] ?? 0) + 1;
    }
    return counts;
  }, [unicoProjects]);

  const unicoMissingProjectsCount = useMemo(() => {
    if (unicoProjects.length === 0 || !unicoDeclaredMasks) {
      return 0;
    }
    let pending = 0;
    const len = Math.min(unicoProjects.length, unicoDeclaredMasks.length);
    for (let i = 0; i < len; i++) {
      if (unicoDeclaredMasks[i] === 0) {
        pending += 1;
      }
    }
    return pending;
  }, [unicoProjects, unicoDeclaredMasks]);

  // Construcción perezosa del GeoJSON puntual con las coordenadas oficiales exactas de proyectos 5G Redes Muy Rurales
  const rmrProjectsGeoJson = useMemo<
    FeatureCollection<Point, RmrProjectFeatureProperties>
  >(() => {
    if (!effectiveShowRmrLayer || rmrProjects.length === 0) {
      return EMPTY_RMR_PROJECTS_GEOJSON;
    }
    return buildRmrProjectsGeoJson(
      rmrProjects,
      rmrDeclaredMasks,
      rmrDeclaredById,
      effectiveRmrProjectOperators,
    );
  }, [
    effectiveShowRmrLayer,
    rmrProjects,
    rmrDeclaredMasks,
    rmrDeclaredById,
    effectiveRmrProjectOperators,
  ]);

  const rmrProjectCountsByOperator = useMemo<
    Partial<Record<RedesMuyRuralesOperatorKey, number>>
  >(() => {
    const counts: Partial<Record<RedesMuyRuralesOperatorKey, number>> = {};
    for (let i = 0; i < rmrProjects.length; i++) {
      const rawOp = rmrProjects[i].op;
      const op: RedesMuyRuralesOperatorKey = isRedesMuyRuralesOperatorKey(rawOp)
        ? rawOp
        : 'orange';
      counts[op] = (counts[op] ?? 0) + 1;
    }
    return counts;
  }, [rmrProjects]);

  const rmrMissingProjectsCount = useMemo(() => {
    if (rmrProjects.length === 0 || !rmrDeclaredMasks) {
      return 0;
    }
    let pending = 0;
    const len = Math.min(rmrProjects.length, rmrDeclaredMasks.length);
    for (let i = 0; i < len; i++) {
      if (rmrDeclaredMasks[i] === 0) {
        pending += 1;
      }
    }
    return pending;
  }, [rmrProjects, rmrDeclaredMasks]);

  // Construcción perezosa del GeoJSON puntual con las 8.156 ubicaciones oficiales de UNICO 5G Backhaul
  const resolvedBackhaulProjectsGeoJson = useMemo<
    FeatureCollection<Point, UnicoBackhaulFeatureProperties>
  >(() => {
    if (!effectiveShowBackhaulLayer) {
      return EMPTY_BACKHAUL_PROJECTS_GEOJSON;
    }
    if (backhaulProjectsGeoJson) {
      const allowedSet = new Set<UnicoBackhaulOperatorKey>(
        effectiveBackhaulProjectOperators,
      );
      if (allowedSet.size === 0) {
        return EMPTY_BACKHAUL_PROJECTS_GEOJSON;
      }
      if (
        allowedSet.size >= UNICO_BACKHAUL_OPERATOR_ORDER.length &&
        UNICO_BACKHAUL_OPERATOR_ORDER.every((op) => allowedSet.has(op))
      ) {
        return backhaulProjectsGeoJson;
      }
      return {
        type: 'FeatureCollection',
        features: backhaulProjectsGeoJson.features.filter((feature) =>
          allowedSet.has(feature.properties.op),
        ),
      };
    }
    if (backhaulProjects.length === 0) {
      return EMPTY_BACKHAUL_PROJECTS_GEOJSON;
    }
    return buildUnicoBackhaulProjectsGeoJson(
      backhaulProjects,
      backhaulDeclaredProjectIds,
      backhaulMatchedAntennaIdByProjectId,
      backhaulDeclaredById,
      effectiveBackhaulProjectOperators,
    );
  }, [
    effectiveShowBackhaulLayer,
    backhaulProjectsGeoJson,
    backhaulProjects,
    backhaulDeclaredProjectIds,
    backhaulMatchedAntennaIdByProjectId,
    backhaulDeclaredById,
    effectiveBackhaulProjectOperators,
  ]);

  const backhaulProjectCountsByOperator = useMemo<
    Partial<Record<UnicoBackhaulOperatorKey, number>>
  >(() => {
    const counts: Partial<Record<UnicoBackhaulOperatorKey, number>> = {};
    for (let i = 0; i < backhaulProjects.length; i++) {
      const rawOp = backhaulProjects[i].op;
      const op: UnicoBackhaulOperatorKey = isUnicoBackhaulOperatorKey(rawOp)
        ? rawOp
        : 'lyntia';
      counts[op] = (counts[op] ?? 0) + 1;
    }
    return counts;
  }, [backhaulProjects]);

  const backhaulProjectsCount =
    backhaulProjects.length > 0
      ? backhaulProjects.length
      : (backhaulProjectsGeoJson?.features.length ?? 0);

  const backhaulMissingProjectsCount = useMemo(() => {
    if (backhaulProjects.length > 0) {
      let pending = 0;
      for (let i = 0; i < backhaulProjects.length; i++) {
        const site = backhaulProjects[i];
        if (!isUnicoBackhaulMatchableOperatorKey(site.op)) {
          continue;
        }
        const matched =
          backhaulDeclaredProjectIds?.has(site.id) ||
          (backhaulMatchedAntennaIdByProjectId?.get(site.id) ?? '') !== '';
        if (!matched) {
          pending += 1;
        }
      }
      return pending;
    }
    if (backhaulProjectsGeoJson) {
      let pending = 0;
      for (let i = 0; i < backhaulProjectsGeoJson.features.length; i++) {
        if (backhaulProjectsGeoJson.features[i].properties.isMissing === 1) {
          pending += 1;
        }
      }
      return pending;
    }
    return 0;
  }, [
    backhaulProjects,
    backhaulDeclaredProjectIds,
    backhaulMatchedAntennaIdByProjectId,
    backhaulProjectsGeoJson,
  ]);

  // Construcción memorizada de la polilínea de medición (hasta 10 puntos, tramos intermedios y total acumulado)
  const measureGeoJson = useMemo<
    FeatureCollection<Point | LineString, MeasureFeatureProperties>
  >(
    () => buildMeasureGeoJson(effectiveMeasurePoints),
    [effectiveMeasurePoints],
  );

  // Construcción memorizada del punto resaltado durante 10 s tras búsqueda específica por código
  const codeHighlightGeoJson = useMemo<
    FeatureCollection<Point, CodeHighlightFeatureProperties>
  >(() => {
    if (!highlightedAntenna) {
      return EMPTY_CODE_HIGHLIGHT_GEOJSON;
    }
    const matchedSite = siteByMemberId.get(highlightedAntenna.antenna.id);
    return buildCodeHighlightGeoJson(
      highlightedAntenna,
      matchedSite ? { lat: matchedSite.lat, lon: matchedSite.lon } : null,
    );
  }, [highlightedAntenna, siteByMemberId]);

  // Referencias vivas sincronizadas en efectos para acceso estable desde listeners imperativos de MapLibre
  const antenasGeoJsonRef = useRef(antenasGeoJson);
  const unicoProjectsGeoJsonRef = useRef(unicoProjectsGeoJson);
  const rmrProjectsGeoJsonRef = useRef(rmrProjectsGeoJson);
  const backhaulProjectsGeoJsonRef = useRef(resolvedBackhaulProjectsGeoJson);
  const codeHighlightGeoJsonRef = useRef(codeHighlightGeoJson);
  const antenasByIdRef = useRef(antenasById);
  const sitesByIdRef = useRef(sitesById);
  const siteByMemberIdRef = useRef(siteByMemberId);
  const multiIconKeysRef = useRef(multiIconKeys);
  const measureGeoJsonRef = useRef(measureGeoJson);
  const selectedAntennaRef = useRef(selectedAntenna);
  const highlightedAntennaRef = useRef(highlightedAntenna);
  const onSelectAntennaRef = useRef(onSelectAntenna);
  const onTogglePermanentHighlightRef = useRef(onTogglePermanentHighlight);
  const onClearHighlightedAntennaRef = useRef(onClearHighlightedAntenna);
  const onFocusUnicoMatchedAntennaRef = useRef(onFocusUnicoMatchedAntenna);
  const onFocusRmrMatchedAntennaRef = useRef(onFocusRmrMatchedAntenna);
  const onFocusBackhaulMatchedAntennaRef = useRef(
    onFocusBackhaulMatchedAntenna,
  );
  const measureModeActiveRef = useRef(effectiveMeasureModeActive);
  const measurePointsRef = useRef(effectiveMeasurePoints);
  const onMeasurePointsChangeRef = useRef(handleMeasurePointsChange);
  const flyToTargetRef = useRef(flyToTarget);
  const isDarkStyleRef = useRef(effectiveIsDarkStyle);

  const shouldDeferInitialAntenasUpload = useCallback((): boolean => {
    return (
      !hasAppliedInitialAntenasRef.current &&
      !unicoCoalesceExpiredRef.current &&
      (isUnicoDeclaredPendingRef.current ||
        isRmrDeclaredPendingRef.current ||
        isBackhaulDeclaredPendingRef.current) &&
      antenasGeoJsonRef.current.features.length > 0
    );
  }, []);

  const flushDeferredAntenasUpload = useCallback(() => {
    const map = mapRef.current;
    if (!map || !styleLoadedRef.current) {
      return;
    }
    registerCartel5gSprite(map);
    const activeIconKeys = multiIconKeysRef.current;
    for (let i = 0; i < activeIconKeys.length; i++) {
      const iconKey = activeIconKeys[i];
      if (iconKey.startsWith(MICRO_MULTI_ICON_KEY_PREFIX)) {
        registerMicroMultiOperatorSprite(map, iconKey);
      } else {
        registerMultiOperatorSprite(map, iconKey);
      }
    }
    const source = map.getSource(ANTENAS_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    const nextGeoJson = antenasGeoJsonRef.current;
    if (source && lastAppliedGeoJsonRef.current !== nextGeoJson) {
      source.setData(nextGeoJson);
      lastAppliedGeoJsonRef.current = nextGeoJson;
      if (nextGeoJson.features.length > 0) {
        hasAppliedInitialAntenasRef.current = true;
      }
    }
  }, []);

  const scheduleUnicoCoalesceFallback = useCallback(() => {
    if (
      unicoCoalesceTimerRef.current !== null ||
      unicoCoalesceExpiredRef.current ||
      typeof window === 'undefined'
    ) {
      return;
    }
    unicoCoalesceTimerRef.current = window.setTimeout(() => {
      unicoCoalesceTimerRef.current = null;
      unicoCoalesceExpiredRef.current = true;
      flushDeferredAntenasUpload();
    }, UNICO_COALESCE_FALLBACK_MS);
  }, [flushDeferredAntenasUpload]);

  useEffect(() => {
    antenasGeoJsonRef.current = antenasGeoJson;
    antenasByIdRef.current = antenasById;
    sitesByIdRef.current = sitesById;
    siteByMemberIdRef.current = siteByMemberId;
    multiIconKeysRef.current = multiIconKeys;
  }, [antenasGeoJson, antenasById, sitesById, siteByMemberId, multiIconKeys]);

  useEffect(() => {
    isUnicoDeclaredPendingRef.current = isUnicoDeclaredPending;
  }, [isUnicoDeclaredPending]);

  useEffect(() => {
    isRmrDeclaredPendingRef.current = isRmrDeclaredPending;
  }, [isRmrDeclaredPending]);

  useEffect(() => {
    isBackhaulDeclaredPendingRef.current = isBackhaulDeclaredPending;
  }, [isBackhaulDeclaredPending]);

  useEffect(() => {
    unicoProjectsGeoJsonRef.current = unicoProjectsGeoJson;
  }, [unicoProjectsGeoJson]);

  useEffect(() => {
    rmrProjectsGeoJsonRef.current = rmrProjectsGeoJson;
  }, [rmrProjectsGeoJson]);

  useEffect(() => {
    backhaulProjectsGeoJsonRef.current = resolvedBackhaulProjectsGeoJson;
  }, [resolvedBackhaulProjectsGeoJson]);

  useEffect(() => {
    codeHighlightGeoJsonRef.current = codeHighlightGeoJson;
  }, [codeHighlightGeoJson]);

  useEffect(() => {
    measureGeoJsonRef.current = measureGeoJson;
  }, [measureGeoJson]);

  useEffect(() => {
    selectedAntennaRef.current = selectedAntenna;
    highlightedAntennaRef.current = highlightedAntenna;
    onSelectAntennaRef.current = onSelectAntenna;
    onTogglePermanentHighlightRef.current = onTogglePermanentHighlight;
    onClearHighlightedAntennaRef.current = onClearHighlightedAntenna;
    onFocusUnicoMatchedAntennaRef.current = onFocusUnicoMatchedAntenna;
    onFocusRmrMatchedAntennaRef.current = onFocusRmrMatchedAntenna;
    onFocusBackhaulMatchedAntennaRef.current = onFocusBackhaulMatchedAntenna;
  }, [
    selectedAntenna,
    highlightedAntenna,
    onSelectAntenna,
    onTogglePermanentHighlight,
    onClearHighlightedAntenna,
    onFocusUnicoMatchedAntenna,
    onFocusRmrMatchedAntenna,
    onFocusBackhaulMatchedAntenna,
  ]);

  useEffect(() => {
    measureModeActiveRef.current = effectiveMeasureModeActive;
    measurePointsRef.current = effectiveMeasurePoints;
    onMeasurePointsChangeRef.current = handleMeasurePointsChange;
    if (effectiveMeasureModeActive) {
      clearPinnedUnicoPopup();
    }
  }, [
    effectiveMeasureModeActive,
    effectiveMeasurePoints,
    handleMeasurePointsChange,
    clearPinnedUnicoPopup,
  ]);

  useEffect(() => {
    flyToTargetRef.current = flyToTarget;
  }, [flyToTarget]);

  useEffect(() => {
    isDarkStyleRef.current = effectiveIsDarkStyle;
  }, [effectiveIsDarkStyle]);

  // Aplicar bloqueo/desbloqueo de inclinación vertical 3D inmediatamente en el motor de MapLibre
  useEffect(() => {
    lock3dPitchRef.current = effectiveLock3dPitch;
    const map = mapRef.current;
    if (!map) {
      return;
    }
    applyPitchLock(map, effectiveLock3dPitch);
  }, [effectiveLock3dPitch]);

  // Sincronización inmediata en GPU del borde oscuro (#0F172A) en modo Cementerio y borde verde fosforito en antenas totalmente nuevas
  useEffect(() => {
    cemeteryModeRef.current = cemeteryMode;
    const map = mapRef.current;
    if (!map) {
      return;
    }
    if (map.getLayer(LAYER_UNCLUSTERED)) {
      map.setPaintProperty(
        LAYER_UNCLUSTERED,
        'circle-stroke-color',
        buildUnclusteredStrokeColorExpr(cemeteryMode, effectiveIsDarkStyle),
      );
    }
  }, [cemeteryMode, effectiveIsDarkStyle]);

  // Sincronización inmediata en GPU de la visibilidad de tarjetas flotantes de bandas ("Ver bandas")
  useEffect(() => {
    showBandsOnMapRef.current = effectiveShowBandsOnMap;
    const map = mapRef.current;
    if (!map) {
      return;
    }
    const bandsVisibility = effectiveShowBandsOnMap ? 'visible' : 'none';
    if (map.getLayer(LAYER_UNCLUSTERED_BANDS)) {
      map.setLayoutProperty(
        LAYER_UNCLUSTERED_BANDS,
        'visibility',
        bandsVisibility,
      );
    }
    if (map.getLayer(LAYER_UNCLUSTERED_CARTEL_5G_BANDS)) {
      map.setLayoutProperty(
        LAYER_UNCLUSTERED_CARTEL_5G_BANDS,
        'visibility',
        bandsVisibility,
      );
    }
    if (map.getLayer(LAYER_UNCLUSTERED_MICRO_BANDS)) {
      map.setLayoutProperty(
        LAYER_UNCLUSTERED_MICRO_BANDS,
        'visibility',
        bandsVisibility,
      );
    }
  }, [effectiveShowBandsOnMap]);

  // Sincronización inmediata en GPU de visibilidad, filtros (solo Backhaul vs coincidente) y bordes de halo de UNICO 5G, 5G Redes Muy Rurales y UNICO 5G Backhaul
  useEffect(() => {
    highlightUnicoDeclaredRef.current = effectiveHighlightUnicoDeclared;
    highlightRmrDeclaredRef.current = effectiveHighlightRmrDeclared;
    highlightBackhaulRef.current = effectiveHighlightBackhaul;
    const map = mapRef.current;
    if (!map) {
      return;
    }
    syncDeclaredHighlightLayers(
      map,
      effectiveHighlightUnicoDeclared,
      effectiveHighlightRmrDeclared,
      effectiveHighlightBackhaul,
    );
  }, [
    effectiveHighlightUnicoDeclared,
    effectiveHighlightRmrDeclared,
    effectiveHighlightBackhaul,
  ]);

  // Sincronización inmediata en GPU de la capa de puntos con coordenadas oficiales exactas UNICO 5G y modo FALTAN
  useEffect(() => {
    showUnicoProjectsRef.current = effectiveShowUnicoProjects;
    showUnicoMissingProjectsRef.current = effectiveShowUnicoMissingProjects;
    const map = mapRef.current;
    if (!map) {
      return;
    }
    const layerStyle = resolveUnicoProjectsLayerStyle(
      effectiveShowUnicoProjects,
      effectiveShowUnicoMissingProjects,
    );
    if (layerStyle.visible && styleLoadedRef.current) {
      registerAllUnicoProjectSprites(map);
      if (layerStyle.mode === 'all-highlight-missing') {
        registerAllUnicoProjectPendingSprites(map);
      }
    }
    syncProjectCoordLayer(map, LAYER_UNICO_PROJECTS, layerStyle);
    if (
      (!layerStyle.visible || layerStyle.mode === 'only-missing') &&
      pinnedCoordProgramRef.current === 'unico'
    ) {
      clearPinnedUnicoPopup();
    }
  }, [
    effectiveShowUnicoProjects,
    effectiveShowUnicoMissingProjects,
    clearPinnedUnicoPopup,
  ]);

  // Sincronización inmediata en GPU de la capa de puntos con coordenadas oficiales exactas 5G Redes Muy Rurales y modo FALTAN
  useEffect(() => {
    showRmrProjectsRef.current = effectiveShowRmrProjects;
    showRmrMissingProjectsRef.current = effectiveShowRmrMissingProjects;
    const map = mapRef.current;
    if (!map) {
      return;
    }
    const layerStyle = resolveRmrProjectsLayerStyle(
      effectiveShowRmrProjects,
      effectiveShowRmrMissingProjects,
    );
    if (layerStyle.visible && styleLoadedRef.current) {
      registerAllRmrProjectSprites(map);
      if (layerStyle.mode === 'all-highlight-missing') {
        registerAllRmrProjectPendingSprites(map);
      }
    }
    syncProjectCoordLayer(map, LAYER_RMR_PROJECTS, layerStyle);
    if (
      (!layerStyle.visible || layerStyle.mode === 'only-missing') &&
      pinnedCoordProgramRef.current === 'rmr'
    ) {
      clearPinnedUnicoPopup();
    }
  }, [
    effectiveShowRmrProjects,
    effectiveShowRmrMissingProjects,
    clearPinnedUnicoPopup,
  ]);

  // Sincronización inmediata en GPU de la capa de pines con ubicaciones oficiales de UNICO 5G Backhaul y modo FALTAN
  useEffect(() => {
    showBackhaulProjectsRef.current = effectiveShowBackhaulProjects;
    showBackhaulMissingProjectsRef.current =
      effectiveShowBackhaulMissingProjects;
    const map = mapRef.current;
    if (!map) {
      return;
    }
    const layerStyle = resolveBackhaulLayerStyle(
      effectiveShowBackhaulProjects,
      effectiveShowBackhaulMissingProjects,
    );
    if (layerStyle.visible && styleLoadedRef.current) {
      registerAllBackhaulProjectSprites(map);
      if (layerStyle.mode === 'all-highlight-missing') {
        registerAllBackhaulProjectPendingSprites(map);
      }
    }
    syncProjectCoordLayer(map, UNICO_BACKHAUL_LAYER_ID, layerStyle);
    if (
      (!layerStyle.visible || layerStyle.mode === 'only-missing') &&
      pinnedCoordProgramRef.current === 'backhaul'
    ) {
      clearPinnedUnicoPopup();
    }
  }, [
    effectiveShowBackhaulProjects,
    effectiveShowBackhaulMissingProjects,
    clearPinnedUnicoPopup,
  ]);

  // Permitir cerrar un popup abierto de coordenada UNICO 5G, 5G Redes Muy Rurales o UNICO Backhaul pulsando Escape
  useEffect(() => {
    if (
      !effectiveShowUnicoLayer &&
      !effectiveShowRmrLayer &&
      !effectiveShowBackhaulLayer
    ) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        pinnedUnicoPopupRef.current
      ) {
        clearPinnedUnicoPopup();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    effectiveShowUnicoLayer,
    effectiveShowRmrLayer,
    effectiveShowBackhaulProjects,
    clearPinnedUnicoPopup,
  ]);

  // Sincronización inmediata en GPU al cambiar el nivel de agrupación en clústeres ('none' | 'normal' | 'high' | 'max')
  useEffect(() => {
    clusteringLevelRef.current = effectiveClusteringLevel;
    const map = mapRef.current;
    if (!map) {
      return;
    }
    const clusterOptions = buildSourceClusterOptions(effectiveClusteringLevel);
    const source = map.getSource(ANTENAS_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    if (source && typeof source.setClusterOptions === 'function') {
      void source.setClusterOptions(clusterOptions).catch(() => {
        // Ignorar si el estilo cambia durante la actualización del worker
      });
    }
    syncClusteringVisualLayers(map, !clusterOptions.cluster);
  }, [effectiveClusteringLevel]);

  // Permitir cancelar o limpiar la medición de 2 puntos pulsando la tecla Escape
  useEffect(() => {
    if (!effectiveMeasureModeActive && effectiveMeasurePoints.length === 0) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      if (effectiveMeasurePoints.length > 0) {
        handleMeasurePointsChange([]);
      }
      if (effectiveMeasureModeActive) {
        handleToggleMeasureMode();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    effectiveMeasureModeActive,
    effectiveMeasurePoints.length,
    handleMeasurePointsChange,
    handleToggleMeasureMode,
  ]);

  // Registro idempotente de fuentes y capas tras carga inicial o cambio de estilo OpenFreeMap
  const ensureCustomSourcesAndLayers = useCallback((map: maplibregl.Map) => {
    if (!styleLoadedRef.current) {
      return;
    }

    const isDark = isDarkStyleRef.current;
    const clusterOptions = buildSourceClusterOptions(
      clusteringLevelRef.current,
    );
    const disableClusteringActive = !clusterOptions.cluster;
    const highlightUnicoActive = highlightUnicoDeclaredRef.current;
    const unicoLayerStyle = resolveUnicoProjectsLayerStyle(
      showUnicoProjectsRef.current,
      showUnicoMissingProjectsRef.current,
    );
    const highlightRmrActive = highlightRmrDeclaredRef.current;
    const rmrLayerStyle = resolveRmrProjectsLayerStyle(
      showRmrProjectsRef.current,
      showRmrMissingProjectsRef.current,
    );
    const highlightBackhaulActive = highlightBackhaulRef.current;
    const backhaulLayerStyle = resolveBackhaulLayerStyle(
      showBackhaulProjectsRef.current,
      showBackhaulMissingProjectsRef.current,
    );

    // Registrar el sprite cuadrado marrón de Carteles 5G y los sprites multicolor (Macro y Micro) activos en el atlas WebGL
    registerCartel5gSprite(map);
    const activeIconKeys = multiIconKeysRef.current;
    for (let i = 0; i < activeIconKeys.length; i++) {
      const iconKey = activeIconKeys[i];
      if (iconKey.startsWith(MICRO_MULTI_ICON_KEY_PREFIX)) {
        registerMicroMultiOperatorSprite(map, iconKey);
      } else {
        registerMultiOperatorSprite(map, iconKey);
      }
    }
    if (unicoLayerStyle.visible) {
      registerAllUnicoProjectSprites(map);
      if (unicoLayerStyle.mode === 'all-highlight-missing') {
        registerAllUnicoProjectPendingSprites(map);
      }
    }
    if (rmrLayerStyle.visible) {
      registerAllRmrProjectSprites(map);
      if (rmrLayerStyle.mode === 'all-highlight-missing') {
        registerAllRmrProjectPendingSprites(map);
      }
    }
    if (backhaulLayerStyle.visible) {
      registerAllBackhaulProjectSprites(map);
      if (backhaulLayerStyle.mode === 'all-highlight-missing') {
        registerAllBackhaulProjectPendingSprites(map);
      }
    }

    // 1. Fuente principal clusterizada con suma exacta de estaciones integradas (`stationSum`)
    if (!map.getSource(ANTENAS_SOURCE_ID)) {
      const deferInitialUpload = shouldDeferInitialAntenasUpload();
      const initialData = deferInitialUpload
        ? EMPTY_ANTENAS_GEOJSON
        : antenasGeoJsonRef.current;
      map.addSource(ANTENAS_SOURCE_ID, {
        type: 'geojson',
        data: initialData,
        cluster: clusterOptions.cluster,
        clusterMaxZoom: clusterOptions.clusterMaxZoom,
        clusterRadius: clusterOptions.clusterRadius,
        clusterProperties: {
          stationSum: ['+', ['get', 'stationCount']],
        },
      });
      if (deferInitialUpload) {
        scheduleUnicoCoalesceFallback();
      } else {
        lastAppliedGeoJsonRef.current = initialData;
        if (initialData.features.length > 0) {
          hasAppliedInitialAntenasRef.current = true;
        }
      }
    }

    // Resaltado amarillo para antenas enlazadas con UNICO 5G Backhaul (≤ 500 m, Telefónica y Orange+Totem):
    // - Sin coincidencia con otro resaltado activo (UNICO 5G / RMR): mismo tamaño que UNICO 5G, en amarillo.
    // - Con coincidencia: aro amarillo opaco grueso pegado directamente al aro interno verde (sin halo transparente intermedio).
    const backhaulStandaloneFilter = buildBackhaulStandaloneFilter(
      highlightUnicoActive,
      highlightRmrActive,
    );
    const backhaulCoincidentFilter = buildBackhaulCoincidentFilter(
      highlightUnicoActive,
      highlightRmrActive,
    );
    const backhaulCoincidentVisible =
      highlightBackhaulActive && (highlightUnicoActive || highlightRmrActive);
    const unicoHaloFilter = buildDeclaredHaloFilter(
      UNICO_DECLARED_FILTER,
      highlightBackhaulActive,
    );
    const rmrHaloFilter = buildDeclaredHaloFilter(
      RMR_DECLARED_FILTER,
      highlightBackhaulActive,
    );

    if (!map.getLayer(LAYER_BACKHAUL_DECLARED_HALO)) {
      map.addLayer({
        id: LAYER_BACKHAUL_DECLARED_HALO,
        type: 'circle',
        source: ANTENAS_SOURCE_ID,
        filter: backhaulStandaloneFilter,
        layout: {
          visibility: highlightBackhaulActive ? 'visible' : 'none',
        },
        paint: {
          'circle-color': isDark ? '#FFFF00' : '#FFEE00',
          'circle-opacity': isDark ? 0.38 : 0.36,
          'circle-radius': buildUnicoHaloRadiusExpr(disableClusteringActive),
          'circle-pitch-scale': 'viewport',
          'circle-stroke-width': buildUnicoHaloStrokeWidthExpr(
            disableClusteringActive,
          ),
          'circle-stroke-color': isDark ? '#FFFF00' : '#FFE600',
        },
      });
    }

    if (!map.getLayer(LAYER_BACKHAUL_DECLARED_RING)) {
      map.addLayer({
        id: LAYER_BACKHAUL_DECLARED_RING,
        type: 'circle',
        source: ANTENAS_SOURCE_ID,
        filter: backhaulStandaloneFilter,
        layout: {
          visibility: highlightBackhaulActive ? 'visible' : 'none',
        },
        paint: {
          'circle-color': isDark ? '#FFFF00' : '#FFEE00',
          'circle-radius': buildUnicoRingRadiusExpr(disableClusteringActive),
          'circle-pitch-scale': 'viewport',
          'circle-stroke-width': buildUnicoRingStrokeWidthExpr(
            disableClusteringActive,
          ),
          'circle-stroke-color': isDark ? '#FFFF00' : '#FFEE00',
        },
      });
    }

    if (!map.getLayer(LAYER_BACKHAUL_DECLARED_COINCIDENT_RING)) {
      map.addLayer({
        id: LAYER_BACKHAUL_DECLARED_COINCIDENT_RING,
        type: 'circle',
        source: ANTENAS_SOURCE_ID,
        filter: backhaulCoincidentFilter,
        layout: {
          visibility: backhaulCoincidentVisible ? 'visible' : 'none',
        },
        paint: {
          'circle-color': isDark ? '#FFFF00' : '#FFEE00',
          'circle-opacity': 1,
          'circle-radius': buildBackhaulCoincidentRingRadiusExpr(
            disableClusteringActive,
          ),
          'circle-pitch-scale': 'viewport',
          'circle-stroke-width': buildBackhaulCoincidentRingStrokeWidthExpr(
            disableClusteringActive,
          ),
          'circle-stroke-color': isDark ? '#FFFF00' : '#FFEE00',
          'circle-stroke-opacity': 1,
        },
      });
    }

    // Resaltado concéntrico esmeralda (halo + aro verde relleno desde el borde de la antena)
    // bajo el marcador para antenas seleccionadas como declaración del programa UNICO 5G
    if (!map.getLayer(LAYER_UNICO_DECLARED_HALO)) {
      map.addLayer({
        id: LAYER_UNICO_DECLARED_HALO,
        type: 'circle',
        source: ANTENAS_SOURCE_ID,
        filter: unicoHaloFilter,
        layout: {
          visibility: highlightUnicoActive ? 'visible' : 'none',
        },
        paint: {
          'circle-color': isDark ? '#22C55E' : '#10B981',
          'circle-opacity': isDark ? 0.28 : 0.24,
          'circle-radius': buildUnicoHaloRadiusExpr(disableClusteringActive),
          'circle-pitch-scale': 'viewport',
          'circle-stroke-width': buildUnicoHaloStrokeWidthExpr(
            disableClusteringActive,
          ),
          'circle-stroke-color': isDark
            ? 'rgba(74, 222, 128, 0.52)'
            : 'rgba(22, 163, 74, 0.48)',
        },
      });
    }

    if (!map.getLayer(LAYER_UNICO_DECLARED_RING)) {
      map.addLayer({
        id: LAYER_UNICO_DECLARED_RING,
        type: 'circle',
        source: ANTENAS_SOURCE_ID,
        filter: UNICO_DECLARED_FILTER,
        layout: {
          visibility: highlightUnicoActive ? 'visible' : 'none',
        },
        paint: {
          'circle-color': isDark ? '#4ADE80' : '#16A34A',
          'circle-radius': buildUnicoRingRadiusExpr(disableClusteringActive),
          'circle-pitch-scale': 'viewport',
          'circle-stroke-width': buildUnicoRingStrokeWidthExpr(
            disableClusteringActive,
          ),
          'circle-stroke-color': isDark ? '#4ADE80' : '#16A34A',
        },
      });
    }

    // Resaltado concéntrico marrón (halo y borde exterior marrón) + aro verde interior relleno
    // desde el borde de la antena para declaraciones de 5G Redes Muy Rurales (sobre UNICO 5G)
    if (!map.getLayer(LAYER_RMR_DECLARED_HALO)) {
      map.addLayer({
        id: LAYER_RMR_DECLARED_HALO,
        type: 'circle',
        source: ANTENAS_SOURCE_ID,
        filter: rmrHaloFilter,
        layout: {
          visibility: highlightRmrActive ? 'visible' : 'none',
        },
        paint: {
          'circle-color': isDark ? '#A1622B' : '#8B4513',
          'circle-opacity': isDark ? 0.38 : 0.34,
          'circle-radius': buildUnicoHaloRadiusExpr(disableClusteringActive),
          'circle-pitch-scale': 'viewport',
          'circle-stroke-width': buildUnicoHaloStrokeWidthExpr(
            disableClusteringActive,
          ),
          'circle-stroke-color': isDark
            ? 'rgba(205, 138, 82, 0.88)'
            : 'rgba(107, 52, 16, 0.82)',
        },
      });
    }

    if (!map.getLayer(LAYER_RMR_DECLARED_RING)) {
      map.addLayer({
        id: LAYER_RMR_DECLARED_RING,
        type: 'circle',
        source: ANTENAS_SOURCE_ID,
        filter: RMR_DECLARED_FILTER,
        layout: {
          visibility: highlightRmrActive ? 'visible' : 'none',
        },
        paint: {
          'circle-color': isDark ? '#4ADE80' : '#16A34A',
          'circle-radius': buildUnicoRingRadiusExpr(disableClusteringActive),
          'circle-pitch-scale': 'viewport',
          'circle-stroke-width': buildUnicoRingStrokeWidthExpr(
            disableClusteringActive,
          ),
          'circle-stroke-color': isDark ? '#4ADE80' : '#16A34A',
        },
      });
    }

    if (!map.getLayer(LAYER_UNCLUSTERED)) {
      map.addLayer({
        id: LAYER_UNCLUSTERED,
        type: 'circle',
        source: ANTENAS_SOURCE_ID,
        filter: [
          'all',
          ['!', ['has', 'point_count']],
          ['==', ['get', 'isMultiOp'], false],
          ['!=', ['get', 'isCartel5g'], true],
          ['!=', ['get', 'isMicro'], true],
        ],
        paint: {
          'circle-color': [
            'match',
            ['get', 'op'],
            'movistar',
            OPERATOR_META.movistar.color,
            'orange',
            OPERATOR_META.orange.color,
            'vodafone',
            OPERATOR_META.vodafone.color,
            'digi',
            OPERATOR_META.digi.color,
            OPERATOR_META.otros.color,
          ],
          'circle-radius': buildUnclusteredCircleRadiusExpr(
            disableClusteringActive,
          ),
          'circle-pitch-scale': 'viewport',
          'circle-stroke-width': buildUnclusteredCircleStrokeWidthExpr(
            disableClusteringActive,
          ),
          'circle-stroke-color': ANTENNA_BORDER_COLOR,
        },
      });
    }
    if (map.getLayer(LAYER_UNCLUSTERED)) {
      map.setPaintProperty(
        LAYER_UNCLUSTERED,
        'circle-stroke-color',
        buildUnclusteredStrokeColorExpr(cemeteryModeRef.current, isDark),
      );
    }

    if (!map.getLayer(LAYER_UNCLUSTERED_MULTI)) {
      map.addLayer({
        id: LAYER_UNCLUSTERED_MULTI,
        type: 'symbol',
        source: ANTENAS_SOURCE_ID,
        filter: [
          'all',
          ['!', ['has', 'point_count']],
          ['==', ['get', 'isMultiOp'], true],
          ['!=', ['get', 'isMicro'], true],
        ],
        layout: {
          'icon-image': ['get', 'iconKey'],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'icon-size': buildUnclusteredMultiIconSizeExpr(
            disableClusteringActive,
          ),
        },
      });
    }

    // "Carteles 5G" de Telefónica (small cells exclusivas N78+B3 o N78+B7): cuadrado 0.5× respecto
    // a una antena normal con bordeado marrón reforzado, dibujado por encima de las antenas circulares
    // para seguir visible y clicable incluso cuando coincide en la misma coordenada exacta.
    if (!map.getLayer(LAYER_UNCLUSTERED_CARTEL_5G)) {
      map.addLayer({
        id: LAYER_UNCLUSTERED_CARTEL_5G,
        type: 'symbol',
        source: ANTENAS_SOURCE_ID,
        filter: [
          'all',
          ['!', ['has', 'point_count']],
          ['==', ['get', 'isCartel5g'], true],
        ],
        layout: {
          'icon-image': CARTEL_5G_ICON_KEY,
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'icon-size': buildUnclusteredSmallCellIconSizeExpr(
            disableClusteringActive,
          ),
        },
      });
    }

    // Antenas "Micro" de 1 operadora: círculo 0.9× del tamaño Micro previo
    // (5.39625 px relleno + 1.21875 px borde negro oscuro #0F172A, 50% más fino), dibujado sobre macros y Carteles 5G
    // para mantenerse visible y clicable incluso si co-localiza.
    if (!map.getLayer(LAYER_UNCLUSTERED_MICRO)) {
      map.addLayer({
        id: LAYER_UNCLUSTERED_MICRO,
        type: 'circle',
        source: ANTENAS_SOURCE_ID,
        filter: [
          'all',
          ['!', ['has', 'point_count']],
          ['==', ['get', 'isMicro'], true],
          ['==', ['get', 'isMultiOp'], false],
        ],
        paint: {
          'circle-color': [
            'match',
            ['get', 'op'],
            'movistar',
            OPERATOR_META.movistar.color,
            'orange',
            OPERATOR_META.orange.color,
            'vodafone',
            OPERATOR_META.vodafone.color,
            'digi',
            OPERATOR_META.digi.color,
            OPERATOR_META.otros.color,
          ],
          'circle-radius': buildUnclusteredMicroCircleRadiusExpr(
            disableClusteringActive,
          ),
          'circle-pitch-scale': 'viewport',
          'circle-stroke-width': buildUnclusteredMicroCircleStrokeWidthExpr(
            disableClusteringActive,
          ),
          'circle-stroke-color': MICRO_BORDER_COLOR,
        },
      });
    }

    // Antenas "Micro" multioperador (< 18 m entre distintas operadoras Micro): sprite 64×64 px @ 4×
    // con sectores iguales, separadores radiales amarillos #FACC15 y borde exterior fino en negro oscuro #0F172A.
    if (!map.getLayer(LAYER_UNCLUSTERED_MICRO_MULTI)) {
      map.addLayer({
        id: LAYER_UNCLUSTERED_MICRO_MULTI,
        type: 'symbol',
        source: ANTENAS_SOURCE_ID,
        filter: [
          'all',
          ['!', ['has', 'point_count']],
          ['==', ['get', 'isMicro'], true],
          ['==', ['get', 'isMultiOp'], true],
        ],
        layout: {
          'icon-image': ['get', 'iconKey'],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'icon-size': buildUnclusteredSmallCellIconSizeExpr(
            disableClusteringActive,
          ),
        },
      });
    }

    // Capa independiente con las 9.291 coordenadas oficiales exactas de los proyectos UNICO 5G
    // (sin clustering, sobre los marcadores de antenas para garantizar visibilidad incluso cuando coinciden a <= 10 m)
    if (!map.getSource(UNICO_PROJECTS_SOURCE_ID)) {
      map.addSource(UNICO_PROJECTS_SOURCE_ID, {
        type: 'geojson',
        data: unicoProjectsGeoJsonRef.current,
        cluster: false,
      });
      lastAppliedUnicoGeoJsonRef.current = unicoProjectsGeoJsonRef.current;
    }

    if (!map.getLayer(LAYER_UNICO_PROJECTS)) {
      const unicoLayerSpec: maplibregl.SymbolLayerSpecification = {
        id: LAYER_UNICO_PROJECTS,
        type: 'symbol',
        source: UNICO_PROJECTS_SOURCE_ID,
        layout: {
          visibility: unicoLayerStyle.visible ? 'visible' : 'none',
          'icon-image': unicoLayerStyle.iconImage,
          'icon-anchor': UNICO_PROJECT_ICON_ANCHOR,
          'icon-offset': [
            UNICO_PROJECT_ICON_OFFSET[0],
            UNICO_PROJECT_ICON_OFFSET[1],
          ],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'icon-size': unicoLayerStyle.iconSize,
          'symbol-sort-key': unicoLayerStyle.symbolSortKey,
        },
        paint: {
          'icon-opacity': unicoLayerStyle.iconOpacity,
        },
      };
      if (unicoLayerStyle.filter) {
        unicoLayerSpec.filter = unicoLayerStyle.filter;
      }
      map.addLayer(unicoLayerSpec);
    }

    // Capa independiente con las coordenadas oficiales exactas de los proyectos 5G Redes Muy Rurales
    // (sin clustering, dibujada sobre UNICO 5G y antenas para garantizar máxima visibilidad y prioridad)
    if (!map.getSource(RMR_PROJECTS_SOURCE_ID)) {
      map.addSource(RMR_PROJECTS_SOURCE_ID, {
        type: 'geojson',
        data: rmrProjectsGeoJsonRef.current,
        cluster: false,
      });
      lastAppliedRmrGeoJsonRef.current = rmrProjectsGeoJsonRef.current;
    }

    if (!map.getLayer(LAYER_RMR_PROJECTS)) {
      const rmrLayerSpec: maplibregl.SymbolLayerSpecification = {
        id: LAYER_RMR_PROJECTS,
        type: 'symbol',
        source: RMR_PROJECTS_SOURCE_ID,
        layout: {
          visibility: rmrLayerStyle.visible ? 'visible' : 'none',
          'icon-image': rmrLayerStyle.iconImage,
          'icon-anchor': RMR_PROJECT_ICON_ANCHOR,
          'icon-offset': [
            RMR_PROJECT_ICON_OFFSET[0],
            RMR_PROJECT_ICON_OFFSET[1],
          ],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'icon-size': rmrLayerStyle.iconSize,
          'symbol-sort-key': rmrLayerStyle.symbolSortKey,
        },
        paint: {
          'icon-opacity': rmrLayerStyle.iconOpacity,
        },
      };
      if (rmrLayerStyle.filter) {
        rmrLayerSpec.filter = rmrLayerStyle.filter;
      }
      map.addLayer(rmrLayerSpec);
    }

    // Capa independiente con las 8.156 ubicaciones oficiales de UNICO 5G Backhaul (fibra óptica)
    if (!map.getSource(UNICO_BACKHAUL_SOURCE_ID)) {
      map.addSource(UNICO_BACKHAUL_SOURCE_ID, {
        type: 'geojson',
        data: backhaulProjectsGeoJsonRef.current,
        cluster: false,
      });
      lastAppliedBackhaulGeoJsonRef.current = backhaulProjectsGeoJsonRef.current;
    }

    if (!map.getLayer(UNICO_BACKHAUL_LAYER_ID)) {
      const backhaulLayerSpec: maplibregl.SymbolLayerSpecification = {
        id: UNICO_BACKHAUL_LAYER_ID,
        type: 'symbol',
        source: UNICO_BACKHAUL_SOURCE_ID,
        layout: {
          visibility: backhaulLayerStyle.visible ? 'visible' : 'none',
          'icon-image': backhaulLayerStyle.iconImage,
          'icon-anchor': UNICO_BACKHAUL_ICON_ANCHOR,
          'icon-offset': [
            UNICO_BACKHAUL_ICON_OFFSET[0],
            UNICO_BACKHAUL_ICON_OFFSET[1],
          ],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'icon-size': backhaulLayerStyle.iconSize,
          'symbol-sort-key': backhaulLayerStyle.symbolSortKey,
        },
        paint: {
          'icon-opacity': backhaulLayerStyle.iconOpacity,
        },
      };
      if (backhaulLayerStyle.filter) {
        backhaulLayerSpec.filter = backhaulLayerStyle.filter;
      }
      map.addLayer(backhaulLayerSpec);
    }

    // Clústeres de antenas por encima de los puntos sin agrupar para mantener 100% legibles sus contadores al alejar
    const clusterCountExpr = buildClusterExactCountExpr();

    if (!map.getLayer(LAYER_CLUSTERS)) {
      map.addLayer({
        id: LAYER_CLUSTERS,
        type: 'circle',
        source: ANTENAS_SOURCE_ID,
        filter: ['has', 'point_count'],
        layout: {
          visibility: disableClusteringActive ? 'none' : 'visible',
        },
        paint: {
          'circle-color': [
            'step',
            clusterCountExpr,
            '#0284C7',
            50,
            '#0369A1',
            250,
            '#0F4C81',
            1000,
            '#1E293B',
            5000,
            '#0F172A',
          ],
          'circle-radius': buildClusterCircleRadiusExpr(),
          'circle-stroke-width': 0,
        },
      });
    }

    if (!map.getLayer(LAYER_CLUSTER_COUNT)) {
      map.addLayer({
        id: LAYER_CLUSTER_COUNT,
        type: 'symbol',
        source: ANTENAS_SOURCE_ID,
        filter: ['has', 'point_count'],
        layout: {
          visibility: disableClusteringActive ? 'none' : 'visible',
          'text-field': buildClusterCountTextFieldExpr(),
          'text-font': ['Noto Sans Regular'],
          'text-size': buildClusterCountTextSizeExpr(),
          'text-allow-overlap': true,
          'text-ignore-placement': true,
        },
        paint: {
          'text-color': '#FFFFFF',
        },
      });
    }

    const selectedFilter = buildSelectedFilter(selectedAntennaRef.current?.id);

    if (!map.getLayer(LAYER_SELECTED_HALO)) {
      map.addLayer({
        id: LAYER_SELECTED_HALO,
        type: 'circle',
        source: ANTENAS_SOURCE_ID,
        filter: selectedFilter,
        paint: {
          'circle-radius': [
            'interpolate',
            ['linear'],
            ['zoom'],
            0,
            13,
            6,
            17,
            12,
            22.5,
            17,
            29,
          ],
          'circle-color': '#0EA5E9',
          'circle-opacity': 0.22,
          'circle-stroke-width': 1.5,
          'circle-stroke-color': 'rgba(14, 165, 233, 0.6)',
        },
      });
    }

    if (!map.getLayer(LAYER_SELECTED_RING)) {
      map.addLayer({
        id: LAYER_SELECTED_RING,
        type: 'circle',
        source: ANTENAS_SOURCE_ID,
        filter: selectedFilter,
        paint: {
          'circle-radius': [
            'interpolate',
            ['linear'],
            ['zoom'],
            0,
            8.5,
            6,
            11.5,
            12,
            14.5,
            17,
            20,
          ],
          'circle-color': 'rgba(14, 165, 233, 0.06)',
          'circle-stroke-width': 3,
          'circle-stroke-color': isDark ? '#38BDF8' : '#0F172A',
        },
      });
    }

    // Tarjetas de bandas: orden Z de abajo a arriba Micro -> Cartel 5G -> antena normal,
    // para que en caso de solape prevalezca la tarjeta de la antena normal, después la del
    // Cartel 5G y por último la de la Micro (cada capa conserva el orden viewport-y interno)
    if (!map.getLayer(LAYER_UNCLUSTERED_MICRO_BANDS)) {
      map.addLayer({
        id: LAYER_UNCLUSTERED_MICRO_BANDS,
        type: 'symbol',
        source: ANTENAS_SOURCE_ID,
        filter: [
          'all',
          ['!', ['has', 'point_count']],
          ['==', ['get', 'isMicro'], true],
          ['!=', ['get', 'bandCardKey'], ''],
        ],
        layout: {
          visibility: showBandsOnMapRef.current ? 'visible' : 'none',
          'icon-image': ['get', 'bandCardKey'],
          'icon-anchor': 'top',
          'icon-offset': [
            'interpolate',
            ['linear'],
            ['zoom'],
            5,
            ['literal', [0, 5.5]],
            11,
            ['literal', [0, 8.5]],
            14,
            ['literal', [0, 11]],
            17,
            ['literal', [0, 14]],
          ],
          'icon-size': [
            'interpolate',
            ['linear'],
            ['zoom'],
            6,
            0.4212,
            12,
            0.486,
            15,
            0.54,
          ],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      });
    }

    if (!map.getLayer(LAYER_UNCLUSTERED_CARTEL_5G_BANDS)) {
      map.addLayer({
        id: LAYER_UNCLUSTERED_CARTEL_5G_BANDS,
        type: 'symbol',
        source: ANTENAS_SOURCE_ID,
        filter: [
          'all',
          ['!', ['has', 'point_count']],
          ['!=', ['get', 'isMicro'], true],
          ['==', ['get', 'isCartel5g'], true],
          ['!=', ['get', 'bandCardKey'], ''],
        ],
        layout: {
          visibility: showBandsOnMapRef.current ? 'visible' : 'none',
          'icon-image': ['get', 'bandCardKey'],
          'icon-anchor': 'top',
          'icon-offset': [
            'interpolate',
            ['linear'],
            ['zoom'],
            5,
            ['literal', [0, 4]],
            11,
            ['literal', [0, 6.25]],
            14,
            ['literal', [0, 8.125]],
            17,
            ['literal', [0, 10.625]],
          ],
          'icon-size': [
            'interpolate',
            ['linear'],
            ['zoom'],
            6,
            0.624,
            12,
            0.72,
            15,
            0.8,
          ],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      });
    }

    if (!map.getLayer(LAYER_UNCLUSTERED_BANDS)) {
      map.addLayer({
        id: LAYER_UNCLUSTERED_BANDS,
        type: 'symbol',
        source: ANTENAS_SOURCE_ID,
        filter: [
          'all',
          ['!', ['has', 'point_count']],
          ['!=', ['get', 'isMicro'], true],
          ['!=', ['get', 'isCartel5g'], true],
          ['!=', ['get', 'bandCardKey'], ''],
        ],
        layout: {
          visibility: showBandsOnMapRef.current ? 'visible' : 'none',
          'icon-image': ['get', 'bandCardKey'],
          'icon-anchor': 'top',
          'icon-offset': [
            'interpolate',
            ['linear'],
            ['zoom'],
            5,
            ['literal', [0, 7]],
            11,
            ['literal', [0, 10.5]],
            14,
            ['literal', [0, 13.5]],
            17,
            ['literal', [0, 17]],
          ],
          'icon-size': [
            'interpolate',
            ['linear'],
            ['zoom'],
            6,
            0.624,
            12,
            0.72,
            15,
            0.8,
          ],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      });
    }

    // 1b. Resaltado de antena (temporal 10 s por buscador de código o permanente por pulsación prolongada)
    // Fuente independiente sin clustering para mantenerse visible y alineada a cualquier zoom o cambio de estilo
    if (!map.getSource(CODE_HIGHLIGHT_SOURCE_ID)) {
      map.addSource(CODE_HIGHLIGHT_SOURCE_ID, {
        type: 'geojson',
        data: codeHighlightGeoJsonRef.current,
        cluster: false,
      });
    }

    if (!map.getLayer(LAYER_CODE_HIGHLIGHT_PULSE)) {
      map.addLayer({
        id: LAYER_CODE_HIGHLIGHT_PULSE,
        type: 'circle',
        source: CODE_HIGHLIGHT_SOURCE_ID,
        paint: {
          'circle-radius': 22,
          'circle-color': isDark ? '#FDE047' : '#FACC15',
          'circle-opacity': 0.18,
          'circle-stroke-width': 2.6,
          'circle-stroke-color': isDark ? '#FDE047' : '#D97706',
          'circle-stroke-opacity': 0.85,
          'circle-pitch-scale': 'viewport',
        },
      });
    }

    if (!map.getLayer(LAYER_CODE_HIGHLIGHT_PULSE_SECONDARY)) {
      map.addLayer({
        id: LAYER_CODE_HIGHLIGHT_PULSE_SECONDARY,
        type: 'circle',
        source: CODE_HIGHLIGHT_SOURCE_ID,
        paint: {
          'circle-radius': 34,
          'circle-color': isDark ? '#FDE047' : '#FACC15',
          'circle-opacity': 0.1,
          'circle-stroke-width': 2,
          'circle-stroke-color': isDark ? '#FACC15' : '#EA580C',
          'circle-stroke-opacity': 0.55,
          'circle-pitch-scale': 'viewport',
        },
      });
    }

    if (!map.getLayer(LAYER_CODE_HIGHLIGHT_LABEL)) {
      map.addLayer({
        id: LAYER_CODE_HIGHLIGHT_LABEL,
        type: 'symbol',
        source: CODE_HIGHLIGHT_SOURCE_ID,
        layout: {
          'text-field': ['get', 'label'],
          'text-font': ['Noto Sans Regular'],
          'text-size': 12.5,
          'text-anchor': 'bottom',
          'text-offset': [0, -2.35],
          'text-allow-overlap': true,
          'text-ignore-placement': true,
        },
        paint: {
          'text-color': '#FEF08A',
          'text-halo-color': '#0F172A',
          'text-halo-width': 2.6,
          'text-opacity': 1,
        },
      });
    }

    // 2. Capas de la regla de distancia multi-punto (Puntos 1..10, tramos y total), aisladas en try/catch
    try {
      if (!map.getSource(MEASURE_SOURCE_ID)) {
        map.addSource(MEASURE_SOURCE_ID, {
          type: 'geojson',
          data: measureGeoJsonRef.current,
        });
      }

      if (!map.getLayer(LAYER_MEASURE_CASING)) {
        map.addLayer({
          id: LAYER_MEASURE_CASING,
          type: 'line',
          source: MEASURE_SOURCE_ID,
          filter: ['==', ['get', 'kind'], 'measure-line'],
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': isDark
              ? 'rgba(2, 6, 23, 0.9)'
              : 'rgba(255, 255, 255, 0.94)',
            'line-width': 5,
          },
        });
      }

      if (!map.getLayer(LAYER_MEASURE_LINE)) {
        map.addLayer({
          id: LAYER_MEASURE_LINE,
          type: 'line',
          source: MEASURE_SOURCE_ID,
          filter: ['==', ['get', 'kind'], 'measure-line'],
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': isDark ? '#C084FC' : '#7C3AED',
            'line-width': 2.6,
            'line-dasharray': [2.2, 1.5],
          },
        });
      }

      if (!map.getLayer(LAYER_MEASURE_POINTS_HALO)) {
        map.addLayer({
          id: LAYER_MEASURE_POINTS_HALO,
          type: 'circle',
          source: MEASURE_SOURCE_ID,
          filter: ['==', ['get', 'kind'], 'measure-point'],
          paint: {
            'circle-radius': 15,
            'circle-color': isDark ? '#C084FC' : '#7C3AED',
            'circle-opacity': 0.24,
          },
        });
      }

      if (!map.getLayer(LAYER_MEASURE_POINTS)) {
        map.addLayer({
          id: LAYER_MEASURE_POINTS,
          type: 'circle',
          source: MEASURE_SOURCE_ID,
          filter: ['==', ['get', 'kind'], 'measure-point'],
          paint: {
            'circle-radius': 9.5,
            'circle-color': isDark ? '#9333EA' : '#7C3AED',
            'circle-stroke-width': 2.5,
            'circle-stroke-color': '#FFFFFF',
          },
        });
      }

      if (!map.getLayer(LAYER_MEASURE_POINT_LABELS)) {
        map.addLayer({
          id: LAYER_MEASURE_POINT_LABELS,
          type: 'symbol',
          source: MEASURE_SOURCE_ID,
          filter: ['==', ['get', 'kind'], 'measure-point'],
          layout: {
            'text-field': ['get', 'pointTag'],
            'text-font': ['Noto Sans Regular'],
            'text-size': 10.5,
            'text-allow-overlap': true,
            'text-ignore-placement': true,
          },
          paint: {
            'text-color': '#FFFFFF',
          },
        });
      }

      if (!map.getLayer(LAYER_MEASURE_DISTANCE_LABEL)) {
        map.addLayer({
          id: LAYER_MEASURE_DISTANCE_LABEL,
          type: 'symbol',
          source: MEASURE_SOURCE_ID,
          filter: ['==', ['get', 'kind'], 'measure-midpoint'],
          layout: {
            'text-field': ['get', 'distanceLabel'],
            'text-font': ['Noto Sans Regular'],
            'text-size': 13,
            'text-offset': [0, -1.15],
            'text-allow-overlap': true,
            'text-ignore-placement': true,
          },
          paint: {
            'text-color': isDark ? '#FAF5FF' : '#3B0764',
            'text-halo-color': isDark ? '#0F172A' : '#FFFFFF',
            'text-halo-width': 2.5,
          },
        });
      }

      if (!map.getLayer(LAYER_MEASURE_TOTAL_LABEL)) {
        map.addLayer({
          id: LAYER_MEASURE_TOTAL_LABEL,
          type: 'symbol',
          source: MEASURE_SOURCE_ID,
          filter: ['==', ['get', 'kind'], 'measure-total'],
          layout: {
            'text-field': ['get', 'distanceLabel'],
            'text-font': ['Noto Sans Regular'],
            'text-size': 12.5,
            'text-offset': [0, 1.45],
            'text-allow-overlap': true,
            'text-ignore-placement': true,
          },
          paint: {
            'text-color': isDark ? '#F3E8FF' : '#4C1D95',
            'text-halo-color': isDark ? '#0F172A' : '#FFFFFF',
            'text-halo-width': 2.5,
          },
        });
      }
    } catch (err) {
      console.warn(
        '[AntenasMap] No se pudieron registrar las capas de medición en el mapa:',
        err,
      );
    }
  }, [shouldDeferInitialAntenasUpload, scheduleUnicoCoalesceFallback]);

  // Inicialización única del lienzo WebGL MapLibre GL
  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const peninsulaPreset = SPAIN_REGION_PRESETS[0];
    const initialStyle = getMapStyleOption(appliedStyleIdRef.current);

    // Si ya existe un objetivo de cámara al montar (ej. enlace profundo `#/?gid=GALR0453B` o salto desde tabla),
    // arrancamos directamente sobre esas coordenadas para que el centro inicial de Península nunca lo pise.
    const initialTarget = flyToTargetRef.current;
    const hasInitialTarget = Boolean(
      initialTarget &&
        Number.isFinite(initialTarget.lat) &&
        Number.isFinite(initialTarget.lon),
    );
    const initialCenter: [number, number] =
      hasInitialTarget && initialTarget
        ? [initialTarget.lon, initialTarget.lat]
        : [peninsulaPreset.lon, peninsulaPreset.lat];
    const initialZoom =
      hasInitialTarget && initialTarget
        ? (initialTarget.zoom ?? 15)
        : peninsulaPreset.zoom;

    if (hasInitialTarget && initialTarget) {
      lastFlyTokenRef.current = initialTarget.token;
    }

    appliedGoogleTransitRef.current = showGoogleTransitRef.current;
    appliedGoogleDarkModeRef.current = googleDarkModeRef.current;

    const map = new maplibregl.Map({
      container,
      style: resolveMapStyleInput(initialStyle, {
        googleTransit: showGoogleTransitRef.current,
        googleDark: googleDarkModeRef.current,
      }),
      center: initialCenter,
      zoom: initialZoom,
      pitch: 0,
      maxPitch: lock3dPitchRef.current ? 0 : 85,
      pitchWithRotate: true,
      minZoom: 0,
      maxZoom: 22,
      anisotropicFilterPitch: 0,
      pixelRatio: computeHighQualityMapPixelRatio(
        typeof window !== 'undefined' ? window.devicePixelRatio : 1,
      ),
      maxCanvasSize: [8192, 8192],
      canvasContextAttributes: {
        antialias: true,
      },
      attributionControl: false,
    });

    map.setMinZoom(0);
    applyPitchLock(map, lock3dPitchRef.current);

    map.addControl(
      new maplibregl.NavigationControl({
        visualizePitch: true,
        showCompass: true,
        showZoom: true,
      }),
      'bottom-right',
    );
    map.addControl(
      new maplibregl.ScaleControl({ maxWidth: 110, unit: 'metric' }),
      'bottom-right',
    );

    mapRef.current = map;

    const resolveMissingStyleImage = (id: string) => {
      if (id === CARTEL_5G_ICON_KEY) {
        registerCartel5gSprite(map);
      } else if (id.startsWith('micro-multi:')) {
        registerMicroMultiOperatorSprite(map, id);
      } else if (resolveMultiOperatorIconSpec(id) !== null) {
        registerMultiOperatorSprite(map, id);
      } else if (isBandCardKey(id)) {
        registerBandCardSprite(map, id);
      } else if (isUnicoProjectSpriteKey(id)) {
        registerUnicoProjectSprite(map, id);
      } else if (isRmrProjectSpriteKey(id)) {
        registerRmrProjectSprite(map, id);
      } else if (isBackhaulProjectSpriteKey(id)) {
        registerBackhaulProjectSprite(map, id);
      }
    };

    map.setMissingStyleImageResolver(resolveMissingStyleImage);

    const handleStyleLoad = () => {
      hasLoadedOnceRef.current = true;
      styleLoadedRef.current = true;
      map.setMinZoom(0);
      applyPitchLock(map, lock3dPitchRef.current);
      ensureCustomSourcesAndLayers(map);
      const bandsVisibility = showBandsOnMapRef.current ? 'visible' : 'none';
      if (map.getLayer(LAYER_UNCLUSTERED_BANDS)) {
        map.setLayoutProperty(
          LAYER_UNCLUSTERED_BANDS,
          'visibility',
          bandsVisibility,
        );
      }
      if (map.getLayer(LAYER_UNCLUSTERED_CARTEL_5G_BANDS)) {
        map.setLayoutProperty(
          LAYER_UNCLUSTERED_CARTEL_5G_BANDS,
          'visibility',
          bandsVisibility,
        );
      }
      if (map.getLayer(LAYER_UNCLUSTERED_MICRO_BANDS)) {
        map.setLayoutProperty(
          LAYER_UNCLUSTERED_MICRO_BANDS,
          'visibility',
          bandsVisibility,
        );
      }
      syncDeclaredHighlightLayers(
        map,
        highlightUnicoDeclaredRef.current,
        highlightRmrDeclaredRef.current,
        highlightBackhaulRef.current,
      );
      const unicoLayerStyle = resolveUnicoProjectsLayerStyle(
        showUnicoProjectsRef.current,
        showUnicoMissingProjectsRef.current,
      );
      if (unicoLayerStyle.visible) {
        registerAllUnicoProjectSprites(map);
        if (unicoLayerStyle.mode === 'all-highlight-missing') {
          registerAllUnicoProjectPendingSprites(map);
        }
      }
      syncProjectCoordLayer(map, LAYER_UNICO_PROJECTS, unicoLayerStyle);
      const unicoSource = map.getSource(UNICO_PROJECTS_SOURCE_ID) as
        | maplibregl.GeoJSONSource
        | undefined;
      if (
        unicoSource &&
        lastAppliedUnicoGeoJsonRef.current !== unicoProjectsGeoJsonRef.current
      ) {
        unicoSource.setData(unicoProjectsGeoJsonRef.current);
        lastAppliedUnicoGeoJsonRef.current = unicoProjectsGeoJsonRef.current;
      }
      const rmrLayerStyle = resolveRmrProjectsLayerStyle(
        showRmrProjectsRef.current,
        showRmrMissingProjectsRef.current,
      );
      if (rmrLayerStyle.visible) {
        registerAllRmrProjectSprites(map);
        if (rmrLayerStyle.mode === 'all-highlight-missing') {
          registerAllRmrProjectPendingSprites(map);
        }
      }
      syncProjectCoordLayer(map, LAYER_RMR_PROJECTS, rmrLayerStyle);
      const rmrSource = map.getSource(RMR_PROJECTS_SOURCE_ID) as
        | maplibregl.GeoJSONSource
        | undefined;
      if (
        rmrSource &&
        lastAppliedRmrGeoJsonRef.current !== rmrProjectsGeoJsonRef.current
      ) {
        rmrSource.setData(rmrProjectsGeoJsonRef.current);
        lastAppliedRmrGeoJsonRef.current = rmrProjectsGeoJsonRef.current;
      }
      const backhaulLayerStyle = resolveBackhaulLayerStyle(
        showBackhaulProjectsRef.current,
        showBackhaulMissingProjectsRef.current,
      );
      if (backhaulLayerStyle.visible) {
        registerAllBackhaulProjectSprites(map);
        if (backhaulLayerStyle.mode === 'all-highlight-missing') {
          registerAllBackhaulProjectPendingSprites(map);
        }
      }
      syncProjectCoordLayer(map, UNICO_BACKHAUL_LAYER_ID, backhaulLayerStyle);
      const backhaulSource = map.getSource(UNICO_BACKHAUL_SOURCE_ID) as
        | maplibregl.GeoJSONSource
        | undefined;
      if (
        backhaulSource &&
        lastAppliedBackhaulGeoJsonRef.current !==
          backhaulProjectsGeoJsonRef.current
      ) {
        backhaulSource.setData(backhaulProjectsGeoJsonRef.current);
        lastAppliedBackhaulGeoJsonRef.current =
          backhaulProjectsGeoJsonRef.current;
      }
      const antSource = map.getSource(ANTENAS_SOURCE_ID) as
        | maplibregl.GeoJSONSource
        | undefined;
      const targetClusterOptions = buildSourceClusterOptions(
        clusteringLevelRef.current,
      );
      if (antSource && typeof antSource.setClusterOptions === 'function') {
        const currentOptions =
          typeof antSource.getClusterOptions === 'function'
            ? antSource.getClusterOptions()
            : undefined;
        if (!hasMatchingClusterOptions(currentOptions, targetClusterOptions)) {
          void antSource.setClusterOptions(targetClusterOptions).catch(() => {
            // Ignorar si el estilo cambia durante la actualización del worker
          });
        }
      }
      syncClusteringVisualLayers(map, !targetClusterOptions.cluster);
      if (
        antSource &&
        !shouldDeferInitialAntenasUpload() &&
        lastAppliedGeoJsonRef.current !== antenasGeoJsonRef.current
      ) {
        antSource.setData(antenasGeoJsonRef.current);
        lastAppliedGeoJsonRef.current = antenasGeoJsonRef.current;
        if (antenasGeoJsonRef.current.features.length > 0) {
          hasAppliedInitialAntenasRef.current = true;
        }
      }
      const highlightSource = map.getSource(CODE_HIGHLIGHT_SOURCE_ID) as
        | maplibregl.GeoJSONSource
        | undefined;
      if (highlightSource) {
        highlightSource.setData(codeHighlightGeoJsonRef.current);
      }
      try {
        const measSource = map.getSource(MEASURE_SOURCE_ID) as
          | maplibregl.GeoJSONSource
          | undefined;
        if (measSource) {
          measSource.setData(measureGeoJsonRef.current);
        }
      } catch (err) {
        console.warn(
          '[AntenasMap] No se pudo actualizar la fuente de medición:',
          err,
        );
      }
    };

    const handleStyleData = () => {
      if (styleLoadedRef.current && !map.getSource(ANTENAS_SOURCE_ID)) {
        ensureCustomSourcesAndLayers(map);
      }
    };

    const getActiveUnclusteredLayers = (): string[] => {
      const layers: string[] = [];
      if (
        showBandsOnMapRef.current &&
        map.getLayer(LAYER_UNCLUSTERED_BANDS)
      ) {
        layers.push(LAYER_UNCLUSTERED_BANDS);
      }
      if (
        showBandsOnMapRef.current &&
        map.getLayer(LAYER_UNCLUSTERED_CARTEL_5G_BANDS)
      ) {
        layers.push(LAYER_UNCLUSTERED_CARTEL_5G_BANDS);
      }
      if (
        showBandsOnMapRef.current &&
        map.getLayer(LAYER_UNCLUSTERED_MICRO_BANDS)
      ) {
        layers.push(LAYER_UNCLUSTERED_MICRO_BANDS);
      }
      if (map.getLayer(LAYER_UNCLUSTERED_MICRO_MULTI)) {
        layers.push(LAYER_UNCLUSTERED_MICRO_MULTI);
      }
      if (map.getLayer(LAYER_UNCLUSTERED_MICRO)) {
        layers.push(LAYER_UNCLUSTERED_MICRO);
      }
      if (map.getLayer(LAYER_UNCLUSTERED_CARTEL_5G)) {
        layers.push(LAYER_UNCLUSTERED_CARTEL_5G);
      }
      if (map.getLayer(LAYER_UNCLUSTERED_MULTI)) {
        layers.push(LAYER_UNCLUSTERED_MULTI);
      }
      if (map.getLayer(LAYER_UNCLUSTERED)) {
        layers.push(LAYER_UNCLUSTERED);
      }
      if (
        highlightRmrDeclaredRef.current &&
        map.getLayer(LAYER_RMR_DECLARED_RING)
      ) {
        layers.push(LAYER_RMR_DECLARED_RING);
      }
      if (
        highlightUnicoDeclaredRef.current &&
        map.getLayer(LAYER_UNICO_DECLARED_RING)
      ) {
        layers.push(LAYER_UNICO_DECLARED_RING);
      }
      if (
        highlightBackhaulRef.current &&
        (highlightUnicoDeclaredRef.current || highlightRmrDeclaredRef.current) &&
        map.getLayer(LAYER_BACKHAUL_DECLARED_COINCIDENT_RING)
      ) {
        layers.push(LAYER_BACKHAUL_DECLARED_COINCIDENT_RING);
      }
      if (
        highlightBackhaulRef.current &&
        map.getLayer(LAYER_BACKHAUL_DECLARED_RING)
      ) {
        layers.push(LAYER_BACKHAUL_DECLARED_RING);
      }
      return layers;
    };

    const getActiveCoordPinLayers = (): string[] => {
      const layers: string[] = [];
      if (
        (showBackhaulProjectsRef.current ||
          showBackhaulMissingProjectsRef.current) &&
        map.getLayer(UNICO_BACKHAUL_LAYER_ID)
      ) {
        layers.push(UNICO_BACKHAUL_LAYER_ID);
      }
      if (
        (showRmrProjectsRef.current || showRmrMissingProjectsRef.current) &&
        map.getLayer(LAYER_RMR_PROJECTS)
      ) {
        layers.push(LAYER_RMR_PROJECTS);
      }
      if (
        (showUnicoProjectsRef.current || showUnicoMissingProjectsRef.current) &&
        map.getLayer(LAYER_UNICO_PROJECTS)
      ) {
        layers.push(LAYER_UNICO_PROJECTS);
      }
      return layers;
    };

    const resolveStationFromFeature = (
      feature: maplibregl.MapGeoJSONFeature,
    ): AntennaRecord | null => {
      const rawProps = feature.properties as
        | Record<string, unknown>
        | undefined;
      const featureId = String(rawProps?.id ?? '');
      if (!featureId) {
        return null;
      }
      return (
        sitesByIdRef.current.get(featureId)?.primary ??
        antenasByIdRef.current.get(featureId) ??
        null
      );
    };

    const resolveSiteMemberIdsFromFeature = (
      feature: maplibregl.MapGeoJSONFeature,
    ): readonly string[] | undefined => {
      const rawProps = feature.properties as Record<string, unknown>;
      const featureId = String(rawProps.id ?? '');
      return sitesByIdRef.current.get(featureId)?.memberIds;
    };

    const coarsePointerMedia =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse)')
        : null;
    let isCoarsePointer = Boolean(coarsePointerMedia?.matches);
    const handleCoarsePointerChange = (event: MediaQueryListEvent) => {
      isCoarsePointer = event.matches;
    };
    coarsePointerMedia?.addEventListener?.('change', handleCoarsePointerChange);

    const queryFeaturesWithTouchFallback = (
      point: maplibregl.Point,
      layers: string[],
      forceTouchPad = false,
    ): maplibregl.MapGeoJSONFeature[] => {
      if (layers.length === 0) {
        return [];
      }
      const exact = map.queryRenderedFeatures(point, { layers });
      if (exact.length > 0) {
        return exact;
      }
      if (
        forceTouchPad ||
        isCoarsePointer ||
        (typeof document !== 'undefined' &&
          document.documentElement.getAttribute('data-view-mode') === 'mobile')
      ) {
        const pad = 10;
        return map.queryRenderedFeatures(
          [
            [point.x - pad, point.y - pad],
            [point.x + pad, point.y + pad],
          ],
          { layers },
        );
      }
      return exact;
    };

    const getActivePermanentHighlightLayers = (): string[] => {
      if (!isPermanentHighlightedAntenna(highlightedAntennaRef.current)) {
        return [];
      }
      const layers: string[] = [];
      if (map.getLayer(LAYER_CODE_HIGHLIGHT_LABEL)) {
        layers.push(LAYER_CODE_HIGHLIGHT_LABEL);
      }
      return layers;
    };

    const isPointOnPermanentHighlight = (
      point: maplibregl.Point,
      forceTouchPad = false,
    ): boolean => {
      const activeHighlight = highlightedAntennaRef.current;
      if (!isPermanentHighlightedAntenna(activeHighlight) || !activeHighlight) {
        return false;
      }
      const highlightLayers = getActivePermanentHighlightLayers();
      if (
        highlightLayers.length > 0 &&
        queryFeaturesWithTouchFallback(point, highlightLayers, forceTouchPad)
          .length > 0
      ) {
        return true;
      }
      const featureCoords =
        codeHighlightGeoJsonRef.current.features[0]?.geometry.coordinates;
      const lon = featureCoords?.[0] ?? activeHighlight.antenna.lon;
      const lat = featureCoords?.[1] ?? activeHighlight.antenna.lat;
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        return false;
      }
      const projected = map.project([lon, lat]);
      const dx = projected.x - point.x;
      const dy = projected.y - point.y;
      const isCoarse =
        forceTouchPad ||
        isCoarsePointer ||
        (typeof document !== 'undefined' &&
          document.documentElement.getAttribute('data-view-mode') === 'mobile');
      const hitRadius = isCoarse ? 26 : 22;
      return dx * dx + dy * dy <= hitRadius * hitRadius;
    };

    type CoordPinHit =
      | { program: 'backhaul'; feature: UnicoBackhaulFeatureProperties }
      | { program: 'rmr'; feature: RmrProjectFeatureProperties }
      | { program: 'unico'; feature: UnicoProjectFeatureProperties };

    type CoordPinGroup =
      | { program: 'backhaul'; projects: UnicoBackhaulFeatureProperties[] }
      | { program: 'rmr'; projects: RmrProjectFeatureProperties[] }
      | { program: 'unico'; projects: UnicoProjectFeatureProperties[] };

    const isCoordPinLayer = (layerId: string): boolean =>
      layerId === UNICO_BACKHAUL_LAYER_ID ||
      layerId === LAYER_RMR_PROJECTS ||
      layerId === LAYER_UNICO_PROJECTS;

    const findPriorityCoordPinHit = (
      hits: readonly maplibregl.MapGeoJSONFeature[],
      point: maplibregl.Point,
    ): CoordPinHit | null => {
      const maxDistSq = 64 * 64;
      const backhaulOnlyMissing =
        !showBackhaulProjectsRef.current &&
        showBackhaulMissingProjectsRef.current;
      const rmrOnlyMissing =
        !showRmrProjectsRef.current && showRmrMissingProjectsRef.current;
      const unicoOnlyMissing =
        !showUnicoProjectsRef.current && showUnicoMissingProjectsRef.current;
      let firstRmrMatch: RmrProjectFeatureProperties | null = null;
      let firstUnicoMatch: UnicoProjectFeatureProperties | null = null;
      for (let i = 0; i < hits.length; i++) {
        const layerId = hits[i].layer.id;
        if (layerId === LAYER_CLUSTERS) {
          if (firstRmrMatch) {
            return { program: 'rmr', feature: firstRmrMatch };
          }
          return firstUnicoMatch
            ? { program: 'unico', feature: firstUnicoMatch }
            : null;
        }
        if (layerId === UNICO_BACKHAUL_LAYER_ID) {
          const parsed = parseBackhaulProjectFeature(hits[i]);
          if (!parsed || (backhaulOnlyMissing && parsed.isMissing !== 1)) {
            continue;
          }
          const projected = map.project([parsed.lon, parsed.lat]);
          const dx = projected.x - point.x;
          const dy = projected.y - point.y;
          if (dx * dx + dy * dy <= maxDistSq) {
            return { program: 'backhaul', feature: parsed };
          }
        } else if (layerId === LAYER_RMR_PROJECTS && !firstRmrMatch) {
          const parsed = parseRmrProjectFeature(hits[i]);
          if (!parsed || (rmrOnlyMissing && parsed.isDeclared)) {
            continue;
          }
          const projected = map.project([parsed.lon, parsed.lat]);
          const dx = projected.x - point.x;
          const dy = projected.y - point.y;
          if (dx * dx + dy * dy <= maxDistSq) {
            firstRmrMatch = parsed;
          }
        } else if (layerId === LAYER_UNICO_PROJECTS && !firstUnicoMatch) {
          const parsed = parseUnicoProjectFeature(hits[i]);
          if (!parsed || (unicoOnlyMissing && parsed.isDeclared)) {
            continue;
          }
          const projected = map.project([parsed.lon, parsed.lat]);
          const dx = projected.x - point.x;
          const dy = projected.y - point.y;
          if (dx * dx + dy * dy <= maxDistSq) {
            firstUnicoMatch = parsed;
          }
        }
      }
      if (firstRmrMatch) {
        return { program: 'rmr', feature: firstRmrMatch };
      }
      return firstUnicoMatch
        ? { program: 'unico', feature: firstUnicoMatch }
        : null;
    };

    const collectCoordPinGroupAtHit = (
      hits: readonly maplibregl.MapGeoJSONFeature[],
      hit: CoordPinHit,
    ): CoordPinGroup => {
      if (hit.program === 'backhaul') {
        const backhaulOnlyMissing =
          !showBackhaulProjectsRef.current &&
          showBackhaulMissingProjectsRef.current;
        return {
          program: 'backhaul',
          projects: collectBackhaulProjectsAtSameCoord(
            hits,
            {
              lat: hit.feature.lat,
              lon: hit.feature.lon,
            },
            backhaulOnlyMissing,
          ),
        };
      }
      if (hit.program === 'rmr') {
        const rmrOnlyMissing =
          !showRmrProjectsRef.current && showRmrMissingProjectsRef.current;
        return {
          program: 'rmr',
          projects: collectRmrProjectsAtSameCoord(
            hits,
            {
              lat: hit.feature.lat,
              lon: hit.feature.lon,
            },
            rmrOnlyMissing,
          ),
        };
      }
      const unicoOnlyMissing =
        !showUnicoProjectsRef.current && showUnicoMissingProjectsRef.current;
      return {
        program: 'unico',
        projects: collectUnicoProjectsAtSameCoord(
          hits,
          {
            lat: hit.feature.lat,
            lon: hit.feature.lon,
          },
          unicoOnlyMissing,
        ),
      };
    };

    const bindCoordPopupInnerControls = (
      popup: maplibregl.Popup,
      program: 'unico' | 'rmr' | 'backhaul',
      coords: { lat: number; lon: number },
      canFocusMatched: boolean,
      matchedAntennaId: string | null,
      matchedAntenna: AntennaRecord | null,
      fallbackStation: AntennaRecord | null,
    ) => {
      const popupEl = popup.getElement();
      if (!popupEl) {
        return;
      }

      const closeBtn = popupEl.querySelector<HTMLButtonElement>(
        '.maplibregl-popup-close-button',
      );
      if (closeBtn) {
        closeBtn.setAttribute('aria-label', 'Cerrar ventana de coordenadas');
        closeBtn.setAttribute('title', 'Cerrar');
      }

      const actionAttr =
        program === 'backhaul'
          ? 'data-backhaul-action'
          : program === 'rmr'
            ? 'data-rmr-action'
            : 'data-unico-action';
      const coordsText = `${coords.lat.toFixed(6)}, ${coords.lon.toFixed(6)}`;
      const copyBtn = popupEl.querySelector<HTMLButtonElement>(
        `[${actionAttr}="copy"]`,
      );
      copyBtn?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        void (async () => {
          try {
            if (!navigator.clipboard?.writeText) {
              return;
            }
            await navigator.clipboard.writeText(coordsText);
            if (!copyBtn.isConnected) {
              return;
            }
            clearUnicoCopyTimer();
            copyBtn.textContent = '¡Copiado!';
            copyBtn.classList.add('is-copied');
            unicoCopyResetTimerRef.current = window.setTimeout(() => {
              unicoCopyResetTimerRef.current = null;
              if (copyBtn.isConnected) {
                copyBtn.textContent = 'Copiar coords';
                copyBtn.classList.remove('is-copied');
              }
            }, 1800);
          } catch {
            // Ignorar si el portapapeles está restringido
          }
        })();
      });

      const focusMatchedBtn = popupEl.querySelector<HTMLButtonElement>(
        `[${actionAttr}="focus-matched"]`,
      );
      if (focusMatchedBtn && canFocusMatched) {
        const targetId = matchedAntennaId;
        const targetAnt = matchedAntenna;
        focusMatchedBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          clearPinnedUnicoPopup();
          const focusCallback =
            program === 'backhaul'
              ? onFocusBackhaulMatchedAntennaRef.current
              : program === 'rmr'
                ? onFocusRmrMatchedAntennaRef.current
                : onFocusUnicoMatchedAntennaRef.current;
          if (targetId && focusCallback) {
            focusCallback(targetId);
          } else if (targetAnt) {
            onSelectAntennaRef.current(targetAnt);
          }
        });
      }

      const focusFallbackBtn = popupEl.querySelector<HTMLButtonElement>(
        `[${actionAttr}="focus-fallback"]`,
      );
      if (focusFallbackBtn && fallbackStation) {
        const targetAnt = fallbackStation;
        focusFallbackBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          clearPinnedUnicoPopup();
          onSelectAntennaRef.current(targetAnt);
        });
      }
    };

    const openPinnedCoordPopup = (
      group: CoordPinGroup,
      fallbackStation: AntennaRecord | null,
      options: { pinned?: boolean } = {},
    ) => {
      if (group.projects.length === 0) {
        return;
      }
      const shouldPin = options.pinned !== false;
      const first = group.projects[0];
      const prefix =
        group.program === 'backhaul'
          ? UNICO_BACKHAUL_ICON_PREFIX
          : group.program === 'rmr'
            ? RMR_COORD_ICON_PREFIX
            : UNICO_COORD_ICON_PREFIX;
      const coordKey = `${prefix}${group.projects
        .map((item) => item.id)
        .join('|')}`;

      if (
        pinnedUnicoCoordKeyRef.current === coordKey &&
        pinnedUnicoPopupRef.current !== null
      ) {
        cancelUnicoHoverCloseTimer();
        if (shouldPin) {
          if (isUnicoPopupPinnedRef.current) {
            clearPinnedUnicoPopup();
          } else {
            // Al hacer clic sobre una tarjeta ya abierta por hover, se fija sin parpadeo
            isUnicoPopupPinnedRef.current = true;
          }
        }
        return;
      }

      const focusCallback =
        group.program === 'backhaul'
          ? onFocusBackhaulMatchedAntennaRef.current
          : group.program === 'rmr'
            ? onFocusRmrMatchedAntennaRef.current
            : onFocusUnicoMatchedAntennaRef.current;

      let matchedAntennaId: string | null = null;
      let matchedAntenna: AntennaRecord | null = null;
      for (let i = 0; i < group.projects.length; i++) {
        const candidateId = group.projects[i].matchedAntennaId;
        if (candidateId) {
          const foundInVisible = antenasByIdRef.current.get(candidateId);
          if (foundInVisible) {
            matchedAntennaId = candidateId;
            matchedAntenna = foundInVisible;
            break;
          }
          if (!matchedAntennaId && focusCallback) {
            matchedAntennaId = candidateId;
          }
        }
      }

      const canFocusMatched = Boolean(
        matchedAntenna || (matchedAntennaId && focusCallback),
      );
      const fallbackLabel =
        !canFocusMatched && fallbackStation
          ? `${OPERATOR_META[fallbackStation.op]?.shortName ?? 'Estación'} #${fallbackStation.gid}`
          : null;

      const popupHtml =
        group.program === 'backhaul'
          ? formatUnicoBackhaulPinPopupHtml(group.projects, {
              interactive: true,
              hasMatchedAntenna: canFocusMatched,
              fallbackStationLabel: fallbackLabel,
            })
          : group.program === 'rmr'
            ? buildRmrProjectsPopupHtml(group.projects, {
                interactive: true,
                hasMatchedAntenna: canFocusMatched,
                fallbackStationLabel: fallbackLabel,
              })
            : buildUnicoProjectsPopupHtml(group.projects, {
                interactive: true,
                hasMatchedAntenna: canFocusMatched,
                fallbackStationLabel: fallbackLabel,
              });

      const existingPopup = pinnedUnicoPopupRef.current;
      if (
        !shouldPin &&
        existingPopup !== null &&
        !isUnicoPopupPinnedRef.current &&
        existingPopup.isOpen()
      ) {
        cancelUnicoHoverCloseTimer();
        clearUnicoCopyTimer();
        isPointerOverUnicoPopupRef.current = false;
        existingPopup.setLngLat([first.lon, first.lat]).setHTML(popupHtml);
        pinnedUnicoCoordKeyRef.current = coordKey;
        pinnedCoordProgramRef.current = group.program;
        bindCoordPopupInnerControls(
          existingPopup,
          group.program,
          first,
          canFocusMatched,
          matchedAntennaId,
          matchedAntenna,
          fallbackStation,
        );
        return;
      }

      clearPinnedUnicoPopup();

      const pinned = new maplibregl.Popup({
        closeButton: true,
        closeOnClick: false,
        offset: UNICO_PIN_POPUP_OFFSET,
        maxWidth: 'min(330px, calc(100vw - 24px))',
        className: 'antenas-map-popup antenas-map-popup-interactive',
      })
        .setLngLat([first.lon, first.lat])
        .setHTML(popupHtml)
        .addTo(map);

      pinnedUnicoPopupRef.current = pinned;
      pinnedUnicoCoordKeyRef.current = coordKey;
      pinnedCoordProgramRef.current = group.program;
      isUnicoPopupPinnedRef.current = shouldPin;

      pinned.on('close', () => {
        clearUnicoCopyTimer();
        if (pinnedUnicoPopupRef.current === pinned) {
          cancelUnicoHoverCloseTimer();
          isPointerOverUnicoPopupRef.current = false;
          pinnedUnicoPopupRef.current = null;
          pinnedUnicoCoordKeyRef.current = null;
          pinnedCoordProgramRef.current = null;
          isUnicoPopupPinnedRef.current = false;
        }
      });

      const popupEl = pinned.getElement();
      if (popupEl) {
        popupEl.addEventListener('mouseenter', () => {
          isPointerOverUnicoPopupRef.current = true;
          cancelUnicoHoverCloseTimer();
        });
        popupEl.addEventListener('mouseleave', () => {
          isPointerOverUnicoPopupRef.current = false;
          scheduleUnicoHoverClose();
        });
      }

      bindCoordPopupInnerControls(
        pinned,
        group.program,
        first,
        canFocusMatched,
        matchedAntennaId,
        matchedAntenna,
        fallbackStation,
      );
    };

    let pendingMouseMoveRafId: number | null = null;
    let pendingMousePoint: maplibregl.Point | null = null;
    const cancelPendingMouseMove = () => {
      if (pendingMouseMoveRafId !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(pendingMouseMoveRafId);
        pendingMouseMoveRafId = null;
      }
      pendingMousePoint = null;
    };

    const resolveLongPressAntennaAtPoint = (
      point: maplibregl.Point,
      forceTouchPad: boolean,
    ): {
      antenna: AntennaRecord;
      siteMemberIds?: readonly string[];
    } | null => {
      const unclusteredLayers = getActiveUnclusteredLayers();
      const coordPinLayers = getActiveCoordPinLayers();
      const hasClusterLayer =
        clusteringLevelRef.current !== 'none' &&
        Boolean(map.getLayer(LAYER_CLUSTERS));
      const queryLayers = [
        ...unclusteredLayers,
        ...coordPinLayers,
        ...(hasClusterLayer ? [LAYER_CLUSTERS] : []),
      ];

      if (queryLayers.length > 0) {
        const hitFeatures = queryFeaturesWithTouchFallback(
          point,
          queryLayers,
          forceTouchPad,
        );
        if (hitFeatures.length > 0) {
          const topFeature = hitFeatures[0];
          if (topFeature.layer.id !== LAYER_CLUSTERS) {
            const coordPinHit = findPriorityCoordPinHit(hitFeatures, point);
            if (coordPinHit) {
              return null;
            }
            const stationFeature = hitFeatures.find(
              (f) =>
                !isCoordPinLayer(f.layer.id) && f.layer.id !== LAYER_CLUSTERS,
            );
            if (stationFeature) {
              const resolvedStation = resolveStationFromFeature(stationFeature);
              if (resolvedStation) {
                return {
                  antenna: resolvedStation,
                  siteMemberIds:
                    resolveSiteMemberIdsFromFeature(stationFeature),
                };
              }
            }
          }
        }
      }

      const activeHighlight = highlightedAntennaRef.current;
      if (
        isPermanentHighlightedAntenna(activeHighlight) &&
        activeHighlight &&
        isPointOnPermanentHighlight(point, forceTouchPad)
      ) {
        return {
          antenna: activeHighlight.antenna,
          siteMemberIds: siteByMemberIdRef.current.get(
            activeHighlight.antenna.id,
          )?.memberIds,
        };
      }

      return null;
    };

    const longPressTracker = createLongPressTracker<{
      antenna: AntennaRecord;
      siteMemberIds?: readonly string[];
    }>({
      durationMs: ANTENNA_LONG_PRESS_DURATION_MS,
      moveTolerancePx: ANTENNA_LONG_PRESS_MOVE_TOLERANCE_PX,
      onTrigger: (target) => {
        clearPinnedUnicoPopup();
        if (
          typeof navigator !== 'undefined' &&
          typeof navigator.vibrate === 'function'
        ) {
          try {
            navigator.vibrate(18);
          } catch {
            // Ignorar si el navegador bloquea la vibración háptica
          }
        }
        onTogglePermanentHighlightRef.current?.(
          target.antenna,
          target.siteMemberIds,
        );
      },
    });

    const handleCanvasPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) {
        return;
      }
      const isSinglePointer = longPressTracker.notePointerDown(event.pointerId);
      if (!isSinglePointer || measureModeActiveRef.current) {
        return;
      }
      const canvasEl = map.getCanvas();
      const rect = canvasEl.getBoundingClientRect();
      const point = new maplibregl.Point(
        event.clientX - rect.left,
        event.clientY - rect.top,
      );
      const isTouchPointer =
        event.pointerType === 'touch' || event.pointerType === 'pen';
      const target = resolveLongPressAntennaAtPoint(point, isTouchPointer);
      if (target) {
        longPressTracker.arm(
          event.pointerId,
          event.clientX,
          event.clientY,
          target,
        );
      }
    };

    const handleWindowPointerMove = (event: PointerEvent) => {
      longPressTracker.notePointerMove(
        event.pointerId,
        event.clientX,
        event.clientY,
      );
    };

    const handleWindowPointerUp = (event: PointerEvent) => {
      longPressTracker.notePointerUp(event.pointerId);
    };

    const handleWindowBlur = () => {
      longPressTracker.resetPointers();
    };

    const handleCanvasContextMenu = (event: MouseEvent) => {
      if (longPressTracker.shouldSuppressContextMenu()) {
        event.preventDefault();
      }
    };

    const cancelPendingLongPress = () => {
      longPressTracker.cancelPending();
    };

    const handleMapClick = (event: maplibregl.MapMouseEvent) => {
      if (longPressTracker.consumeSuppressedClick()) {
        return;
      }

      cancelPendingMouseMove();
      const unclusteredLayers = getActiveUnclusteredLayers();
      const coordPinLayers = getActiveCoordPinLayers();
      const clickablePointLayers =
        coordPinLayers.length > 0
          ? [...unclusteredLayers, ...coordPinLayers]
          : unclusteredLayers;
      const hasClusterLayer =
        clusteringLevelRef.current !== 'none' &&
        Boolean(map.getLayer(LAYER_CLUSTERS));

      // 0. Modo "Medir en mapa" (hasta 10 puntos: ajusta exactamente a coordenadas 5G Redes Muy Rurales, UNICO 5G o antenas reales)
      if (measureModeActiveRef.current) {
        const currentPts = measurePointsRef.current;
        if (currentPts.length >= MAX_MEASURE_POINTS) {
          return;
        }

        let targetLat = Number(event.lngLat.lat.toFixed(6));
        let targetLon = Number(event.lngLat.lng.toFixed(6));

        if (clickablePointLayers.length > 0) {
          const snappedFeatures = queryFeaturesWithTouchFallback(
            event.point,
            clickablePointLayers,
          );
          if (snappedFeatures.length > 0) {
            const parsedPin = findPriorityCoordPinHit(
              snappedFeatures,
              event.point,
            );
            if (parsedPin) {
              targetLat = Number(parsedPin.feature.lat.toFixed(6));
              targetLon = Number(parsedPin.feature.lon.toFixed(6));
            } else {
              const topSnap = snappedFeatures.find(
                (f) => !isCoordPinLayer(f.layer.id),
              );
              if (topSnap) {
                const snapRaw = topSnap.properties as Record<string, unknown>;
                const snapSiteId = String(snapRaw.id ?? '');
                const snapSite = sitesByIdRef.current.get(snapSiteId);
                if (snapSite) {
                  targetLat = Number(snapSite.lat.toFixed(6));
                  targetLon = Number(snapSite.lon.toFixed(6));
                } else if (topSnap.geometry.type === 'Point') {
                  targetLon = Number(topSnap.geometry.coordinates[0].toFixed(6));
                  targetLat = Number(topSnap.geometry.coordinates[1].toFixed(6));
                }
              }
            }
          }
        }

        const newPoint: MeasurePoint = {
          lat: targetLat,
          lon: targetLon,
        };

        const nextPts = appendMeasurePointWithLimit(
          currentPts,
          newPoint,
          MAX_MEASURE_POINTS,
        );
        measurePointsRef.current = nextPts;
        onMeasurePointsChangeRef.current(nextPts);
        return;
      }

      // 1. Orden de interacción al clic: volver a pulsar antena resaltada permanentemente -> clústeres -> pines 5G Redes Muy Rurales / UNICO 5G -> antenas reales
      const activeHighlight = highlightedAntennaRef.current;
      const hasPermanentHighlight =
        isPermanentHighlightedAntenna(activeHighlight) &&
        activeHighlight !== null;
      const allClickableLayers = hasClusterLayer
        ? [...clickablePointLayers, LAYER_CLUSTERS]
        : clickablePointLayers;
      const hitFeatures =
        allClickableLayers.length > 0
          ? queryFeaturesWithTouchFallback(event.point, allClickableLayers)
          : [];

      const topFeature = hitFeatures[0];
      const coordPinHit =
        topFeature && topFeature.layer.id !== LAYER_CLUSTERS
          ? findPriorityCoordPinHit(hitFeatures, event.point)
          : null;
      const stationFeature =
        topFeature && topFeature.layer.id !== LAYER_CLUSTERS && !coordPinHit
          ? hitFeatures.find(
              (f) =>
                !isCoordPinLayer(f.layer.id) && f.layer.id !== LAYER_CLUSTERS,
            )
          : undefined;

      if (hasPermanentHighlight && activeHighlight) {
        if (stationFeature) {
          const resolvedStation = resolveStationFromFeature(stationFeature);
          const featureMemberIds =
            resolveSiteMemberIdsFromFeature(stationFeature);
          if (
            resolvedStation &&
            isSameHighlightedAntennaSite(
              resolvedStation.id,
              featureMemberIds,
              activeHighlight.antenna.id,
              siteByMemberIdRef.current,
            )
          ) {
            clearPinnedUnicoPopup();
            onClearHighlightedAntennaRef.current?.();
            return;
          }
        } else if (!coordPinHit && isPointOnPermanentHighlight(event.point)) {
          clearPinnedUnicoPopup();
          onClearHighlightedAntennaRef.current?.();
          return;
        }
      }

      if (hitFeatures.length > 0 && topFeature) {
        if (topFeature.layer.id === LAYER_CLUSTERS) {
          clearPinnedUnicoPopup();
          const clusterId = Number(topFeature.properties?.cluster_id);
          const source = map.getSource(ANTENAS_SOURCE_ID) as
            | maplibregl.GeoJSONSource
            | undefined;

          if (
            source &&
            Number.isFinite(clusterId) &&
            topFeature.geometry.type === 'Point'
          ) {
            const [lon, lat] = topFeature.geometry.coordinates;
            void source
              .getClusterExpansionZoom(clusterId)
              .then((expansionZoom) => {
                if (
                  mapRef.current !== map ||
                  clusteringLevelRef.current === 'none' ||
                  typeof expansionZoom !== 'number' ||
                  !Number.isFinite(expansionZoom)
                ) {
                  return;
                }
                map.easeTo({
                  center: [lon, lat],
                  zoom: Math.min(expansionZoom, 17),
                  duration: 480,
                });
              })
              .catch(() => {
                // Ignorar si el estilo o la fuente cambiaron durante la transición
              });
          }
          return;
        }

        if (coordPinHit) {
          const coordGroup = collectCoordPinGroupAtHit(
            hitFeatures,
            coordPinHit,
          );
          if (coordGroup.projects.length > 0) {
            const underlyingStationFeature = hitFeatures.find(
              (f) =>
                !isCoordPinLayer(f.layer.id) && f.layer.id !== LAYER_CLUSTERS,
            );
            const fallbackStation = underlyingStationFeature
              ? resolveStationFromFeature(underlyingStationFeature)
              : null;
            openPinnedCoordPopup(coordGroup, fallbackStation);
            return;
          }
        }

        if (stationFeature) {
          clearPinnedUnicoPopup();
          const resolvedStation = resolveStationFromFeature(stationFeature);
          if (resolvedStation) {
            onSelectAntennaRef.current(resolvedStation);
            return;
          }
        }
      }

      clearPinnedUnicoPopup();

      // 2. Clic en el fondo del mapa: limpiar selección activa (el resaltado permanente se conserva hasta volver a pulsar la antena o pulsar Atrás)
      if (selectedAntennaRef.current) {
        onSelectAntennaRef.current(null);
      }
    };

    const processMouseMove = (point: maplibregl.Point) => {
      if (
        mapRef.current !== map ||
        !styleLoadedRef.current ||
        map.isMoving() ||
        map.isZooming() ||
        map.isRotating()
      ) {
        return;
      }

      const isCrosshairActive =
        measureModeActiveRef.current &&
        measurePointsRef.current.length < MAX_MEASURE_POINTS;
      const interactiveLayers = [
        ...getActiveUnclusteredLayers(),
        ...getActiveCoordPinLayers(),
      ];
      if (
        clusteringLevelRef.current !== 'none' &&
        map.getLayer(LAYER_CLUSTERS)
      ) {
        interactiveLayers.push(LAYER_CLUSTERS);
      }

      const hits =
        interactiveLayers.length > 0
          ? map.queryRenderedFeatures(point, {
              layers: interactiveLayers,
            })
          : [];

      const priorityPinHit =
        hits.length > 0 ? findPriorityCoordPinHit(hits, point) : null;
      const topNonPinHit = hits.find((f) => !isCoordPinLayer(f.layer.id));
      const isOverPermanentHighlight =
        !measureModeActiveRef.current && isPointOnPermanentHighlight(point);

      if (!priorityPinHit && !topNonPinHit && !isOverPermanentHighlight) {
        setCanvasCursor(map, isCrosshairActive ? 'crosshair' : '');
        scheduleUnicoHoverClose();
        return;
      }

      setCanvasCursor(
        map,
        measureModeActiveRef.current
          ? isCrosshairActive
            ? 'crosshair'
            : ''
          : 'pointer',
      );

      // Mientras haya una tarjeta fijada por clic abierta, no sustituirla al pasar el ratón por otro punto
      if (
        pinnedUnicoPopupRef.current !== null &&
        isUnicoPopupPinnedRef.current
      ) {
        return;
      }

      if (priorityPinHit) {
        const coordGroup = collectCoordPinGroupAtHit(hits, priorityPinHit);
        if (coordGroup.projects.length > 0) {
          const underlyingStationFeature = hits.find(
            (f) =>
              !isCoordPinLayer(f.layer.id) && f.layer.id !== LAYER_CLUSTERS,
          );
          const fallbackStation = underlyingStationFeature
            ? resolveStationFromFeature(underlyingStationFeature)
            : null;
          openPinnedCoordPopup(coordGroup, fallbackStation, {
            pinned: false,
          });
          return;
        }
      }

      scheduleUnicoHoverClose();
    };

    const handleMouseMove = (event: maplibregl.MapMouseEvent) => {
      if (map.isMoving() || map.isZooming() || map.isRotating()) {
        cancelPendingMouseMove();
        return;
      }
      pendingMousePoint = event.point;
      if (pendingMouseMoveRafId !== null) {
        return;
      }
      if (
        typeof window === 'undefined' ||
        typeof window.requestAnimationFrame !== 'function'
      ) {
        const point = pendingMousePoint;
        pendingMousePoint = null;
        if (point) {
          processMouseMove(point);
        }
        return;
      }
      pendingMouseMoveRafId = window.requestAnimationFrame(() => {
        pendingMouseMoveRafId = null;
        const point = pendingMousePoint;
        pendingMousePoint = null;
        if (point) {
          processMouseMove(point);
        }
      });
    };

    const handleCanvasLeave = (event: MouseEvent) => {
      cancelPendingMouseMove();
      const popupEl = pinnedUnicoPopupRef.current?.getElement();
      if (
        popupEl &&
        event.relatedTarget instanceof Node &&
        popupEl.contains(event.relatedTarget)
      ) {
        isPointerOverUnicoPopupRef.current = true;
        cancelUnicoHoverCloseTimer();
        return;
      }
      scheduleUnicoHoverClose();
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.resize();
          })
        : null;
    resizeObserver?.observe(container);

    const canvas = map.getCanvas();
    map.on('style.load', handleStyleLoad);
    map.on('styledata', handleStyleData);
    map.on('click', handleMapClick);
    map.on('mousemove', handleMouseMove);
    map.on('movestart', cancelPendingLongPress);
    map.on('dragstart', cancelPendingLongPress);
    map.on('zoomstart', cancelPendingLongPress);
    map.on('rotatestart', cancelPendingLongPress);
    map.on('pitchstart', cancelPendingLongPress);
    canvas.addEventListener('pointerdown', handleCanvasPointerDown);
    canvas.addEventListener('contextmenu', handleCanvasContextMenu);
    canvas.addEventListener('mouseleave', handleCanvasLeave);
    window.addEventListener('pointermove', handleWindowPointerMove, {
      passive: true,
    });
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', handleWindowPointerUp);
    window.addEventListener('blur', handleWindowBlur);

    return () => {
      longPressTracker.destroy();
      cancelPendingMouseMove();
      cancelUnicoCoalesceTimer();
      coarsePointerMedia?.removeEventListener?.(
        'change',
        handleCoarsePointerChange,
      );
      resizeObserver?.disconnect();
      canvas.removeEventListener('pointerdown', handleCanvasPointerDown);
      canvas.removeEventListener('contextmenu', handleCanvasContextMenu);
      canvas.removeEventListener('mouseleave', handleCanvasLeave);
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', handleWindowPointerUp);
      window.removeEventListener('blur', handleWindowBlur);
      map.setMissingStyleImageResolver(null);
      clearPinnedUnicoPopup();
      map.remove();
      mapRef.current = null;
      hasLoadedOnceRef.current = false;
      styleLoadedRef.current = false;
      lastCursorRef.current = '';
      hasAppliedInitialAntenasRef.current = false;
      unicoCoalesceExpiredRef.current = false;
      lastAppliedGeoJsonRef.current = null;
      lastAppliedUnicoGeoJsonRef.current = null;
      lastAppliedRmrGeoJsonRef.current = null;
      lastAppliedBackhaulGeoJsonRef.current = null;
      lastFlyTokenRef.current = null;
    };
  }, [
    ensureCustomSourcesAndLayers,
    clearPinnedUnicoPopup,
    cancelUnicoHoverCloseTimer,
    scheduleUnicoHoverClose,
    setCanvasCursor,
    clearUnicoCopyTimer,
    cancelUnicoCoalesceTimer,
    shouldDeferInitialAntenasUpload,
  ]);

  // Cambio resiliente de estilo OpenFreeMap / OSM Retina / Google Maps preservando todas las fuentes y capas
  useEffect(() => {
    isDarkStyleRef.current = effectiveIsDarkStyle;
    const map = mapRef.current;
    if (!map || appliedStyleIdRef.current === styleId) {
      return;
    }

    appliedStyleIdRef.current = styleId;
    appliedGoogleTransitRef.current = effectiveShowGoogleTransit;
    showGoogleTransitRef.current = effectiveShowGoogleTransit;
    appliedGoogleDarkModeRef.current = effectiveGoogleDarkMode;
    googleDarkModeRef.current = effectiveGoogleDarkMode;
    styleLoadedRef.current = false;
    lastAppliedGeoJsonRef.current = null;
    lastAppliedUnicoGeoJsonRef.current = null;
    lastAppliedRmrGeoJsonRef.current = null;
    lastAppliedBackhaulGeoJsonRef.current = null;
    clearPinnedUnicoPopup();

    map.setStyle(
      resolveMapStyleInput(currentStyleOption, {
        googleTransit: effectiveShowGoogleTransit,
        googleDark: effectiveGoogleDarkMode,
      }),
      { diff: false },
    );
  }, [
    styleId,
    currentStyleOption,
    effectiveIsDarkStyle,
    effectiveShowGoogleTransit,
    effectiveGoogleDarkMode,
    clearPinnedUnicoPopup,
  ]);

  // Sincronización instantánea sin parpadeos de la capa oficial de transporte público en Google Maps (Metro / Cercanías)
  useEffect(() => {
    showGoogleTransitRef.current = effectiveShowGoogleTransit;
    const map = mapRef.current;
    if (!map || appliedGoogleTransitRef.current === effectiveShowGoogleTransit) {
      return;
    }

    appliedGoogleTransitRef.current = effectiveShowGoogleTransit;
    const activeStyleId = currentStyleOption.id;
    if (!isGoogleMapsStyleId(activeStyleId)) {
      return;
    }

    const sourceId = getGoogleMapsSourceId(activeStyleId);
    const rasterSource = map.getSource(sourceId) as
      | maplibregl.RasterTileSource
      | undefined;

    if (
      styleLoadedRef.current &&
      rasterSource &&
      typeof rasterSource.setTiles === 'function'
    ) {
      rasterSource.setTiles([
        ...getGoogleMapsTileUrls(
          activeStyleId,
          effectiveShowGoogleTransit,
          effectiveGoogleDarkMode,
        ),
      ]);
      return;
    }

    styleLoadedRef.current = false;
    lastAppliedGeoJsonRef.current = null;
    lastAppliedUnicoGeoJsonRef.current = null;
    lastAppliedRmrGeoJsonRef.current = null;
    lastAppliedBackhaulGeoJsonRef.current = null;
    clearPinnedUnicoPopup();

    map.setStyle(
      resolveMapStyleInput(currentStyleOption, {
        googleTransit: effectiveShowGoogleTransit,
        googleDark: effectiveGoogleDarkMode,
      }),
      { diff: false },
    );
  }, [
    effectiveShowGoogleTransit,
    effectiveGoogleDarkMode,
    currentStyleOption,
    clearPinnedUnicoPopup,
  ]);

  // Sincronización instantánea sin parpadeos del modo oscuro independiente en Google Maps estándar
  useEffect(() => {
    googleDarkModeRef.current = effectiveGoogleDarkMode;
    const map = mapRef.current;
    if (!map || appliedGoogleDarkModeRef.current === effectiveGoogleDarkMode) {
      return;
    }

    appliedGoogleDarkModeRef.current = effectiveGoogleDarkMode;
    if (currentStyleOption.id !== 'google-standard') {
      return;
    }

    isDarkStyleRef.current = effectiveIsDarkStyle;
    const rasterSource = map.getSource(
      getGoogleMapsSourceId('google-standard'),
    ) as maplibregl.RasterTileSource | undefined;

    if (
      styleLoadedRef.current &&
      rasterSource &&
      typeof rasterSource.setTiles === 'function'
    ) {
      rasterSource.setTiles([
        ...getGoogleMapsTileUrls(
          'google-standard',
          effectiveShowGoogleTransit,
          effectiveGoogleDarkMode,
        ),
      ]);
      if (map.getLayer('google-standard-background')) {
        map.setPaintProperty(
          'google-standard-background',
          'background-color',
          effectiveGoogleDarkMode ? '#0b1120' : '#e5e3df',
        );
      }
      applyDarkModeLayerPaint(map, effectiveIsDarkStyle, cemeteryModeRef.current);
      return;
    }

    styleLoadedRef.current = false;
    lastAppliedGeoJsonRef.current = null;
    lastAppliedUnicoGeoJsonRef.current = null;
    lastAppliedRmrGeoJsonRef.current = null;
    lastAppliedBackhaulGeoJsonRef.current = null;
    clearPinnedUnicoPopup();

    map.setStyle(
      resolveMapStyleInput(currentStyleOption, {
        googleTransit: effectiveShowGoogleTransit,
        googleDark: effectiveGoogleDarkMode,
      }),
      { diff: false },
    );
  }, [
    effectiveGoogleDarkMode,
    effectiveShowGoogleTransit,
    effectiveIsDarkStyle,
    currentStyleOption,
    clearPinnedUnicoPopup,
  ]);

  // Sincronización reactiva en memoria del dataset filtrado de antenas y sprites multicolor hacia WebGL
  useEffect(() => {
    antenasGeoJsonRef.current = antenasGeoJson;
    isUnicoDeclaredPendingRef.current = isUnicoDeclaredPending;
    isRmrDeclaredPendingRef.current = isRmrDeclaredPending;
    isBackhaulDeclaredPendingRef.current = isBackhaulDeclaredPending;
    const map = mapRef.current;
    if (!map) {
      return;
    }
    if (shouldDeferInitialAntenasUpload()) {
      scheduleUnicoCoalesceFallback();
      return;
    }
    cancelUnicoCoalesceTimer();
    if (styleLoadedRef.current) {
      registerCartel5gSprite(map);
      for (let i = 0; i < multiIconKeys.length; i++) {
        const iconKey = multiIconKeys[i];
        if (iconKey.startsWith(MICRO_MULTI_ICON_KEY_PREFIX)) {
          registerMicroMultiOperatorSprite(map, iconKey);
        } else {
          registerMultiOperatorSprite(map, iconKey);
        }
      }
    }
    const source = map.getSource(ANTENAS_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    if (source && lastAppliedGeoJsonRef.current !== antenasGeoJson) {
      source.setData(antenasGeoJson);
      lastAppliedGeoJsonRef.current = antenasGeoJson;
      if (antenasGeoJson.features.length > 0) {
        hasAppliedInitialAntenasRef.current = true;
      }
    }
  }, [
    antenasGeoJson,
    multiIconKeys,
    isUnicoDeclaredPending,
    isRmrDeclaredPending,
    isBackhaulDeclaredPending,
    shouldDeferInitialAntenasUpload,
    scheduleUnicoCoalesceFallback,
    cancelUnicoCoalesceTimer,
  ]);

  // Sincronización reactiva de las 9.291 coordenadas oficiales exactas de proyectos UNICO 5G hacia WebGL
  useEffect(() => {
    unicoProjectsGeoJsonRef.current = unicoProjectsGeoJson;
    if (prevUnicoProjectsRef.current !== unicoProjects) {
      prevUnicoProjectsRef.current = unicoProjects;
      if (pinnedCoordProgramRef.current === 'unico') {
        clearPinnedUnicoPopup();
      }
    }
    const map = mapRef.current;
    if (!map) {
      return;
    }
    if (effectiveShowUnicoLayer && styleLoadedRef.current) {
      registerAllUnicoProjectSprites(map);
      if (effectiveShowUnicoProjects && effectiveShowUnicoMissingProjects) {
        registerAllUnicoProjectPendingSprites(map);
      }
    }
    const source = map.getSource(UNICO_PROJECTS_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    if (source && lastAppliedUnicoGeoJsonRef.current !== unicoProjectsGeoJson) {
      source.setData(unicoProjectsGeoJson);
      lastAppliedUnicoGeoJsonRef.current = unicoProjectsGeoJson;
    }
  }, [
    unicoProjects,
    unicoProjectsGeoJson,
    effectiveShowUnicoLayer,
    effectiveShowUnicoProjects,
    effectiveShowUnicoMissingProjects,
    clearPinnedUnicoPopup,
  ]);

  // Sincronización reactiva de las coordenadas oficiales exactas de proyectos 5G Redes Muy Rurales hacia WebGL
  useEffect(() => {
    rmrProjectsGeoJsonRef.current = rmrProjectsGeoJson;
    const map = mapRef.current;
    if (!map) {
      return;
    }
    if (effectiveShowRmrLayer && styleLoadedRef.current) {
      registerAllRmrProjectSprites(map);
      if (effectiveShowRmrProjects && effectiveShowRmrMissingProjects) {
        registerAllRmrProjectPendingSprites(map);
      }
    }
    const source = map.getSource(RMR_PROJECTS_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    if (source && lastAppliedRmrGeoJsonRef.current !== rmrProjectsGeoJson) {
      source.setData(rmrProjectsGeoJson);
      lastAppliedRmrGeoJsonRef.current = rmrProjectsGeoJson;
    }
  }, [
    rmrProjectsGeoJson,
    effectiveShowRmrLayer,
    effectiveShowRmrProjects,
    effectiveShowRmrMissingProjects,
  ]);

  // Sincronización reactiva de las ubicaciones oficiales de UNICO 5G Backhaul hacia WebGL
  useEffect(() => {
    backhaulProjectsGeoJsonRef.current = resolvedBackhaulProjectsGeoJson;
    const map = mapRef.current;
    if (!map) {
      return;
    }
    if (effectiveShowBackhaulLayer && styleLoadedRef.current) {
      registerAllBackhaulProjectSprites(map);
      if (
        effectiveShowBackhaulProjects &&
        effectiveShowBackhaulMissingProjects
      ) {
        registerAllBackhaulProjectPendingSprites(map);
      }
    }
    const source = map.getSource(UNICO_BACKHAUL_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    if (
      source &&
      lastAppliedBackhaulGeoJsonRef.current !== resolvedBackhaulProjectsGeoJson
    ) {
      source.setData(resolvedBackhaulProjectsGeoJson);
      lastAppliedBackhaulGeoJsonRef.current = resolvedBackhaulProjectsGeoJson;
    }
  }, [
    resolvedBackhaulProjectsGeoJson,
    effectiveShowBackhaulLayer,
    effectiveShowBackhaulProjects,
    effectiveShowBackhaulMissingProjects,
  ]);

  // Sincronización reactiva aislada de la regla de distancia multi-punto (0..10 puntos)
  useEffect(() => {
    measureGeoJsonRef.current = measureGeoJson;
    const map = mapRef.current;
    if (!map) {
      return;
    }
    try {
      const source = map.getSource(MEASURE_SOURCE_ID) as
        | maplibregl.GeoJSONSource
        | undefined;
      if (source) {
        source.setData(measureGeoJson);
      }
    } catch (err) {
      console.warn('[AntenasMap] No se pudo sincronizar measureGeoJson:', err);
    }
  }, [measureGeoJson]);

  // Actualización instantánea del anillo de selección en GPU
  useEffect(() => {
    const map = mapRef.current;
    if (!map) {
      return;
    }
    const filter = buildSelectedFilter(selectedAntenna?.id);
    if (map.getLayer(LAYER_SELECTED_HALO)) {
      map.setFilter(LAYER_SELECTED_HALO, filter);
    }
    if (map.getLayer(LAYER_SELECTED_RING)) {
      map.setFilter(LAYER_SELECTED_RING, filter);
    }
  }, [selectedAntenna]);

  // Sincronización reactiva del marcador resaltado durante 10 s tras búsqueda por código
  useEffect(() => {
    codeHighlightGeoJsonRef.current = codeHighlightGeoJson;
    const map = mapRef.current;
    if (!map) {
      return;
    }
    const source = map.getSource(CODE_HIGHLIGHT_SOURCE_ID) as
      | maplibregl.GeoJSONSource
      | undefined;
    if (source) {
      source.setData(codeHighlightGeoJson);
    }
  }, [codeHighlightGeoJson]);

  // Animación WebGL de pulso radar (temporal de 10 s con desvanecimiento suave o permanente indefinida, con soporte prefers-reduced-motion)
  useEffect(() => {
    if (!highlightedAntenna) {
      return;
    }
    const map = mapRef.current;
    if (!map || typeof window === 'undefined') {
      return;
    }

    const reducedMotion = Boolean(
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
    );
    const isPermanent = isPermanentHighlightedAntenna(highlightedAntenna);
    const expiresAt = highlightedAntenna.expiresAt;
    const durationMs =
      isPermanent || expiresAt === null
        ? Number.POSITIVE_INFINITY
        : Math.max(1, expiresAt - highlightedAntenna.startedAt);
    let rafId: number | null = null;
    let fadeTimeoutId: number | null = null;
    let cancelled = false;

    const applyFrame = () => {
      if (cancelled) {
        return;
      }
      const activeMap = mapRef.current;
      if (!activeMap) {
        return;
      }

      const now = Date.now();
      const remainingMs =
        isPermanent || expiresAt === null
          ? Number.POSITIVE_INFINITY
          : expiresAt - now;

      if (!styleLoadedRef.current) {
        if (remainingMs > 0) {
          rafId = window.requestAnimationFrame(applyFrame);
        } else {
          rafId = null;
        }
        return;
      }

      const elapsedMs = now - highlightedAntenna.startedAt;
      const frame = computeCodeHighlightAnimationFrame(
        elapsedMs,
        durationMs,
        reducedMotion,
      );

      let appliedLayers = false;
      if (activeMap.getLayer(LAYER_CODE_HIGHLIGHT_PULSE)) {
        appliedLayers = true;
        activeMap.setPaintProperty(
          LAYER_CODE_HIGHLIGHT_PULSE,
          'circle-radius',
          frame.pulse1Radius,
        );
        activeMap.setPaintProperty(
          LAYER_CODE_HIGHLIGHT_PULSE,
          'circle-opacity',
          frame.pulse1FillOpacity,
        );
        activeMap.setPaintProperty(
          LAYER_CODE_HIGHLIGHT_PULSE,
          'circle-stroke-opacity',
          frame.pulse1StrokeOpacity,
        );
      }
      if (activeMap.getLayer(LAYER_CODE_HIGHLIGHT_PULSE_SECONDARY)) {
        activeMap.setPaintProperty(
          LAYER_CODE_HIGHLIGHT_PULSE_SECONDARY,
          'circle-radius',
          frame.pulse2Radius,
        );
        activeMap.setPaintProperty(
          LAYER_CODE_HIGHLIGHT_PULSE_SECONDARY,
          'circle-opacity',
          frame.pulse2FillOpacity,
        );
        activeMap.setPaintProperty(
          LAYER_CODE_HIGHLIGHT_PULSE_SECONDARY,
          'circle-stroke-opacity',
          frame.pulse2StrokeOpacity,
        );
      }
      if (activeMap.getLayer(LAYER_CODE_HIGHLIGHT_LABEL)) {
        activeMap.setPaintProperty(
          LAYER_CODE_HIGHLIGHT_LABEL,
          'text-opacity',
          frame.labelOpacity,
        );
      }

      if (isPermanent || expiresAt === null) {
        if (!reducedMotion || !appliedLayers) {
          rafId = window.requestAnimationFrame(applyFrame);
        } else {
          rafId = null;
        }
        return;
      }

      if (remainingMs <= 0) {
        rafId = null;
        return;
      }

      if (
        reducedMotion &&
        appliedLayers &&
        remainingMs > CODE_HIGHLIGHT_FADEOUT_WINDOW_MS
      ) {
        rafId = null;
        const waitMs = Math.max(
          16,
          remainingMs - CODE_HIGHLIGHT_FADEOUT_WINDOW_MS,
        );
        fadeTimeoutId = window.setTimeout(() => {
          fadeTimeoutId = null;
          if (!cancelled) {
            rafId = window.requestAnimationFrame(applyFrame);
          }
        }, waitMs);
        return;
      }

      rafId = window.requestAnimationFrame(applyFrame);
    };

    rafId = window.requestAnimationFrame(applyFrame);
    return () => {
      cancelled = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      if (fadeTimeoutId !== null) {
        window.clearTimeout(fadeTimeoutId);
      }
    };
  }, [highlightedAntenna, styleId]);

  const canAddMoreMeasurePoints =
    effectiveMeasureModeActive &&
    effectiveMeasurePoints.length < MAX_MEASURE_POINTS;

  // Cursor de retícula al activar el modo medición mientras queden puntos disponibles (< 10)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) {
      return;
    }
    setCanvasCursor(map, canAddMoreMeasurePoints ? 'crosshair' : '');
  }, [canAddMoreMeasurePoints, setCanvasCursor]);

  // Desplazamiento de cámara cuando cambia `flyToTarget.token` (incluidos enlaces directos `#/?gid=...`)
  useEffect(() => {
    const map = mapRef.current;
    if (
      !map ||
      !flyToTarget ||
      !Number.isFinite(flyToTarget.lat) ||
      !Number.isFinite(flyToTarget.lon)
    ) {
      return;
    }
    if (lastFlyTokenRef.current === flyToTarget.token) {
      return;
    }

    lastFlyTokenRef.current = flyToTarget.token;
    clearPinnedUnicoPopup();

    // Sincronizar tamaño real del lienzo solo si difiere del contenedor (p. ej. si acaba de montarse `StationDetailDrawer`)
    const container = containerRef.current;
    const canvas = map.getCanvas();
    if (container && canvas) {
      const targetWidth = container.clientWidth;
      const targetHeight = container.clientHeight;
      const dpr = map.getPixelRatio();
      if (
        Math.abs(canvas.clientWidth - targetWidth) > 1 ||
        Math.abs(canvas.clientHeight - targetHeight) > 1 ||
        Math.abs(canvas.width - Math.round(targetWidth * dpr)) > 2 ||
        Math.abs(canvas.height - Math.round(targetHeight * dpr)) > 2
      ) {
        map.resize();
      }
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    if (!hasLoadedOnceRef.current || prefersReducedMotion) {
      // Si el enlace profundo se resuelve durante la carga inicial del mapa o el usuario prefiere movimiento reducido, colocamos la cámara directamente
      map.jumpTo({
        center: [flyToTarget.lon, flyToTarget.lat],
        zoom: flyToTarget.zoom ?? 15,
      });
      return;
    }

    map.flyTo({
      center: [flyToTarget.lon, flyToTarget.lat],
      zoom: flyToTarget.zoom ?? 15,
      duration: 1200,
      essential: true,
    });
  }, [flyToTarget, clearPinnedUnicoPopup]);

  const handleFlyToRegion = useCallback(
    (lon: number, lat: number, zoom: number) => {
      const map = mapRef.current;
      if (!map) {
        return;
      }
      clearPinnedUnicoPopup();
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
      if (prefersReducedMotion) {
        map.jumpTo({
          center: [lon, lat],
          zoom,
        });
        return;
      }
      map.flyTo({
        center: [lon, lat],
        zoom,
        duration: 1200,
        essential: true,
      });
    },
    [clearPinnedUnicoPopup],
  );

  return (
    <div
      className="antenas-map-root"
      data-map-dark={effectiveIsDarkStyle ? 'true' : 'false'}
    >
      <div
        ref={containerRef}
        className="antenas-map-canvas"
        aria-label="Mapa interactivo de estaciones base de telefonía móvil en España"
      />

      <MapOverlays
        styleId={styleId}
        onStyleChange={onStyleChange}
        showGoogleTransit={effectiveShowGoogleTransit}
        onToggleShowGoogleTransit={handleToggleShowGoogleTransit}
        googleDarkMode={effectiveGoogleDarkMode}
        onToggleGoogleDarkMode={handleToggleGoogleDarkMode}
        measurePoints={effectiveMeasurePoints}
        onMeasurePointsChange={handleMeasurePointsChange}
        measureModeActive={effectiveMeasureModeActive}
        onToggleMeasureMode={handleToggleMeasureMode}
        lock3dPitch={effectiveLock3dPitch}
        onToggleLock3dPitch={handleToggleLock3dPitch}
        cemeteryMode={cemeteryMode}
        onToggleCemeteryMode={onToggleCemeteryMode}
        showBandsOnMap={effectiveShowBandsOnMap}
        onToggleShowBandsOnMap={handleToggleShowBandsOnMap}
        clusteringLevel={effectiveClusteringLevel}
        onClusteringLevelChange={handleClusteringLevelChange}
        carteles5gMode={carteles5gMode}
        onCarteles5gModeChange={onCarteles5gModeChange}
        microsMode={microsMode}
        onMicrosModeChange={onMicrosModeChange}
        activeUnicoFases={activeUnicoFases}
        onToggleUnicoFase={onToggleUnicoFase}
        highlightUnicoDeclared={effectiveHighlightUnicoDeclared}
        onToggleHighlightUnicoDeclared={handleToggleHighlightUnicoDeclared}
        showUnicoProjects={effectiveShowUnicoProjects}
        onToggleShowUnicoProjects={handleToggleShowUnicoProjects}
        unicoProjectsCount={unicoProjects.length}
        showUnicoMissingProjects={effectiveShowUnicoMissingProjects}
        onToggleShowUnicoMissingProjects={handleToggleShowUnicoMissingProjects}
        unicoMissingProjectsCount={unicoMissingProjectsCount}
        unicoProjectOperators={effectiveUnicoProjectOperators}
        onUnicoProjectOperatorsChange={handleUnicoProjectOperatorsChange}
        unicoProjectCountsByOperator={unicoProjectCountsByOperator}
        highlightRmrDeclared={effectiveHighlightRmrDeclared}
        onToggleHighlightRmrDeclared={handleToggleHighlightRmrDeclared}
        showRmrProjects={effectiveShowRmrProjects}
        onToggleShowRmrProjects={handleToggleShowRmrProjects}
        rmrProjectsCount={rmrProjects.length}
        showRmrMissingProjects={effectiveShowRmrMissingProjects}
        onToggleShowRmrMissingProjects={handleToggleShowRmrMissingProjects}
        rmrMissingProjectsCount={rmrMissingProjectsCount}
        rmrProjectOperators={effectiveRmrProjectOperators}
        onRmrProjectOperatorsChange={handleRmrProjectOperatorsChange}
        rmrProjectCountsByOperator={rmrProjectCountsByOperator}
        highlightUnicoBackhaul={effectiveHighlightBackhaul}
        onToggleHighlightUnicoBackhaul={handleToggleHighlightBackhaul}
        showUnicoBackhaulProjects={effectiveShowBackhaulProjects}
        onToggleShowUnicoBackhaulProjects={handleToggleShowBackhaulProjects}
        showUnicoBackhaulMissingProjects={effectiveShowBackhaulMissingProjects}
        onToggleShowUnicoBackhaulMissingProjects={
          handleToggleShowBackhaulMissingProjects
        }
        backhaulMissingProjectsCount={backhaulMissingProjectsCount}
        backhaulProjectsCount={backhaulProjectsCount}
        backhaulProjectOperators={effectiveBackhaulProjectOperators}
        onBackhaulProjectOperatorsChange={handleBackhaulProjectOperatorsChange}
        backhaulProjectCountsByOperator={backhaulProjectCountsByOperator}
        onFlyToRegion={handleFlyToRegion}
      />
    </div>
  );
}
