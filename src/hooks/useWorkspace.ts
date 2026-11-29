import { createContext, useContext } from 'react';
import type {
  AntennaRecord,
  OpenFreeMapStyleOption,
  OperatorKey,
} from '../types/antena';
import type {
  ClusteringLevel,
  FlyToTarget,
  HighlightedAntennaTarget,
  MeasurePoint,
  RadarPoint,
} from '../types/map';

export type ThemeMode = 'light' | 'dark';
export type ViewMode = 'mobile' | 'desktop';

export const VIEW_MODE_STORAGE_KEY = 'radiomapa-view-mode';
export const MOBILE_VIEW_MEDIA_QUERY = '(max-width: 860px)';
export const DEFAULT_VIEWPORT_CONTENT =
  'width=device-width, initial-scale=1.0, viewport-fit=cover';
export const DESKTOP_VIEWPORT_CONTENT = 'width=1280, viewport-fit=cover';
const DESKTOP_VIEWPORT_MIN_WIDTH = 1280;

export function readStoredViewMode(
  storage?: Pick<Storage, 'getItem'> | null,
): ViewMode | null {
  try {
    const targetStorage =
      storage === undefined
        ? typeof window !== 'undefined'
          ? window.localStorage
          : null
        : storage;
    const saved = targetStorage?.getItem(VIEW_MODE_STORAGE_KEY);
    if (saved === 'mobile' || saved === 'desktop') {
      return saved;
    }
  } catch {
    // Ignorar errores de acceso a localStorage (modo privado / restricciones)
  }
  return null;
}

export function resolveEffectiveViewMode(
  override: ViewMode | null,
  isViewportMobile: boolean,
): ViewMode {
  if (override === 'mobile' || override === 'desktop') {
    return override;
  }
  return isViewportMobile ? 'mobile' : 'desktop';
}

export function resolveViewportMetaContent(
  override: ViewMode | null,
  screenWidth?: number,
): string {
  if (
    override === 'desktop' &&
    typeof screenWidth === 'number' &&
    Number.isFinite(screenWidth) &&
    screenWidth > 0 &&
    screenWidth < DESKTOP_VIEWPORT_MIN_WIDTH
  ) {
    return DESKTOP_VIEWPORT_CONTENT;
  }
  return DEFAULT_VIEWPORT_CONTENT;
}

export interface WorkspaceContextValue {
  theme: ThemeMode;
  toggleTheme: () => void;
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  toggleViewMode: () => void;
  isMobileView: boolean;
  styleId: OpenFreeMapStyleOption['id'];
  setStyleId: (id: OpenFreeMapStyleOption['id']) => void;

  /* Filtros compartidos */
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  selectedComunidad: string;
  setSelectedComunidad: (ccaa: string) => void;
  selectedProvince: string;
  setSelectedProvince: (prov: string) => void;
  selectedBands: string[];
  toggleBand: (band: string) => void;
  clearBands: () => void;
  exclusiveBands: boolean;
  setExclusiveBands: (exclusive: boolean) => void;
  onlyUnicoDeclared: boolean;
  setOnlyUnicoDeclared: (only: boolean) => void;
  activeOperators: OperatorKey[];
  toggleOperator: (op: OperatorKey) => void;
  selectAllOperators: () => void;
  clearAllOperators: () => void;
  resetAllFilters: () => void;
  hasActiveFilters: boolean;

  /* Selección, Cámara y Radar */
  selectedAntenna: AntennaRecord | null;
  setSelectedAntenna: (ant: AntennaRecord | null) => void;
  highlightedAntenna: HighlightedAntennaTarget | null;
  highlightAntennaTimed: (
    antenna: AntennaRecord,
    matchedCode?: string,
    durationMs?: number,
  ) => void;
  togglePermanentHighlight: (
    antenna: AntennaRecord,
    siteMemberIds?: readonly string[],
  ) => void;
  clearHighlightedAntenna: () => void;
  flyToTarget: FlyToTarget | null;
  triggerFlyTo: (lat: number, lon: number, zoom?: number) => void;
  radarPoint: RadarPoint | null;
  setRadarPoint: (point: RadarPoint | null) => void;
  radarRadiusKm: number;
  setRadarRadiusKm: (radiusKm: number) => void;
  radarModeActive: boolean;
  setRadarModeActive: (active: boolean) => void;
  toggleRadarMode: () => void;

  /* Medición de distancia entre 2 puntos en el mapa */
  measurePoints: MeasurePoint[];
  setMeasurePoints: (points: MeasurePoint[]) => void;
  clearMeasurement: () => void;
  measureModeActive: boolean;
  setMeasureModeActive: (active: boolean) => void;
  toggleMeasureMode: () => void;

  /* Visualización directa de bandas de frecuencia en el mapa */
  showBandsOnMap: boolean;
  setShowBandsOnMap: (show: boolean) => void;
  toggleShowBandsOnMap: () => void;

  /* Nivel de agrupación cartográfica (clustering) en el mapa */
  clusteringLevel: ClusteringLevel;
  setClusteringLevel: (level: ClusteringLevel) => void;

  /* Resaltado visual de antenas seleccionadas como declaración UNICO 5G */
  highlightUnicoDeclared: boolean;
  setHighlightUnicoDeclared: (highlight: boolean) => void;
  toggleHighlightUnicoDeclared: () => void;

  /* Capa de coordenadas oficiales exactas de proyectos UNICO 5G (9.291 ubicaciones) */
  showUnicoProjects: boolean;
  setShowUnicoProjects: (show: boolean) => void;
  toggleShowUnicoProjects: () => void;

  /* Menú deslizable de secciones y apariencia */
  sectionsMenuOpen: boolean;
  setSectionsMenuOpen: (open: boolean) => void;
  toggleSectionsMenu: () => void;

  /* Geolocalización GPS */
  gpsLoading: boolean;
  gpsError: string | null;
  requestGpsLocation: (flyOnSuccess?: boolean) => void;

  /* Acciones cruzadas entre vistas */
  focusAntennaOnMap: (ant: AntennaRecord) => void;
  jumpToCoordinates: (lat: number, lon: number, label?: string) => void;
}

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(
  null,
);

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace debe utilizarse dentro de WorkspaceProvider');
  }
  return ctx;
}
