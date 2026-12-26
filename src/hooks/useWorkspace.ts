import { createContext, useContext } from 'react';
import {
  DEFAULT_GOOGLE_DARK_ENABLED,
  type AntennaRecord,
  type OpenFreeMapStyleOption,
  type OperatorKey,
} from '../types/antena';
import type {
  Carteles5gMode,
  ClusteringLevel,
  FlyToTarget,
  HighlightedAntennaTarget,
  MeasurePoint,
  MicrosMode,
} from '../types/map';
import type { RedesMuyRuralesOperatorKey } from '../types/redesMuyRurales5g';
import type { UnicoFase, UnicoOperatorKey } from '../types/unico5g';
import type { UnicoBackhaulOperatorKey } from '../types/unicoBackhaul';
import type { NovedadesDateRange } from '../utils/novedadesMapFilter';
import type { DeclarationYearRange } from '../utils/yearMapFilter';

export type ThemeMode = 'light' | 'dark';
export type ViewMode = 'mobile' | 'desktop';

export const VIEW_MODE_STORAGE_KEY = 'radiomapa-view-mode';
export const GOOGLE_DARK_STORAGE_KEY = 'radiomapa-google-dark';
export const MOBILE_VIEW_MEDIA_QUERY = '(max-width: 860px)';
export const DEFAULT_VIEWPORT_CONTENT =
  'width=device-width, initial-scale=1.0, viewport-fit=cover';
export const DESKTOP_VIEWPORT_CONTENT = 'width=1280, viewport-fit=cover';
const DESKTOP_VIEWPORT_MIN_WIDTH = 1280;

export function resolveInitialGoogleDark(
  savedValue?: string | null,
): boolean {
  if (savedValue === 'true' || savedValue === '1') {
    return true;
  }
  if (savedValue === 'false' || savedValue === '0') {
    return false;
  }
  return DEFAULT_GOOGLE_DARK_ENABLED;
}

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
  toggleViewMode: () => void;
  isMobileView: boolean;
  styleId: OpenFreeMapStyleOption['id'];
  setStyleId: (id: OpenFreeMapStyleOption['id']) => void;
  showGoogleTransit: boolean;
  toggleShowGoogleTransit: () => void;
  googleDarkMode: boolean;
  toggleGoogleDarkMode: () => void;

  /* Filtros compartidos */
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  selectedComunidad: string;
  setSelectedComunidad: (ccaa: string) => void;
  selectedComunidades: string[];
  setSelectedComunidades: (ccaas: string[]) => void;
  toggleComunidad: (ccaa: string) => void;
  clearComunidades: () => void;
  selectedProvince: string;
  setSelectedProvince: (prov: string) => void;
  selectedProvinces: string[];
  setSelectedProvinces: (provs: string[]) => void;
  toggleProvince: (prov: string) => void;
  clearProvinces: () => void;
  selectedBands: string[];
  toggleBand: (band: string) => void;
  clearBands: () => void;
  exclusiveBands: boolean;
  setExclusiveBands: (exclusive: boolean) => void;
  matchAllBands?: boolean;
  setMatchAllBands?: (matchAll: boolean) => void;
  excludeBands: boolean;
  setExcludeBands: (exclude: boolean) => void;
  onlyNovedades: boolean;
  setOnlyNovedades: (only: boolean) => void;
  novedadesDateRange: NovedadesDateRange | null;
  setNovedadesDateRange: (range: NovedadesDateRange | null) => void;
  novedadesOnlyNewAntennas: boolean;
  setNovedadesOnlyNewAntennas: (onlyNew: boolean) => void;
  declarationYearRange: DeclarationYearRange | null;
  setDeclarationYearRange: (range: DeclarationYearRange | null) => void;
  yearOnlyNewAntennas: boolean;
  setYearOnlyNewAntennas: (onlyNew: boolean) => void;
  yearShowAllAntennas: boolean;
  setYearShowAllAntennas: (showAll: boolean) => void;
  carteles5gMode: Carteles5gMode;
  setCarteles5gMode: (mode: Carteles5gMode) => void;
  microsMode: MicrosMode;
  setMicrosMode: (mode: MicrosMode) => void;
  onlyUnicoDeclared: boolean;
  setOnlyUnicoDeclared: (only: boolean) => void;
  activeUnicoFases: UnicoFase[];
  toggleUnicoFase: (fase: UnicoFase) => void;
  onlyRedesMuyRuralesDeclared: boolean;
  setOnlyRedesMuyRuralesDeclared: (only: boolean) => void;
  onlyUnicoBackhaulDeclared?: boolean;
  setOnlyUnicoBackhaulDeclared?: (only: boolean) => void;
  activeOperators: OperatorKey[];
  toggleOperator: (op: OperatorKey) => void;
  selectAllOperators: () => void;
  clearAllOperators: () => void;
  resetAllFilters: () => void;
  hasActiveFilters: boolean;

  /* Selección y Cámara */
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

  /* Medición de distancia entre puntos en el mapa */
  measurePoints: MeasurePoint[];
  setMeasurePoints: (points: MeasurePoint[]) => void;
  measureModeActive: boolean;
  toggleMeasureMode: () => void;

  /* Visualización directa de bandas de frecuencia en el mapa */
  showBandsOnMap: boolean;
  toggleShowBandsOnMap: () => void;

  /* Nivel de agrupación cartográfica (clustering) en el mapa */
  clusteringLevel: ClusteringLevel;
  setClusteringLevel: (level: ClusteringLevel) => void;

  /* Resaltado visual de antenas seleccionadas como declaración UNICO 5G */
  highlightUnicoDeclared: boolean;
  toggleHighlightUnicoDeclared: () => void;

  /* Capa de coordenadas oficiales exactas de proyectos UNICO 5G (9.291 ubicaciones) */
  showUnicoProjects: boolean;
  toggleShowUnicoProjects: () => void;

  /* Capa de proyectos UNICO 5G sin declarar ("FALTAN") */
  showUnicoMissingProjects: boolean;
  toggleShowUnicoMissingProjects: () => void;

  /* Resaltado visual de antenas seleccionadas como declaración 5G Redes Muy Rurales */
  highlightRedesMuyRuralesDeclared: boolean;
  toggleHighlightRedesMuyRuralesDeclared: () => void;

  /* Capa de coordenadas oficiales exactas de proyectos 5G Redes Muy Rurales */
  showRedesMuyRuralesProjects: boolean;
  toggleShowRedesMuyRuralesProjects: () => void;

  /* Capa de proyectos 5G Redes Muy Rurales sin declarar ("FALTAN") */
  showRedesMuyRuralesMissingProjects: boolean;
  toggleShowRedesMuyRuralesMissingProjects: () => void;

  /* Resaltado visual de antenas enlazadas con UNICO 5G Backhaul (aro exterior amarillo) */
  highlightUnicoBackhaul?: boolean;
  toggleHighlightUnicoBackhaul?: () => void;

  /* Capa de ubicaciones oficiales de UNICO 5G Backhaul */
  showUnicoBackhaulProjects?: boolean;
  toggleShowUnicoBackhaulProjects?: () => void;

  /* Capa de emplazamientos UNICO 5G Backhaul de Telefónica y Orange (+ Totem) sin declarar ("FALTAN") */
  showUnicoBackhaulMissingProjects?: boolean;
  toggleShowUnicoBackhaulMissingProjects?: () => void;

  /* Empresas seleccionadas en las capas de chinchetas de proyectos */
  unicoProjectOperators?: UnicoOperatorKey[];
  setUnicoProjectOperators?: (ops: UnicoOperatorKey[]) => void;
  rmrProjectOperators?: RedesMuyRuralesOperatorKey[];
  setRmrProjectOperators?: (ops: RedesMuyRuralesOperatorKey[]) => void;
  backhaulProjectOperators?: UnicoBackhaulOperatorKey[];
  setBackhaulProjectOperators?: (ops: UnicoBackhaulOperatorKey[]) => void;

  /* Modo Cementerio: visualizar exclusivamente antenas eliminadas en el mapa */
  cemeteryMode: boolean;
  setCemeteryMode: (active: boolean) => void;
  toggleCemeteryMode: () => void;

  /* Menú deslizable de secciones y apariencia */
  sectionsMenuOpen: boolean;
  setSectionsMenuOpen: (open: boolean) => void;

  /* Coordinación de historial Atrás para el modal de selección territorial ("Región") */
  syncRegionModalHistory: (isOpen: boolean, onBackClose?: () => void) => void;

  /* Acciones cruzadas entre vistas */
  /** `isN78PlusOverride`: la antena es "N78+" (Movistar con N78 compartiendo emplazamiento con DIGI) */
  focusAntennaOnMap: (
    ant: AntennaRecord,
    isMicroOverride?: boolean,
    isN78PlusOverride?: boolean,
    options?: FocusAntennaOnMapOptions,
  ) => void;
}

export interface FocusAntennaOnMapOptions {
  /** Si es `true`, ignora `declarationYearRange` del cierre actual (p. ej. si el llamador acaba de limpiarlo) */
  ignoreDeclarationYearRange?: boolean;
  /** Si es `true`, omite la comprobación y el borrado de bandas (ya evaluado con el alcance temporal activo) */
  skipBandsCheck?: boolean;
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
