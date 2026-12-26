import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_GOOGLE_DARK_ENABLED,
  DEFAULT_GOOGLE_TRANSIT_ENABLED,
  DEFAULT_MAP_STYLE_ID,
  OPERATOR_ORDER,
  resolveInitialGoogleTransit,
  resolveInitialMapStyleId,
  type AntennaRecord,
  type OpenFreeMapStyleOption,
  type OperatorKey,
} from '../types/antena';
import {
  CODE_HIGHLIGHT_DURATION_MS,
  DEFAULT_CARTELES_5G_MODE,
  DEFAULT_CLUSTERING_LEVEL,
  DEFAULT_MICROS_MODE,
  type Carteles5gMode,
  type ClusteringLevel,
  type FlyToTarget,
  type HighlightedAntennaTarget,
  type MeasurePoint,
  type MicrosMode,
} from '../types/map';
import {
  RMR_OPERATOR_ORDER,
  type RedesMuyRuralesOperatorKey,
} from '../types/redesMuyRurales5g';
import {
  ALL_UNICO_FASES,
  UNICO_OPERATOR_ORDER,
  type UnicoFase,
  type UnicoOperatorKey,
} from '../types/unico5g';
import {
  UNICO_BACKHAUL_OPERATOR_ORDER,
  type UnicoBackhaulOperatorKey,
} from '../types/unicoBackhaul';
import {
  buildPermanentHighlightHistoryState,
  buildRegionModalHistoryState,
  buildStationCardHistoryState,
  createOverlayHistoryCoordinator,
  createPermanentHighlightTarget,
  isPermanentHighlightedAntenna,
  isSameHighlightedAntennaSite,
  shouldClearPermanentHighlightOnPopState,
  shouldCloseRegionModalOnPopState,
  shouldCloseStationCardOnPopState,
  type OverlayHistoryCoordinator,
} from '../utils/codeHighlight';
import {
  applyN78PlusFilterBit,
  buildSelectedRfBandsMask,
  computeAntennaRfBandMask,
  computeNextActiveOperators,
  isCartel5gAntenna,
  isMicroAntenna,
  matchesAntennaBandsFilter,
  matchesScopedAntennaBandsFilter,
  relaxSmallCellModesForAntenna,
} from '../utils/rfBands';
import type { NovedadesDateRange } from '../utils/novedadesMapFilter';
import { computeNextActiveUnicoFases } from '../utils/unicoProjectsMap';
import {
  antennaHasDeclarationInYearRange,
  computeAntennaYearRangeBandMask,
  normalizeDeclarationYearRange,
  type DeclarationYearRange,
} from '../utils/yearMapFilter';
import { getComunidadAutonomaByProvince } from '../utils/spanishProvinces';
import {
  GOOGLE_DARK_STORAGE_KEY,
  MOBILE_VIEW_MEDIA_QUERY,
  VIEW_MODE_STORAGE_KEY,
  WorkspaceContext,
  readStoredViewMode,
  resolveEffectiveViewMode,
  resolveInitialGoogleDark,
  resolveViewportMetaContent,
  type FocusAntennaOnMapOptions,
  type ThemeMode,
  type ViewMode,
  type WorkspaceContextValue,
} from './useWorkspace';

const THEME_STORAGE_KEY = 'radiomapa-theme';
const MAP_STYLE_STORAGE_KEY = 'radiomapa-map-style';
const GOOGLE_TRANSIT_STORAGE_KEY = 'radiomapa-google-transit';

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function detectInitialViewportMobile(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(MOBILE_VIEW_MEDIA_QUERY).matches;
}

function getInitialStyleId(): OpenFreeMapStyleOption['id'] {
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem(MAP_STYLE_STORAGE_KEY);
    return resolveInitialMapStyleId(saved);
  }
  return DEFAULT_MAP_STYLE_ID;
}

function getInitialGoogleTransit(): boolean {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(GOOGLE_TRANSIT_STORAGE_KEY);
      return resolveInitialGoogleTransit(saved);
    } catch {
      return DEFAULT_GOOGLE_TRANSIT_ENABLED;
    }
  }
  return DEFAULT_GOOGLE_TRANSIT_ENABLED;
}

function getInitialGoogleDark(): boolean {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(GOOGLE_DARK_STORAGE_KEY);
      return resolveInitialGoogleDark(saved);
    } catch {
      return DEFAULT_GOOGLE_DARK_ENABLED;
    }
  }
  return DEFAULT_GOOGLE_DARK_ENABLED;
}

function normalizeCanonicalOperatorSelection<T extends string>(
  ops: readonly T[],
  order: readonly T[],
): T[] {
  if (ops.length === 0) return [];
  const selected = new Set<T>(ops);
  return order.filter((key) => selected.has(key));
}

function normalizeTerritorialSelection(values: readonly string[]): string[] {
  if (values.length === 0) return [];
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (let i = 0; i < values.length; i++) {
    const trimmed = values[i].trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    normalized.push(trimmed);
  }
  return normalized;
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [viewModeOverride, setViewModeOverride] = useState<ViewMode | null>(
    () => readStoredViewMode(),
  );
  const [isViewportMobile, setIsViewportMobile] = useState<boolean>(
    detectInitialViewportMobile,
  );
  const [styleId, setStyleIdState] =
    useState<OpenFreeMapStyleOption['id']>(getInitialStyleId);
  const [showGoogleTransit, setShowGoogleTransitState] = useState<boolean>(
    getInitialGoogleTransit,
  );
  const [googleDarkMode, setGoogleDarkModeState] =
    useState<boolean>(getInitialGoogleDark);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedComunidades, setSelectedComunidadesState] = useState<string[]>(
    [],
  );
  const [selectedProvinces, setSelectedProvincesState] = useState<string[]>([]);
  const selectedComunidad = selectedComunidades[0] ?? '';
  const selectedProvince = selectedProvinces[0] ?? '';
  const [selectedBands, setSelectedBands] = useState<string[]>([]);
  const [exclusiveBands, setExclusiveBandsState] = useState<boolean>(false);
  const [matchAllBands, setMatchAllBandsState] = useState<boolean>(false);
  const [excludeBands, setExcludeBands] = useState<boolean>(false);
  const [onlyNovedades, setOnlyNovedades] = useState<boolean>(false);
  const [novedadesDateRange, setNovedadesDateRange] =
    useState<NovedadesDateRange | null>(null);
  const [novedadesOnlyNewAntennas, setNovedadesOnlyNewAntennas] =
    useState<boolean>(false);
  const [declarationYearRange, setDeclarationYearRangeState] =
    useState<DeclarationYearRange | null>(null);
  const [yearOnlyNewAntennas, setYearOnlyNewAntennasState] =
    useState<boolean>(false);
  const [yearShowAllAntennas, setYearShowAllAntennasState] =
    useState<boolean>(false);
  const [carteles5gMode, setCarteles5gMode] = useState<Carteles5gMode>(
    DEFAULT_CARTELES_5G_MODE,
  );
  const [microsMode, setMicrosMode] = useState<MicrosMode>(DEFAULT_MICROS_MODE);
  const [onlyUnicoDeclared, setOnlyUnicoDeclared] = useState<boolean>(false);
  const [activeUnicoFases, setActiveUnicoFases] = useState<UnicoFase[]>(() => [
    ...ALL_UNICO_FASES,
  ]);
  const [onlyRedesMuyRuralesDeclared, setOnlyRedesMuyRuralesDeclared] =
    useState<boolean>(false);
  const [onlyUnicoBackhaulDeclared, setOnlyUnicoBackhaulDeclared] =
    useState<boolean>(false);
  const [activeOperators, setActiveOperators] = useState<OperatorKey[]>(() => [
    ...OPERATOR_ORDER,
  ]);

  const [selectedAntenna, setSelectedAntennaState] =
    useState<AntennaRecord | null>(null);
  const selectedAntennaRef = useRef<AntennaRecord | null>(null);
  const [highlightedAntenna, setHighlightedAntenna] =
    useState<HighlightedAntennaTarget | null>(null);
  const highlightedAntennaRef = useRef<HighlightedAntennaTarget | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const regionModalOpenRef = useRef<boolean>(false);
  const regionModalCloseCallbackRef = useRef<(() => void) | null>(null);
  const overlayHistoryRef = useRef<OverlayHistoryCoordinator | null>(null);
  const [flyToTarget, setFlyToTarget] = useState<FlyToTarget | null>(null);

  const [measurePoints, setMeasurePoints] = useState<MeasurePoint[]>([]);
  const [measureModeActive, setMeasureModeActive] = useState<boolean>(false);
  const [showBandsOnMap, setShowBandsOnMap] = useState<boolean>(false);
  const [clusteringLevel, setClusteringLevel] = useState<ClusteringLevel>(
    DEFAULT_CLUSTERING_LEVEL,
  );
  const [highlightUnicoDeclared, setHighlightUnicoDeclared] =
    useState<boolean>(true);
  const [showUnicoProjects, setShowUnicoProjects] = useState<boolean>(false);
  const [showUnicoMissingProjects, setShowUnicoMissingProjects] =
    useState<boolean>(false);
  const [
    highlightRedesMuyRuralesDeclared,
    setHighlightRedesMuyRuralesDeclared,
  ] = useState<boolean>(true);
  const [showRedesMuyRuralesProjects, setShowRedesMuyRuralesProjects] =
    useState<boolean>(false);
  const [
    showRedesMuyRuralesMissingProjects,
    setShowRedesMuyRuralesMissingProjects,
  ] = useState<boolean>(false);
  const [highlightUnicoBackhaul, setHighlightUnicoBackhaul] =
    useState<boolean>(true);
  const [showUnicoBackhaulProjects, setShowUnicoBackhaulProjects] =
    useState<boolean>(false);
  const [
    showUnicoBackhaulMissingProjects,
    setShowUnicoBackhaulMissingProjects,
  ] = useState<boolean>(false);
  const [unicoProjectOperators, setUnicoProjectOperatorsState] = useState<
    UnicoOperatorKey[]
  >(() => [...UNICO_OPERATOR_ORDER]);
  const [rmrProjectOperators, setRmrProjectOperatorsState] = useState<
    RedesMuyRuralesOperatorKey[]
  >(() => [...RMR_OPERATOR_ORDER]);
  const [backhaulProjectOperators, setBackhaulProjectOperatorsState] = useState<
    UnicoBackhaulOperatorKey[]
  >(() => [...UNICO_BACKHAUL_OPERATOR_ORDER]);
  const [cemeteryMode, setCemeteryModeState] = useState<boolean>(false);
  const cemeteryModeRef = useRef<boolean>(false);
  const [sectionsMenuOpen, setSectionsMenuOpen] = useState<boolean>(false);

  const viewMode: ViewMode = resolveEffectiveViewMode(
    viewModeOverride,
    isViewportMobile,
  );
  const isMobileView = viewMode === 'mobile';
  const isMobileViewRef = useRef<boolean>(isMobileView);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mediaQuery = window.matchMedia(MOBILE_VIEW_MEDIA_QUERY);
    const syncViewport = () => {
      setIsViewportMobile(mediaQuery.matches);
    };
    syncViewport();
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', syncViewport);
      return () => {
        mediaQuery.removeEventListener('change', syncViewport);
      };
    }
    return undefined;
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute(
        'content',
        theme === 'dark' ? '#0b1120' : '#ffffff',
      );
    }
  }, [theme]);

  useEffect(() => {
    if (viewModeOverride === 'mobile' || viewModeOverride === 'desktop') {
      document.documentElement.setAttribute('data-view-mode', viewModeOverride);
      try {
        window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, viewModeOverride);
      } catch {
        // Ignorar errores de almacenamiento local
      }
    } else {
      document.documentElement.removeAttribute('data-view-mode');
    }

    const metaViewport = document.querySelector('meta[name="viewport"]');
    if (metaViewport) {
      const nextViewportContent = resolveViewportMetaContent(
        viewModeOverride,
        window.screen?.width,
      );
      if (metaViewport.getAttribute('content') !== nextViewportContent) {
        metaViewport.setAttribute('content', nextViewportContent);
      }
    }

    if (viewModeOverride !== null && typeof window !== 'undefined') {
      const frame = window.requestAnimationFrame(() => {
        window.dispatchEvent(new Event('resize'));
      });
      return () => {
        window.cancelAnimationFrame(frame);
      };
    }
    return undefined;
  }, [viewModeOverride]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      setStyleIdState((currStyle) => {
        if (next === 'dark' && currStyle === 'liberty') return 'dark';
        if (next === 'light' && currStyle === 'dark') return 'liberty';
        return currStyle;
      });
      return next;
    });
  }, []);

  const toggleViewMode = useCallback(() => {
    setViewModeOverride((prev) => {
      const current = resolveEffectiveViewMode(prev, isViewportMobile);
      return current === 'mobile' ? 'desktop' : 'mobile';
    });
  }, [isViewportMobile]);

  const setStyleId = useCallback((id: OpenFreeMapStyleOption['id']) => {
    setStyleIdState(id);
    window.localStorage.setItem(MAP_STYLE_STORAGE_KEY, id);
  }, []);

  const toggleShowGoogleTransit = useCallback(() => {
    setShowGoogleTransitState((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(GOOGLE_TRANSIT_STORAGE_KEY, String(next));
      } catch {
        // Ignorar errores de almacenamiento local
      }
      return next;
    });
  }, []);

  const toggleGoogleDarkMode = useCallback(() => {
    setGoogleDarkModeState((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(GOOGLE_DARK_STORAGE_KEY, String(next));
      } catch {
        // Ignorar errores de almacenamiento local
      }
      return next;
    });
  }, []);

  const setSelectedComunidades = useCallback((ccaas: string[]) => {
    const next = normalizeTerritorialSelection(ccaas);
    setSelectedComunidadesState(next);
    if (next.length > 0) {
      setSelectedProvincesState((prev) => (prev.length === 0 ? prev : []));
    }
  }, []);

  const toggleComunidad = useCallback((ccaa: string) => {
    const trimmed = ccaa.trim();
    if (!trimmed) return;
    setSelectedComunidadesState((prev) =>
      prev.includes(trimmed)
        ? prev.filter((item) => item !== trimmed)
        : [...prev, trimmed],
    );
    setSelectedProvincesState((prev) => (prev.length === 0 ? prev : []));
  }, []);

  const clearComunidades = useCallback(() => {
    setSelectedComunidadesState((prev) => (prev.length === 0 ? prev : []));
  }, []);

  const setSelectedProvinces = useCallback((provs: string[]) => {
    const next = normalizeTerritorialSelection(provs);
    setSelectedProvincesState(next);
    if (next.length > 0) {
      setSelectedComunidadesState((prev) => (prev.length === 0 ? prev : []));
    }
  }, []);

  const toggleProvince = useCallback((prov: string) => {
    const trimmed = prov.trim();
    if (!trimmed) return;
    setSelectedProvincesState((prev) =>
      prev.includes(trimmed)
        ? prev.filter((item) => item !== trimmed)
        : [...prev, trimmed],
    );
    setSelectedComunidadesState((prev) => (prev.length === 0 ? prev : []));
  }, []);

  const clearProvinces = useCallback(() => {
    setSelectedProvincesState((prev) => (prev.length === 0 ? prev : []));
  }, []);

  const setSelectedComunidad = useCallback((ccaa: string) => {
    const trimmed = ccaa.trim();
    if (!trimmed) {
      setSelectedComunidadesState((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    setSelectedComunidadesState([trimmed]);
    setSelectedProvincesState((prev) => (prev.length === 0 ? prev : []));
  }, []);

  const setSelectedProvince = useCallback((prov: string) => {
    const trimmed = prov.trim();
    if (!trimmed) {
      setSelectedProvincesState((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    setSelectedProvincesState([trimmed]);
    setSelectedComunidadesState((prev) => (prev.length === 0 ? prev : []));
  }, []);

  const toggleBand = useCallback((band: string) => {
    const trimmed = band.trim();
    if (!trimmed) return;
    setSelectedBands((prev) =>
      prev.includes(trimmed)
        ? prev.filter((b) => b !== trimmed)
        : [...prev, trimmed],
    );
  }, []);

  const clearBands = useCallback(() => {
    setSelectedBands([]);
  }, []);

  const setExclusiveBands = useCallback((exclusive: boolean) => {
    setExclusiveBandsState(exclusive);
    if (exclusive) {
      setMatchAllBandsState(false);
    }
  }, []);

  const setMatchAllBands = useCallback((matchAll: boolean) => {
    setMatchAllBandsState(matchAll);
    if (matchAll) {
      setExclusiveBandsState(false);
    }
  }, []);

  const toggleOperator = useCallback((op: OperatorKey) => {
    setActiveOperators((prev) => computeNextActiveOperators(prev, op));
  }, []);

  const selectAllOperators = useCallback(() => {
    setActiveOperators([...OPERATOR_ORDER]);
  }, []);

  const clearAllOperators = useCallback(() => {
    setActiveOperators([]);
  }, []);

  const toggleUnicoFase = useCallback((fase: UnicoFase) => {
    setActiveUnicoFases((prev) => computeNextActiveUnicoFases(prev, fase));
  }, []);

  const setDeclarationYearRange = useCallback(
    (range: DeclarationYearRange | null) => {
      setDeclarationYearRangeState(
        range ? normalizeDeclarationYearRange(range) : null,
      );
      if (range === null) {
        setYearOnlyNewAntennasState(false);
        setYearShowAllAntennasState(false);
      }
    },
    [],
  );

  const setYearOnlyNewAntennas = useCallback((onlyNew: boolean) => {
    setYearOnlyNewAntennasState(onlyNew);
    if (onlyNew) {
      setYearShowAllAntennasState(false);
    }
  }, []);

  const setYearShowAllAntennas = useCallback((showAll: boolean) => {
    setYearShowAllAntennasState(showAll);
    if (showAll) {
      setYearOnlyNewAntennasState(false);
    }
  }, []);

  const resetAllFilters = useCallback(() => {
    setSearchQuery('');
    setSelectedComunidadesState([]);
    setSelectedProvincesState([]);
    setSelectedBands([]);
    setExclusiveBandsState(false);
    setMatchAllBandsState(false);
    setExcludeBands(false);
    setOnlyNovedades(false);
    setNovedadesDateRange(null);
    setNovedadesOnlyNewAntennas(false);
    setDeclarationYearRangeState(null);
    setYearOnlyNewAntennasState(false);
    setYearShowAllAntennasState(false);
    setCarteles5gMode(DEFAULT_CARTELES_5G_MODE);
    setMicrosMode(DEFAULT_MICROS_MODE);
    setOnlyUnicoDeclared(false);
    setActiveUnicoFases([...ALL_UNICO_FASES]);
    setOnlyRedesMuyRuralesDeclared(false);
    setOnlyUnicoBackhaulDeclared(false);
    setActiveOperators([...OPERATOR_ORDER]);
  }, []);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    selectedComunidades.length > 0 ||
    selectedProvinces.length > 0 ||
    selectedBands.length > 0 ||
    exclusiveBands ||
    matchAllBands ||
    excludeBands ||
    onlyNovedades ||
    novedadesDateRange !== null ||
    novedadesOnlyNewAntennas ||
    declarationYearRange !== null ||
    yearOnlyNewAntennas ||
    yearShowAllAntennas ||
    carteles5gMode !== DEFAULT_CARTELES_5G_MODE ||
    microsMode !== DEFAULT_MICROS_MODE ||
    onlyUnicoDeclared ||
    activeUnicoFases.length !== ALL_UNICO_FASES.length ||
    onlyRedesMuyRuralesDeclared ||
    onlyUnicoBackhaulDeclared ||
    activeOperators.length !== OPERATOR_ORDER.length;

  const clearHighlightTimer = useCallback(() => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
  }, []);

  const getOverlayHistoryCoordinator = useCallback(() => {
    if (overlayHistoryRef.current === null) {
      overlayHistoryRef.current = createOverlayHistoryCoordinator({
        getHistory: () =>
          typeof window !== 'undefined' ? window.history : null,
        getLocationHref: () =>
          typeof window !== 'undefined' ? window.location.href : '',
        onCloseStationCard: () => {
          selectedAntennaRef.current = null;
          setSelectedAntennaState(null);
        },
        onClearPermanentHighlight: () => {
          clearHighlightTimer();
          if (isPermanentHighlightedAntenna(highlightedAntennaRef.current)) {
            highlightedAntennaRef.current = null;
          }
          setHighlightedAntenna((prev) => {
            if (isPermanentHighlightedAntenna(prev)) {
              highlightedAntennaRef.current = null;
              return null;
            }
            return prev;
          });
        },
        onCloseRegionModal: () => {
          regionModalOpenRef.current = false;
          regionModalCloseCallbackRef.current?.();
        },
        isStationCardOpenInMobile: () =>
          selectedAntennaRef.current !== null && isMobileViewRef.current,
        isPermanentHighlightActive: () =>
          isPermanentHighlightedAntenna(highlightedAntennaRef.current),
        isRegionModalOpen: () => regionModalOpenRef.current,
        buildHighlightState: buildPermanentHighlightHistoryState,
        shouldClearHighlightOnPopState: shouldClearPermanentHighlightOnPopState,
        buildCardState: buildStationCardHistoryState,
        shouldCloseCardOnPopState: shouldCloseStationCardOnPopState,
        buildRegionModalState: buildRegionModalHistoryState,
        shouldCloseRegionModalOnPopState: shouldCloseRegionModalOnPopState,
      });
    }
    return overlayHistoryRef.current;
  }, [clearHighlightTimer]);

  const syncRegionModalHistory = useCallback(
    (isOpen: boolean, onBackClose?: () => void) => {
      regionModalOpenRef.current = isOpen;
      if (onBackClose) {
        regionModalCloseCallbackRef.current = onBackClose;
      } else if (!isOpen) {
        regionModalCloseCallbackRef.current = null;
      }
      getOverlayHistoryCoordinator().syncRegionModalOpen(isOpen);
    },
    [getOverlayHistoryCoordinator],
  );

  const setSelectedAntenna = useCallback(
    (ant: AntennaRecord | null) => {
      selectedAntennaRef.current = ant;
      setSelectedAntennaState(ant);
      if (isMobileViewRef.current || ant === null) {
        getOverlayHistoryCoordinator().syncStationCardOpen(
          ant !== null && isMobileViewRef.current,
        );
      }
    },
    [getOverlayHistoryCoordinator],
  );

  useEffect(() => {
    isMobileViewRef.current = isMobileView;
    if (selectedAntennaRef.current !== null) {
      getOverlayHistoryCoordinator().syncStationCardOpen(isMobileView);
    }
  }, [isMobileView, getOverlayHistoryCoordinator]);

  const clearHighlightedAntenna = useCallback(() => {
    clearHighlightTimer();
    highlightedAntennaRef.current = null;
    setHighlightedAntenna(null);
    getOverlayHistoryCoordinator().deactivatePermanentHighlight();
  }, [clearHighlightTimer, getOverlayHistoryCoordinator]);

  const highlightAntennaTimed = useCallback(
    (
      antenna: AntennaRecord,
      matchedCode?: string,
      durationMs: number = CODE_HIGHLIGHT_DURATION_MS,
    ) => {
      clearHighlightTimer();
      getOverlayHistoryCoordinator().deactivatePermanentHighlight();

      const safeDuration = Math.max(1, durationMs);
      const startedAt = Date.now();
      const expiresAt = startedAt + safeDuration;
      const token = `${startedAt}-${Math.random().toString(36).slice(2, 7)}`;
      const nextTarget: HighlightedAntennaTarget = {
        antenna,
        matchedCode: matchedCode || antenna.gid,
        token,
        startedAt,
        expiresAt,
        permanent: false,
      };

      highlightedAntennaRef.current = nextTarget;
      setHighlightedAntenna(nextTarget);

      highlightTimerRef.current = window.setTimeout(() => {
        highlightTimerRef.current = null;
        setHighlightedAntenna((prev) => {
          if (prev?.token === token) {
            highlightedAntennaRef.current = null;
            return null;
          }
          return prev;
        });
      }, safeDuration);
    },
    [clearHighlightTimer, getOverlayHistoryCoordinator],
  );

  const togglePermanentHighlight = useCallback(
    (antenna: AntennaRecord, siteMemberIds?: readonly string[]) => {
      clearHighlightTimer();

      const current = highlightedAntennaRef.current;
      if (
        current &&
        isPermanentHighlightedAntenna(current) &&
        isSameHighlightedAntennaSite(
          antenna.id,
          siteMemberIds,
          current.antenna.id,
        )
      ) {
        highlightedAntennaRef.current = null;
        setHighlightedAntenna(null);
        getOverlayHistoryCoordinator().deactivatePermanentHighlight();
        return;
      }

      const nextTarget = createPermanentHighlightTarget(antenna);
      highlightedAntennaRef.current = nextTarget;
      setHighlightedAntenna(nextTarget);

      const hasOpenMobileCard =
        isMobileViewRef.current && selectedAntennaRef.current !== null;
      if (hasOpenMobileCard) {
        selectedAntennaRef.current = null;
        setSelectedAntennaState(null);
      }

      getOverlayHistoryCoordinator().activatePermanentHighlight(
        nextTarget.token,
        { upgradeStationCard: hasOpenMobileCard },
      );
    },
    [clearHighlightTimer, getOverlayHistoryCoordinator],
  );

  useEffect(() => {
    highlightedAntennaRef.current = highlightedAntenna;
  }, [highlightedAntenna]);

  useEffect(() => {
    return () => {
      clearHighlightTimer();
    };
  }, [clearHighlightTimer]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const coordinator = getOverlayHistoryCoordinator();
    const handlePopState = () => {
      coordinator.handlePopState();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      coordinator.destroy();
    };
  }, [getOverlayHistoryCoordinator]);

  const triggerFlyTo = useCallback((lat: number, lon: number, zoom = 14) => {
    setFlyToTarget({
      lat,
      lon,
      zoom,
      token: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    });
  }, []);

  const toggleMeasureMode = useCallback(() => {
    setMeasureModeActive((prev) => !prev);
    setMeasurePoints([]);
  }, []);

  const toggleShowBandsOnMap = useCallback(() => {
    setShowBandsOnMap((prev) => !prev);
  }, []);

  const toggleHighlightUnicoDeclared = useCallback(() => {
    setHighlightUnicoDeclared((prev) => !prev);
  }, []);

  const toggleShowUnicoProjects = useCallback(() => {
    setShowUnicoProjects((prev) => !prev);
  }, []);

  const toggleShowUnicoMissingProjects = useCallback(() => {
    setShowUnicoMissingProjects((prev) => !prev);
  }, []);

  const toggleHighlightRedesMuyRuralesDeclared = useCallback(() => {
    setHighlightRedesMuyRuralesDeclared((prev) => !prev);
  }, []);

  const toggleShowRedesMuyRuralesProjects = useCallback(() => {
    setShowRedesMuyRuralesProjects((prev) => !prev);
  }, []);

  const toggleShowRedesMuyRuralesMissingProjects = useCallback(() => {
    setShowRedesMuyRuralesMissingProjects((prev) => !prev);
  }, []);

  const toggleHighlightUnicoBackhaul = useCallback(() => {
    setHighlightUnicoBackhaul((prev) => !prev);
  }, []);

  const toggleShowUnicoBackhaulProjects = useCallback(() => {
    setShowUnicoBackhaulProjects((prev) => !prev);
  }, []);

  const toggleShowUnicoBackhaulMissingProjects = useCallback(() => {
    setShowUnicoBackhaulMissingProjects((prev) => !prev);
  }, []);

  const setUnicoProjectOperators = useCallback((ops: UnicoOperatorKey[]) => {
    setUnicoProjectOperatorsState(
      normalizeCanonicalOperatorSelection(ops, UNICO_OPERATOR_ORDER),
    );
  }, []);

  const setRmrProjectOperators = useCallback(
    (ops: RedesMuyRuralesOperatorKey[]) => {
      setRmrProjectOperatorsState(
        normalizeCanonicalOperatorSelection(ops, RMR_OPERATOR_ORDER),
      );
    },
    [],
  );

  const setBackhaulProjectOperators = useCallback(
    (ops: UnicoBackhaulOperatorKey[]) => {
      setBackhaulProjectOperatorsState(
        normalizeCanonicalOperatorSelection(ops, UNICO_BACKHAUL_OPERATOR_ORDER),
      );
    },
    [],
  );

  const setCemeteryMode = useCallback(
    (active: boolean) => {
      if (cemeteryModeRef.current === active) {
        return;
      }
      cemeteryModeRef.current = active;
      setCemeteryModeState(active);
      setSelectedAntenna(null);
      clearHighlightedAntenna();
    },
    [setSelectedAntenna, clearHighlightedAntenna],
  );

  const toggleCemeteryMode = useCallback(() => {
    setCemeteryMode(!cemeteryModeRef.current);
  }, [setCemeteryMode]);

  useEffect(() => {
    cemeteryModeRef.current = cemeteryMode;
  }, [cemeteryMode]);

  const focusAntennaOnMap = useCallback(
    (
      ant: AntennaRecord,
      isMicroOverride?: boolean,
      isN78PlusOverride?: boolean,
      options?: FocusAntennaOnMapOptions,
    ) => {
      setActiveOperators((prev) =>
        prev.includes(ant.op)
          ? prev
          : OPERATOR_ORDER.filter((key) => prev.includes(key) || key === ant.op),
      );
      const antennaCcaa = getComunidadAutonomaByProvince(ant.prov);
      setSelectedComunidadesState((prev) =>
        prev.length > 0 && !prev.includes(antennaCcaa) ? [] : prev,
      );
      setSelectedProvincesState((prev) =>
        prev.length > 0 && !prev.includes(ant.prov) ? [] : prev,
      );
      const effectiveDeclarationYearRange = options?.ignoreDeclarationYearRange
        ? null
        : declarationYearRange;
      const matchesActiveYear =
        effectiveDeclarationYearRange === null ||
        yearShowAllAntennas ||
        antennaHasDeclarationInYearRange(ant, effectiveDeclarationYearRange);
      if (!matchesActiveYear) {
        setDeclarationYearRangeState(null);
        setYearOnlyNewAntennasState(false);
        setYearShowAllAntennasState(false);
      }
      if (!options?.skipBandsCheck && selectedBands.length > 0) {
        const isN78Plus = isN78PlusOverride === true;
        const isDigi = ant.op === 'digi';
        const matchesBands =
          effectiveDeclarationYearRange !== null && matchesActiveYear
            ? matchesScopedAntennaBandsFilter(
                applyN78PlusFilterBit(
                  computeAntennaRfBandMask(ant),
                  isN78Plus,
                  isDigi,
                ),
                applyN78PlusFilterBit(
                  computeAntennaYearRangeBandMask(
                    ant,
                    effectiveDeclarationYearRange,
                  ),
                  isN78Plus,
                ),
                buildSelectedRfBandsMask(selectedBands),
                exclusiveBands,
                excludeBands,
                matchAllBands,
              )
            : matchesAntennaBandsFilter(
                ant,
                selectedBands,
                exclusiveBands,
                excludeBands,
                isN78Plus,
                isDigi,
                matchAllBands,
              );
        if (!matchesBands) {
          setSelectedBands([]);
          setExclusiveBandsState(false);
          setMatchAllBandsState(false);
          setExcludeBands(false);
        }
      }
      const targetIsCartel5g = isCartel5gAntenna(ant);
      const targetIsMicro =
        !targetIsCartel5g && (isMicroOverride ?? isMicroAntenna(ant));
      const { nextCarteles5gMode, nextMicrosMode } =
        relaxSmallCellModesForAntenna(
          carteles5gMode,
          microsMode,
          targetIsCartel5g,
          targetIsMicro,
        );
      if (nextCarteles5gMode !== carteles5gMode) {
        setCarteles5gMode(nextCarteles5gMode);
      }
      if (nextMicrosMode !== microsMode) {
        setMicrosMode(nextMicrosMode);
      }
      setSelectedAntenna(ant);
      triggerFlyTo(ant.lat, ant.lon, 16);
    },
    [
      declarationYearRange,
      yearShowAllAntennas,
      excludeBands,
      exclusiveBands,
      matchAllBands,
      selectedBands,
      carteles5gMode,
      microsMode,
      setSelectedAntenna,
      triggerFlyTo,
    ],
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      theme,
      toggleTheme,
      viewMode,
      toggleViewMode,
      isMobileView,
      styleId,
      setStyleId,
      showGoogleTransit,
      toggleShowGoogleTransit,
      googleDarkMode,
      toggleGoogleDarkMode,
      searchQuery,
      setSearchQuery,
      selectedComunidad,
      setSelectedComunidad,
      selectedComunidades,
      setSelectedComunidades,
      toggleComunidad,
      clearComunidades,
      selectedProvince,
      setSelectedProvince,
      selectedProvinces,
      setSelectedProvinces,
      toggleProvince,
      clearProvinces,
      selectedBands,
      toggleBand,
      clearBands,
      exclusiveBands,
      setExclusiveBands,
      matchAllBands,
      setMatchAllBands,
      excludeBands,
      setExcludeBands,
      onlyNovedades,
      setOnlyNovedades,
      novedadesDateRange,
      setNovedadesDateRange,
      novedadesOnlyNewAntennas,
      setNovedadesOnlyNewAntennas,
      declarationYearRange,
      setDeclarationYearRange,
      yearOnlyNewAntennas,
      setYearOnlyNewAntennas,
      yearShowAllAntennas,
      setYearShowAllAntennas,
      carteles5gMode,
      setCarteles5gMode,
      microsMode,
      setMicrosMode,
      onlyUnicoDeclared,
      setOnlyUnicoDeclared,
      activeUnicoFases,
      toggleUnicoFase,
      onlyRedesMuyRuralesDeclared,
      setOnlyRedesMuyRuralesDeclared,
      onlyUnicoBackhaulDeclared,
      setOnlyUnicoBackhaulDeclared,
      activeOperators,
      toggleOperator,
      selectAllOperators,
      clearAllOperators,
      resetAllFilters,
      hasActiveFilters,
      selectedAntenna,
      setSelectedAntenna,
      highlightedAntenna,
      highlightAntennaTimed,
      togglePermanentHighlight,
      clearHighlightedAntenna,
      flyToTarget,
      triggerFlyTo,
      measurePoints,
      setMeasurePoints,
      measureModeActive,
      toggleMeasureMode,
      showBandsOnMap,
      toggleShowBandsOnMap,
      clusteringLevel,
      setClusteringLevel,
      highlightUnicoDeclared,
      toggleHighlightUnicoDeclared,
      showUnicoProjects,
      toggleShowUnicoProjects,
      showUnicoMissingProjects,
      toggleShowUnicoMissingProjects,
      highlightRedesMuyRuralesDeclared,
      toggleHighlightRedesMuyRuralesDeclared,
      showRedesMuyRuralesProjects,
      toggleShowRedesMuyRuralesProjects,
      showRedesMuyRuralesMissingProjects,
      toggleShowRedesMuyRuralesMissingProjects,
      highlightUnicoBackhaul,
      toggleHighlightUnicoBackhaul,
      showUnicoBackhaulProjects,
      toggleShowUnicoBackhaulProjects,
      showUnicoBackhaulMissingProjects,
      toggleShowUnicoBackhaulMissingProjects,
      unicoProjectOperators,
      setUnicoProjectOperators,
      rmrProjectOperators,
      setRmrProjectOperators,
      backhaulProjectOperators,
      setBackhaulProjectOperators,
      cemeteryMode,
      setCemeteryMode,
      toggleCemeteryMode,
      sectionsMenuOpen,
      setSectionsMenuOpen,
      syncRegionModalHistory,
      focusAntennaOnMap,
    }),
    [
      theme,
      toggleTheme,
      viewMode,
      toggleViewMode,
      isMobileView,
      styleId,
      setStyleId,
      showGoogleTransit,
      toggleShowGoogleTransit,
      googleDarkMode,
      toggleGoogleDarkMode,
      searchQuery,
      selectedComunidad,
      setSelectedComunidad,
      selectedComunidades,
      setSelectedComunidades,
      toggleComunidad,
      clearComunidades,
      selectedProvince,
      setSelectedProvince,
      selectedProvinces,
      setSelectedProvinces,
      toggleProvince,
      clearProvinces,
      selectedBands,
      toggleBand,
      clearBands,
      exclusiveBands,
      setExclusiveBands,
      matchAllBands,
      setMatchAllBands,
      excludeBands,
      onlyNovedades,
      novedadesDateRange,
      novedadesOnlyNewAntennas,
      declarationYearRange,
      setDeclarationYearRange,
      yearOnlyNewAntennas,
      setYearOnlyNewAntennas,
      yearShowAllAntennas,
      setYearShowAllAntennas,
      carteles5gMode,
      microsMode,
      onlyUnicoDeclared,
      activeUnicoFases,
      toggleUnicoFase,
      onlyRedesMuyRuralesDeclared,
      onlyUnicoBackhaulDeclared,
      activeOperators,
      toggleOperator,
      selectAllOperators,
      clearAllOperators,
      resetAllFilters,
      hasActiveFilters,
      selectedAntenna,
      setSelectedAntenna,
      highlightedAntenna,
      highlightAntennaTimed,
      togglePermanentHighlight,
      clearHighlightedAntenna,
      flyToTarget,
      triggerFlyTo,
      measurePoints,
      measureModeActive,
      toggleMeasureMode,
      showBandsOnMap,
      toggleShowBandsOnMap,
      clusteringLevel,
      setClusteringLevel,
      highlightUnicoDeclared,
      toggleHighlightUnicoDeclared,
      showUnicoProjects,
      toggleShowUnicoProjects,
      showUnicoMissingProjects,
      toggleShowUnicoMissingProjects,
      highlightRedesMuyRuralesDeclared,
      toggleHighlightRedesMuyRuralesDeclared,
      showRedesMuyRuralesProjects,
      toggleShowRedesMuyRuralesProjects,
      showRedesMuyRuralesMissingProjects,
      toggleShowRedesMuyRuralesMissingProjects,
      highlightUnicoBackhaul,
      toggleHighlightUnicoBackhaul,
      showUnicoBackhaulProjects,
      toggleShowUnicoBackhaulProjects,
      showUnicoBackhaulMissingProjects,
      toggleShowUnicoBackhaulMissingProjects,
      unicoProjectOperators,
      setUnicoProjectOperators,
      rmrProjectOperators,
      setRmrProjectOperators,
      backhaulProjectOperators,
      setBackhaulProjectOperators,
      cemeteryMode,
      setCemeteryMode,
      toggleCemeteryMode,
      sectionsMenuOpen,
      setSectionsMenuOpen,
      syncRegionModalHistory,
      focusAntennaOnMap,
    ],
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}
