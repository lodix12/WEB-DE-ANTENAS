import type { FeatureCollection, Point } from 'geojson';
import type * as maplibregl from 'maplibre-gl';
import type {
  AntennaRecord,
  OpenFreeMapStyleOption,
} from './antena';
import type {
  RedesMuyRuralesAntennaRecord,
  RedesMuyRuralesDeclaredRealAntennaMatch,
  RedesMuyRuralesOperatorKey,
} from './redesMuyRurales5g';
import type {
  UnicoAntennaRecord,
  UnicoDeclaredRealAntennaMatch,
  UnicoFase,
  UnicoOperatorKey,
} from './unico5g';
import type {
  UnicoBackhaulDeclaredMatch,
  UnicoBackhaulOperatorKey,
  UnicoBackhaulSite,
} from './unicoBackhaul';
import type { ColocatedSiteIndex } from '../utils/geo';
import type { UnicoBackhaulFeatureProperties } from '../utils/unicoBackhaulMap';

export type ProjectCoordLayerMode =
  | 'hidden'
  | 'all'
  | 'only-missing'
  | 'all-highlight-missing';

export interface ProjectCoordLayerStyle {
  mode: ProjectCoordLayerMode;
  visible: boolean;
  filter: maplibregl.FilterSpecification | null;
  iconImage: maplibregl.ExpressionSpecification;
  iconSize: maplibregl.ExpressionSpecification;
  symbolSortKey: number | maplibregl.ExpressionSpecification;
  iconOpacity: number | maplibregl.ExpressionSpecification;
}

const PROJECT_COORD_ONLY_MISSING_FILTER: maplibregl.FilterSpecification = [
  '!',
  ['get', 'isDeclared'],
];

const PROJECT_COORD_NORMAL_ICON_IMAGE_EXPR: maplibregl.ExpressionSpecification =
  ['get', 'iconKey'];

const PROJECT_COORD_HIGHLIGHT_MISSING_ICON_IMAGE_EXPR: maplibregl.ExpressionSpecification =
  ['case', ['get', 'isDeclared'], ['get', 'iconKey'], ['get', 'pendingIconKey']];

const PROJECT_COORD_HIGHLIGHT_MISSING_SORT_KEY_EXPR: maplibregl.ExpressionSpecification =
  ['case', ['get', 'isDeclared'], 0, 1];

const PROJECT_COORD_HIGHLIGHT_MISSING_OPACITY_EXPR: maplibregl.ExpressionSpecification =
  ['case', ['get', 'isDeclared'], 0.4, 1];

function buildProjectsNormalIconSizeExpr(
  stops: readonly [number, number][],
): maplibregl.ExpressionSpecification {
  const expr: unknown[] = ['interpolate', ['linear'], ['zoom']];
  for (let i = 0; i < stops.length; i++) {
    expr.push(stops[i][0], stops[i][1]);
  }
  return expr as maplibregl.ExpressionSpecification;
}

function buildProjectsHighlightMissingIconSizeExpr(
  normalStops: readonly [number, number][],
  pendingStops: readonly [number, number][],
): maplibregl.ExpressionSpecification {
  const expr: unknown[] = ['interpolate', ['linear'], ['zoom']];
  const len = Math.min(normalStops.length, pendingStops.length);
  for (let i = 0; i < len; i++) {
    expr.push(normalStops[i][0], [
      'case',
      ['get', 'isDeclared'],
      normalStops[i][1],
      pendingStops[i][1],
    ]);
  }
  return expr as maplibregl.ExpressionSpecification;
}

export function resolveProjectCoordLayerStyle(
  showAll: boolean,
  showMissing: boolean,
  normalStops: readonly [number, number][],
  pendingStops: readonly [number, number][],
): ProjectCoordLayerStyle {
  if (!showAll && !showMissing) {
    return {
      mode: 'hidden',
      visible: false,
      filter: null,
      iconImage: PROJECT_COORD_NORMAL_ICON_IMAGE_EXPR,
      iconSize: buildProjectsNormalIconSizeExpr(normalStops),
      symbolSortKey: 0,
      iconOpacity: 1,
    };
  }
  if (showAll && !showMissing) {
    return {
      mode: 'all',
      visible: true,
      filter: null,
      iconImage: PROJECT_COORD_NORMAL_ICON_IMAGE_EXPR,
      iconSize: buildProjectsNormalIconSizeExpr(normalStops),
      symbolSortKey: 0,
      iconOpacity: 1,
    };
  }
  if (!showAll && showMissing) {
    return {
      mode: 'only-missing',
      visible: true,
      filter: PROJECT_COORD_ONLY_MISSING_FILTER,
      iconImage: PROJECT_COORD_NORMAL_ICON_IMAGE_EXPR,
      iconSize: buildProjectsNormalIconSizeExpr(normalStops),
      symbolSortKey: 0,
      iconOpacity: 1,
    };
  }
  return {
    mode: 'all-highlight-missing',
    visible: true,
    filter: null,
    iconImage: PROJECT_COORD_HIGHLIGHT_MISSING_ICON_IMAGE_EXPR,
    iconSize: buildProjectsHighlightMissingIconSizeExpr(
      normalStops,
      pendingStops,
    ),
    symbolSortKey: PROJECT_COORD_HIGHLIGHT_MISSING_SORT_KEY_EXPR,
    iconOpacity: PROJECT_COORD_HIGHLIGHT_MISSING_OPACITY_EXPR,
  };
}

const BACKHAUL_ONLY_MISSING_FILTER: maplibregl.FilterSpecification = [
  '==',
  ['get', 'isMissing'],
  1,
];

const BACKHAUL_HIGHLIGHT_MISSING_ICON_IMAGE_EXPR: maplibregl.ExpressionSpecification =
  [
    'case',
    ['==', ['get', 'isMissing'], 1],
    ['get', 'pendingIconKey'],
    ['get', 'iconKey'],
  ];

const BACKHAUL_HIGHLIGHT_MISSING_SORT_KEY_EXPR: maplibregl.ExpressionSpecification =
  ['case', ['==', ['get', 'isMissing'], 1], 1, 0];

const BACKHAUL_HIGHLIGHT_MISSING_OPACITY_EXPR: maplibregl.ExpressionSpecification =
  ['case', ['==', ['get', 'isMissing'], 1], 1, 0.4];

function buildBackhaulHighlightMissingIconSizeExpr(
  normalStops: readonly [number, number][],
  pendingStops: readonly [number, number][],
): maplibregl.ExpressionSpecification {
  const expr: unknown[] = ['interpolate', ['linear'], ['zoom']];
  const len = Math.min(normalStops.length, pendingStops.length);
  for (let i = 0; i < len; i++) {
    expr.push(normalStops[i][0], [
      'case',
      ['==', ['get', 'isMissing'], 1],
      pendingStops[i][1],
      normalStops[i][1],
    ]);
  }
  return expr as maplibregl.ExpressionSpecification;
}

export function resolveBackhaulProjectsLayerStyle(
  showAll: boolean,
  showMissing: boolean,
  normalStops: readonly [number, number][],
  pendingStops: readonly [number, number][],
): ProjectCoordLayerStyle {
  if (!showAll && !showMissing) {
    return {
      mode: 'hidden',
      visible: false,
      filter: null,
      iconImage: PROJECT_COORD_NORMAL_ICON_IMAGE_EXPR,
      iconSize: buildProjectsNormalIconSizeExpr(normalStops),
      symbolSortKey: 0,
      iconOpacity: 1,
    };
  }
  if (showAll && !showMissing) {
    return {
      mode: 'all',
      visible: true,
      filter: null,
      iconImage: PROJECT_COORD_NORMAL_ICON_IMAGE_EXPR,
      iconSize: buildProjectsNormalIconSizeExpr(normalStops),
      symbolSortKey: 0,
      iconOpacity: 1,
    };
  }
  if (!showAll && showMissing) {
    return {
      mode: 'only-missing',
      visible: true,
      filter: BACKHAUL_ONLY_MISSING_FILTER,
      iconImage: PROJECT_COORD_NORMAL_ICON_IMAGE_EXPR,
      iconSize: buildProjectsNormalIconSizeExpr(normalStops),
      symbolSortKey: 0,
      iconOpacity: 1,
    };
  }
  return {
    mode: 'all-highlight-missing',
    visible: true,
    filter: null,
    iconImage: BACKHAUL_HIGHLIGHT_MISSING_ICON_IMAGE_EXPR,
    iconSize: buildBackhaulHighlightMissingIconSizeExpr(
      normalStops,
      pendingStops,
    ),
    symbolSortKey: BACKHAUL_HIGHLIGHT_MISSING_SORT_KEY_EXPR,
    iconOpacity: BACKHAUL_HIGHLIGHT_MISSING_OPACITY_EXPR,
  };
}

export interface FlyToTarget {
  lat: number;
  lon: number;
  zoom?: number;
  token: number | string;
}

export const CODE_HIGHLIGHT_DURATION_MS = 10_000;
export const ANTENNA_LONG_PRESS_DURATION_MS = 500;
export const ANTENNA_LONG_PRESS_MOVE_TOLERANCE_PX = 10;

export interface HighlightedAntennaTarget {
  /** Antena localizada mediante el buscador específico por código o fijada por pulsación prolongada */
  antenna: AntennaRecord;
  /** Código exacto o absorbido (`gid` / `mergedGids`) que originó la localización */
  matchedCode: string;
  /** Token único de disparo para reiniciar el temporizador de 10 s o identificar el resaltado activo */
  token: string;
  /** Marca temporal de inicio en milisegundos (`Date.now()`) */
  startedAt: number;
  /** Marca temporal de expiración en milisegundos (`startedAt + CODE_HIGHLIGHT_DURATION_MS`), o `null` si es permanente */
  expiresAt: number | null;
  /** Si es `true`, el resaltado permanece activo indefinidamente hasta volver a pulsar la antena o pulsar Atrás */
  permanent?: boolean;
}

export interface RadarPoint {
  lat: number;
  lon: number;
  label?: string;
  radiusKm?: number;
}

export const MAX_MEASURE_POINTS = 10;

export type ClusteringLevel = 'none' | 'normal' | 'high' | 'max';

export interface ClusteringLevelOption {
  id: ClusteringLevel;
  label: string;
  description: string;
  cluster: boolean;
  clusterMaxZoom: number;
  clusterRadius: number;
}

export const DEFAULT_CLUSTERING_LEVEL: ClusteringLevel = 'max';

export const CLUSTERING_LEVEL_OPTIONS: readonly ClusteringLevelOption[] = [
  {
    id: 'none',
    label: 'Ninguno',
    description: 'Mostrar antenas sin agrupar al alejar',
    cluster: false,
    clusterMaxZoom: 12,
    clusterRadius: 46,
  },
  {
    id: 'normal',
    label: 'Normal',
    description: 'Agrupación estándar al alejar el mapa',
    cluster: true,
    clusterMaxZoom: 12,
    clusterRadius: 46,
  },
  {
    id: 'high',
    label: 'Alto',
    description: 'Agrupación algo mayor al alejar el mapa',
    cluster: true,
    clusterMaxZoom: 13,
    clusterRadius: 68,
  },
  {
    id: 'max',
    label: 'Máximo',
    description: 'Agrupación máxima al alejar el mapa',
    cluster: true,
    clusterMaxZoom: 14,
    clusterRadius: 100,
  },
];

export function getClusteringLevelConfig(
  level: ClusteringLevel,
): ClusteringLevelOption {
  return (
    CLUSTERING_LEVEL_OPTIONS.find((option) => option.id === level) ??
    CLUSTERING_LEVEL_OPTIONS.find(
      (option) => option.id === DEFAULT_CLUSTERING_LEVEL,
    ) ??
    CLUSTERING_LEVEL_OPTIONS[CLUSTERING_LEVEL_OPTIONS.length - 1]
  );
}

export type Carteles5gMode = 'hide' | 'show' | 'exclusive';

export interface Carteles5gModeOption {
  id: Carteles5gMode;
  label: string;
  description: string;
}

export const DEFAULT_CARTELES_5G_MODE: Carteles5gMode = 'show';

export const CARTELES_5G_MODE_OPTIONS: readonly Carteles5gModeOption[] = [
  {
    id: 'hide',
    label: 'Ocultar',
    description:
      'Ocultar Carteles 5G de Telefónica en el mapa y descontarlos de los contadores',
  },
  {
    id: 'show',
    label: 'Mostrar',
    description: 'Mostrar Carteles 5G junto al resto de antenas en el mapa',
  },
  {
    id: 'exclusive',
    label: 'Exclusivo',
    description:
      'Mostrar únicamente los Carteles 5G en el mapa y en los contadores',
  },
];

export function getCarteles5gModeConfig(
  mode: Carteles5gMode,
): Carteles5gModeOption {
  return (
    CARTELES_5G_MODE_OPTIONS.find((option) => option.id === mode) ??
    CARTELES_5G_MODE_OPTIONS.find(
      (option) => option.id === DEFAULT_CARTELES_5G_MODE,
    ) ??
    CARTELES_5G_MODE_OPTIONS[1]
  );
}

export type MicrosMode = 'hide' | 'show' | 'exclusive';

export interface MicrosModeOption {
  id: MicrosMode;
  label: string;
  description: string;
}

export const DEFAULT_MICROS_MODE: MicrosMode = 'show';

export const MICROS_MODE_OPTIONS: readonly MicrosModeOption[] = [
  {
    id: 'hide',
    label: 'Ocultar',
    description:
      'Ocultar antenas Micro en el mapa y descontarlas de los contadores',
  },
  {
    id: 'show',
    label: 'Mostrar',
    description: 'Mostrar antenas Micro junto al resto de antenas en el mapa',
  },
  {
    id: 'exclusive',
    label: 'Exclusivo',
    description:
      'Mostrar únicamente las antenas Micro en el mapa y en los contadores',
  },
];

export function getMicrosModeConfig(mode: MicrosMode): MicrosModeOption {
  return (
    MICROS_MODE_OPTIONS.find((option) => option.id === mode) ??
    MICROS_MODE_OPTIONS.find(
      (option) => option.id === DEFAULT_MICROS_MODE,
    ) ??
    MICROS_MODE_OPTIONS[1]
  );
}

export interface MeasurePoint {
  lat: number;
  lon: number;
  label?: string;
}

export interface NearestAntennaResult extends AntennaRecord {
  distanceKm: number;
  bearingDeg: number;
  cardinal: string;
}

export interface AntenasMapProps {
  /** Lista filtrada de antenas a renderizar en MapLibre */
  antenas: AntennaRecord[];
  /** Antena actualmente seleccionada para panel de detalle y resaltado */
  selectedAntenna: AntennaRecord | null;
  /** Callback al hacer clic en una antena o limpiar selección */
  onSelectAntenna: (antenna: AntennaRecord | null) => void;
  /** Estilo de OpenFreeMap activo */
  styleId: OpenFreeMapStyleOption['id'];
  /** Cambiar el estilo de OpenFreeMap */
  onStyleChange: (styleId: OpenFreeMapStyleOption['id']) => void;
  /** Mostrar líneas oficiales de transporte público (Metro, Metro Ligero y Cercanías) en Google Maps (por defecto true) */
  showGoogleTransit?: boolean;
  /** Alternar la capa oficial de transporte público en Google Maps */
  onToggleShowGoogleTransit?: () => void;
  /** Activar el modo oscuro independiente para la capa Google Maps estándar (por defecto false) */
  googleDarkMode?: boolean;
  /** Alternar el modo oscuro independiente para la capa Google Maps estándar */
  onToggleGoogleDarkMode?: () => void;
  /** Coordenadas a las que desplazar la cámara cuando cambia `token` */
  flyToTarget?: FlyToTarget | null;
  /** Puntos seleccionados (0..10 puntos, hasta `MAX_MEASURE_POINTS`) para medir distancia en el mapa */
  measurePoints?: MeasurePoint[];
  /** Actualizar o limpiar los puntos de medición (`0..10` puntos) */
  onMeasurePointsChange?: (points: MeasurePoint[]) => void;
  /** Si está activo el modo "Medir en mapa" (seleccionar `0..10` puntos) */
  measureModeActive?: boolean;
  /** Activar/desactivar el modo "Medir en mapa" */
  onToggleMeasureMode?: () => void;
  /** Si el movimiento 3D / inclinación vertical del mapa está bloqueado (por defecto true al cargar) */
  lock3dPitch?: boolean;
  /** Alternar bloqueo de movimiento 3D / inclinación vertical del mapa */
  onToggleLock3dPitch?: () => void;
  /** Si está activo el modo Cementerio (visualizar únicamente antenas eliminadas en el mapa) */
  cemeteryMode?: boolean;
  /** Alternar el modo Cementerio en el mapa */
  onToggleCemeteryMode?: () => void;
  /** Si está activa la visualización directa de bandas de frecuencia bajo cada antena en el mapa */
  showBandsOnMap?: boolean;
  /** Alternar la visualización directa de bandas de frecuencia en el mapa */
  onToggleShowBandsOnMap?: () => void;
  /** Nivel de agrupación en clústeres al alejar el mapa ('none' | 'normal' | 'high' | 'max', por defecto 'max') */
  clusteringLevel?: ClusteringLevel;
  /** Cambiar el nivel de agrupación en clústeres del mapa */
  onClusteringLevelChange?: (level: ClusteringLevel) => void;
  /** Modo de visualización/filtrado de Carteles 5G ('hide' | 'show' | 'exclusive', por defecto 'show') */
  carteles5gMode?: Carteles5gMode;
  /** Cambiar el modo de Carteles 5G en el mapa */
  onCarteles5gModeChange?: (mode: Carteles5gMode) => void;
  /** Modo de visualización/filtrado de Micros ('hide' | 'show' | 'exclusive', por defecto 'show') */
  microsMode?: MicrosMode;
  /** Cambiar el modo de Micros en el mapa */
  onMicrosModeChange?: (mode: MicrosMode) => void;
  /** Fases activas de UNICO 5G mostradas y consideradas en el mapa (por defecto [1, 2]) */
  activeUnicoFases?: readonly UnicoFase[];
  /** Alternar una fase específica (1 o 2) del programa UNICO 5G */
  onToggleUnicoFase?: (fase: UnicoFase) => void;
  /** Mapa O(1) de antenas reales seleccionadas como declaración del programa UNICO 5G */
  unicoDeclaredById?: ReadonlyMap<string, UnicoDeclaredRealAntennaMatch>;
  /** Si el resaltado visual en mapa de antenas seleccionadas como declaración UNICO 5G está activo (por defecto true) */
  highlightUnicoDeclared?: boolean;
  /** Alternar el resaltado visual en mapa de antenas seleccionadas como declaración UNICO 5G */
  onToggleHighlightUnicoDeclared?: () => void;
  /** Catálogo completo de coordenadas oficiales exactas de los proyectos UNICO 5G (9.291 ubicaciones) */
  unicoProjects?: readonly UnicoAntennaRecord[];
  /** Máscaras de bits 5G alineadas con `unicoProjects` para mostrar estado declarado/pendiente */
  unicoDeclaredMasks?: Uint16Array | null;
  /** Si está activa la capa de puntos con las coordenadas oficiales exactas de los proyectos UNICO 5G (por defecto false) */
  showUnicoProjects?: boolean;
  /** Alternar la visibilidad de los puntos de coordenadas oficiales exactas de los proyectos UNICO 5G */
  onToggleShowUnicoProjects?: () => void;
  /** Si está activa la opción "FALTAN" para mostrar o resaltar proyectos UNICO 5G sin declarar (por defecto false) */
  showUnicoMissingProjects?: boolean;
  /** Alternar la visualización o resaltado de proyectos UNICO 5G sin declarar ("FALTAN") */
  onToggleShowUnicoMissingProjects?: () => void;
  /** Empresas seleccionadas para mostrar en la capa de chinchetas de proyectos UNICO 5G */
  unicoProjectOperators?: readonly UnicoOperatorKey[];
  /** Actualizar las empresas seleccionadas en la capa de chinchetas de proyectos UNICO 5G */
  onUnicoProjectOperatorsChange?: (ops: UnicoOperatorKey[]) => void;
  /** Enfocar y abrir ficha de una antena real emparejada desde una coordenada UNICO 5G (incluso si está filtrada o a <= 1.200 m) */
  onFocusUnicoMatchedAntenna?: (antennaId: string) => void;
  /** Mapa O(1) de antenas reales seleccionadas como declaración del programa 5G Redes Muy Rurales */
  rmrDeclaredById?: ReadonlyMap<string, RedesMuyRuralesDeclaredRealAntennaMatch>;
  /** Si el resaltado visual en mapa de antenas seleccionadas como declaración 5G Redes Muy Rurales está activo (por defecto true) */
  highlightRmrDeclared?: boolean;
  /** Alternar el resaltado visual en mapa de antenas seleccionadas como declaración 5G Redes Muy Rurales */
  onToggleHighlightRmrDeclared?: () => void;
  /** Catálogo completo de coordenadas oficiales exactas de los proyectos 5G Redes Muy Rurales */
  rmrProjects?: readonly RedesMuyRuralesAntennaRecord[];
  /** Máscaras de bits 5G alineadas con `rmrProjects` para mostrar estado declarado/pendiente */
  rmrDeclaredMasks?: Uint16Array | null;
  /** Si está activa la capa de puntos con las coordenadas oficiales exactas de los proyectos 5G Redes Muy Rurales (por defecto false) */
  showRmrProjects?: boolean;
  /** Alternar la visibilidad de los puntos de coordenadas oficiales exactas de los proyectos 5G Redes Muy Rurales */
  onToggleShowRmrProjects?: () => void;
  /** Si está activa la opción "FALTAN" para mostrar o resaltar proyectos 5G Redes Muy Rurales sin declarar (por defecto false) */
  showRmrMissingProjects?: boolean;
  /** Alternar la visualización o resaltado de proyectos 5G Redes Muy Rurales sin declarar ("FALTAN") */
  onToggleShowRmrMissingProjects?: () => void;
  /** Empresas seleccionadas para mostrar en la capa de chinchetas de proyectos 5G Redes Muy Rurales */
  rmrProjectOperators?: readonly RedesMuyRuralesOperatorKey[];
  /** Actualizar las empresas seleccionadas en la capa de chinchetas de proyectos 5G Redes Muy Rurales */
  onRmrProjectOperatorsChange?: (ops: RedesMuyRuralesOperatorKey[]) => void;
  /** Enfocar y abrir ficha de una antena real emparejada desde una coordenada 5G Redes Muy Rurales */
  onFocusRmrMatchedAntenna?: (antennaId: string) => void;
  /** Mapa O(1) de antenas reales enlazadas con el programa UNICO 5G Backhaul (≤ 500 m, Telefónica y Orange+Totem) */
  backhaulDeclaredById?: ReadonlyMap<string, UnicoBackhaulDeclaredMatch>;
  /** Si el resaltado visual concéntrico amarillo de antenas enlazadas con UNICO 5G Backhaul está activo (por defecto true) */
  highlightUnicoBackhaul?: boolean;
  /** Alternar el resaltado visual de antenas enlazadas con UNICO 5G Backhaul */
  onToggleHighlightUnicoBackhaul?: () => void;
  /** Catálogo completo de ubicaciones oficiales de UNICO 5G Backhaul (8.156 emplazamientos) */
  backhaulProjects?: readonly UnicoBackhaulSite[];
  /** Conjunto de IDs de proyectos UNICO 5G Backhaul enlazados con una antena real */
  backhaulDeclaredProjectIds?: ReadonlySet<string>;
  /** Mapa `projectId -> antennaId` de enlaces UNICO 5G Backhaul resueltos */
  backhaulMatchedAntennaIdByProjectId?: ReadonlyMap<string, string>;
  /** GeoJSON precomputado de pines UNICO 5G Backhaul (opcional; si se omite se construye en AntenasMap) */
  backhaulProjectsGeoJson?: FeatureCollection<
    Point,
    UnicoBackhaulFeatureProperties
  >;
  /** Si está activa la capa de pines con ubicaciones oficiales de UNICO 5G Backhaul (por defecto false) */
  showUnicoBackhaulProjects?: boolean;
  /** Alternar la visibilidad de los pines de ubicaciones oficiales de UNICO 5G Backhaul */
  onToggleShowUnicoBackhaulProjects?: () => void;
  /** Si está activa la opción "FALTAN" para mostrar o resaltar emplazamientos Backhaul de Telefónica y Orange (+ Totem) sin declarar (por defecto false) */
  showUnicoBackhaulMissingProjects?: boolean;
  /** Alternar la visualización o resaltado de emplazamientos Backhaul sin declarar ("FALTAN") */
  onToggleShowUnicoBackhaulMissingProjects?: () => void;
  /** Empresas seleccionadas para mostrar en la capa de chinchetas de proyectos UNICO 5G Backhaul */
  backhaulProjectOperators?: readonly UnicoBackhaulOperatorKey[];
  /** Actualizar las empresas seleccionadas en la capa de chinchetas de proyectos UNICO 5G Backhaul */
  onBackhaulProjectOperatorsChange?: (ops: UnicoBackhaulOperatorKey[]) => void;
  /** Enfocar y abrir ficha de una antena real enlazada desde un pin UNICO 5G Backhaul */
  onFocusBackhaulMatchedAntenna?: (antennaId: string) => void;
  /** Antena resaltada en el mapa (temporal de 10 s tras búsqueda por código o permanente por pulsación prolongada) */
  highlightedAntenna?: HighlightedAntennaTarget | null;
  /** Activar o alternar el resaltado permanente de una antena al mantenerla pulsada */
  onTogglePermanentHighlight?: (
    antenna: AntennaRecord,
    siteMemberIds?: readonly string[],
  ) => void;
  /** Quitar el resaltado activo (por ejemplo, al volver a pulsar una antena resaltada permanentemente) */
  onClearHighlightedAntenna?: () => void;
  /** Mapa O(1) de máscaras de 11 bits de bandas RF por ID de antena */
  bandCodeMasksById?: ReadonlyMap<string, number>;
  /** IDs de las antenas "N78+" (Movistar con N78 en emplazamiento compartido con DIGI) del dataset completo, para que la tarjeta de bandas siga mostrando "N78+" aunque la antena de DIGI esté oculta por filtros */
  n78PlusAntennaIds?: ReadonlySet<string>;
  /** Mapa O(1) de máscaras de 11 bits de bandas nuevas por ID de antena (solo activo con el filtro NOVEDADES/AÑO) */
  novedadBandMasksById?: ReadonlyMap<string, number>;
  /** Mapa O(1) de máscaras de 11 bits de bandas declaradas únicamente tras el año final del filtro AÑO (fondo gris en tarjetas de bandas) */
  futureBandMasksById?: ReadonlyMap<string, number>;
  /** IDs de antenas totalmente nuevas declaradas en el periodo activo de NOVEDADES/AÑO (borde verde fosforito en círculo y tarjeta de bandas) */
  newAntennaIds?: ReadonlySet<string>;
  /** Índice precomputado de componentes conectados `< 18 m` del dataset base */
  colocatedSiteIndex?: ColocatedSiteIndex;
  /** Si `unico-5g.json` sigue cargando sin emparejamientos resueltos (coalescencia del primer `setData`) */
  isUnicoDeclaredPending?: boolean;
  /** Si `redes-muy-rurales-5g.json` sigue cargando sin emparejamientos resueltos (coalescencia del primer `setData`) */
  isRmrDeclaredPending?: boolean;
  /** Si `unico-backhaul.json` sigue cargando sin emparejamientos resueltos (coalescencia del primer `setData`) */
  isBackhaulDeclaredPending?: boolean;
}

export type PinMenuProgram = 'unico' | 'rmr' | 'backhaul';

export interface PinPopoverAnchorRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

export interface PinPopoverPosition {
  top: number;
  left: number;
  placement: 'top' | 'bottom';
  maxHeight: number;
}

export function computePinOperatorsPopoverPosition(
  anchorRect: PinPopoverAnchorRect,
  viewportWidth: number,
  viewportHeight: number,
  itemCount: number,
): PinPopoverPosition {
  const padding = 10;
  const gap = 8;
  const popoverWidth = Math.min(238, Math.max(180, viewportWidth - padding * 2));
  const estimatedHeight = Math.min(
    Math.max(132, 94 + itemCount * 34),
    Math.max(132, viewportHeight - padding * 2),
  );

  const spaceAbove = anchorRect.top - padding - gap;
  const spaceBelow = viewportHeight - anchorRect.bottom - padding - gap;

  const placement: 'top' | 'bottom' =
    spaceAbove >= estimatedHeight || spaceAbove >= spaceBelow ? 'top' : 'bottom';

  const availableVertical = Math.max(
    120,
    placement === 'top' ? spaceAbove : spaceBelow,
  );
  const effectiveHeight = Math.min(estimatedHeight, availableVertical);

  const anchorCenterX = anchorRect.left + anchorRect.width / 2;
  const minLeft = padding;
  const maxLeft = Math.max(padding, viewportWidth - popoverWidth - padding);
  const left = Math.round(
    Math.min(Math.max(anchorCenterX - popoverWidth / 2, minLeft), maxLeft),
  );

  const rawTop =
    placement === 'top'
      ? anchorRect.top - gap - effectiveHeight
      : anchorRect.bottom + gap;
  const minTop = padding;
  const maxTop = Math.max(padding, viewportHeight - effectiveHeight - padding);
  const top = Math.round(Math.min(Math.max(rawTop, minTop), maxTop));

  return {
    top,
    left,
    placement,
    maxHeight: Math.round(Math.max(120, availableVertical)),
  };
}
