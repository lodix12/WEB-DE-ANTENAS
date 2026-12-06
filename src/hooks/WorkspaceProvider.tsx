import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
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
  type Carteles5gMode,
  type ClusteringLevel,
  type FlyToTarget,
  type HighlightedAntennaTarget,
  type MeasurePoint,
} from '../types/map';
import {
  buildPermanentHighlightHistoryState,
  createPermanentHighlightTarget,
  isPermanentHighlightedAntenna,
  isSameHighlightedAntennaSite,
  readHistoryStateIndex,
  readPermanentHighlightHistoryToken,
  shouldClearPermanentHighlightOnPopState,
  type PermanentHighlightHistoryEntry,
} from '../utils/codeHighlight';
import {
  computeNextActiveOperators,
  isCartel5gAntenna,
  matchesAntennaBandsFilter,
} from '../utils/rfBands';
import type { NovedadesDateRange } from '../utils/novedadesMapFilter';
import { getComunidadAutonomaByProvince } from '../utils/spanishProvinces';
import {
  MOBILE_VIEW_MEDIA_QUERY,
  VIEW_MODE_STORAGE_KEY,
  WorkspaceContext,
  readStoredViewMode,
  resolveEffectiveViewMode,
  resolveViewportMetaContent,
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

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedComunidad, setSelectedComunidadState] = useState('');
  const [selectedProvince, setSelectedProvinceState] = useState('');
  const [selectedBands, setSelectedBands] = useState<string[]>([]);
  const [exclusiveBands, setExclusiveBands] = useState<boolean>(false);
  const [excludeBands, setExcludeBands] = useState<boolean>(false);
  const [onlyNovedades, setOnlyNovedades] = useState<boolean>(false);
  const [novedadesDateRange, setNovedadesDateRange] =
    useState<NovedadesDateRange | null>(null);
  const [carteles5gMode, setCarteles5gMode] = useState<Carteles5gMode>(
    DEFAULT_CARTELES_5G_MODE,
  );
  const [onlyUnicoDeclared, setOnlyUnicoDeclared] = useState<boolean>(false);
  const [onlyRedesMuyRuralesDeclared, setOnlyRedesMuyRuralesDeclared] =
    useState<boolean>(false);
  const [activeOperators, setActiveOperators] = useState<OperatorKey[]>(() => [
    ...OPERATOR_ORDER,
  ]);

  const [selectedAntenna, setSelectedAntenna] = useState<AntennaRecord | null>(
    null,
  );
  const [highlightedAntenna, setHighlightedAntenna] =
    useState<HighlightedAntennaTarget | null>(null);
  const highlightedAntennaRef = useRef<HighlightedAntennaTarget | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const permanentHighlightHistoryRef =
    useRef<PermanentHighlightHistoryEntry | null>(null);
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
  const [
    highlightRedesMuyRuralesDeclared,
    setHighlightRedesMuyRuralesDeclared,
  ] = useState<boolean>(true);
  const [showRedesMuyRuralesProjects, setShowRedesMuyRuralesProjects] =
    useState<boolean>(false);
  const [sectionsMenuOpen, setSectionsMenuOpen] = useState<boolean>(false);

  const viewMode: ViewMode = resolveEffectiveViewMode(
    viewModeOverride,
    isViewportMobile,
  );
  const isMobileView = viewMode === 'mobile';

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

  const setSelectedComunidad = useCallback((ccaa: string) => {
    setSelectedComunidadState(ccaa);
    if (!ccaa) {
      setSelectedProvinceState('');
      return;
    }
    setSelectedProvinceState((prevProv) =>
      prevProv && getComunidadAutonomaByProvince(prevProv) !== ccaa
        ? ''
        : prevProv,
    );
  }, []);

  const setSelectedProvince = useCallback((prov: string) => {
    setSelectedProvinceState(prov);
    if (prov) {
      const provCcaa = getComunidadAutonomaByProvince(prov);
      setSelectedComunidadState((prevCcaa) =>
        prevCcaa && prevCcaa !== provCcaa ? provCcaa : prevCcaa,
      );
    }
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

  const toggleOperator = useCallback((op: OperatorKey) => {
    setActiveOperators((prev) => computeNextActiveOperators(prev, op));
  }, []);

  const selectAllOperators = useCallback(() => {
    setActiveOperators([...OPERATOR_ORDER]);
  }, []);

  const clearAllOperators = useCallback(() => {
    setActiveOperators([]);
  }, []);

  const resetAllFilters = useCallback(() => {
    setSearchQuery('');
    setSelectedComunidadState('');
    setSelectedProvinceState('');
    setSelectedBands([]);
    setExclusiveBands(false);
    setExcludeBands(false);
    setOnlyNovedades(false);
    setNovedadesDateRange(null);
    setCarteles5gMode(DEFAULT_CARTELES_5G_MODE);
    setOnlyUnicoDeclared(false);
    setOnlyRedesMuyRuralesDeclared(false);
    setActiveOperators([...OPERATOR_ORDER]);
  }, []);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    selectedComunidad !== '' ||
    selectedProvince !== '' ||
    selectedBands.length > 0 ||
    exclusiveBands ||
    excludeBands ||
    onlyNovedades ||
    novedadesDateRange !== null ||
    carteles5gMode !== DEFAULT_CARTELES_5G_MODE ||
    onlyUnicoDeclared ||
    onlyRedesMuyRuralesDeclared ||
    activeOperators.length !== OPERATOR_ORDER.length;

  const clearHighlightTimer = useCallback(() => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
  }, []);

  const popPermanentHighlightHistoryIfActive = useCallback(() => {
    const entry = permanentHighlightHistoryRef.current;
    permanentHighlightHistoryRef.current = null;
    if (!entry || typeof window === 'undefined') {
      return;
    }
    const currentToken = readPermanentHighlightHistoryToken(
      window.history.state,
    );
    if (currentToken === entry.token) {
      try {
        window.history.back();
      } catch {
        // Ignorar restricciones de historial en entornos aislados
      }
    }
  }, []);

  const clearHighlightedAntenna = useCallback(() => {
    clearHighlightTimer();
    highlightedAntennaRef.current = null;
    setHighlightedAntenna(null);
    popPermanentHighlightHistoryIfActive();
  }, [clearHighlightTimer, popPermanentHighlightHistoryIfActive]);

  const highlightAntennaTimed = useCallback(
    (
      antenna: AntennaRecord,
      matchedCode?: string,
      durationMs: number = CODE_HIGHLIGHT_DURATION_MS,
    ) => {
      clearHighlightTimer();
      popPermanentHighlightHistoryIfActive();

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
    [clearHighlightTimer, popPermanentHighlightHistoryIfActive],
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
        popPermanentHighlightHistoryIfActive();
        return;
      }

      const nextTarget = createPermanentHighlightTarget(antenna);
      highlightedAntennaRef.current = nextTarget;
      setHighlightedAntenna(nextTarget);

      if (typeof window !== 'undefined') {
        const existingEntry = permanentHighlightHistoryRef.current;
        const currentStateToken = readPermanentHighlightHistoryToken(
          window.history.state,
        );
        try {
          if (existingEntry && currentStateToken === existingEntry.token) {
            const replacedState = buildPermanentHighlightHistoryState(
              window.history.state,
              nextTarget.token,
              'replace',
            );
            window.history.replaceState(replacedState, '', window.location.href);
            permanentHighlightHistoryRef.current = {
              token: nextTarget.token,
              index:
                readHistoryStateIndex(replacedState) ?? existingEntry.index,
            };
          } else {
            const pushedState = buildPermanentHighlightHistoryState(
              window.history.state,
              nextTarget.token,
              'push',
            );
            window.history.pushState(pushedState, '', window.location.href);
            permanentHighlightHistoryRef.current = {
              token: nextTarget.token,
              index: readHistoryStateIndex(pushedState) ?? 1,
            };
          }
        } catch {
          permanentHighlightHistoryRef.current = null;
        }
      }
    },
    [clearHighlightTimer, popPermanentHighlightHistoryIfActive],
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
    const handlePopState = () => {
      const entry = permanentHighlightHistoryRef.current;
      if (!shouldClearPermanentHighlightOnPopState(entry, window.history.state)) {
        return;
      }
      permanentHighlightHistoryRef.current = null;
      clearHighlightTimer();
      setHighlightedAntenna((prev) => {
        if (isPermanentHighlightedAntenna(prev)) {
          highlightedAntennaRef.current = null;
          return null;
        }
        return prev;
      });
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [clearHighlightTimer]);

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

  const toggleHighlightRedesMuyRuralesDeclared = useCallback(() => {
    setHighlightRedesMuyRuralesDeclared((prev) => !prev);
  }, []);

  const toggleShowRedesMuyRuralesProjects = useCallback(() => {
    setShowRedesMuyRuralesProjects((prev) => !prev);
  }, []);

  const focusAntennaOnMap = useCallback(
    (ant: AntennaRecord) => {
      setActiveOperators((prev) =>
        prev.includes(ant.op)
          ? prev
          : OPERATOR_ORDER.filter((key) => prev.includes(key) || key === ant.op),
      );
      setSelectedComunidadState((prev) =>
        prev && getComunidadAutonomaByProvince(ant.prov) !== prev ? '' : prev,
      );
      setSelectedProvinceState((prev) =>
        prev && ant.prov !== prev ? '' : prev,
      );
      if (
        selectedBands.length > 0 &&
        !matchesAntennaBandsFilter(
          ant,
          selectedBands,
          exclusiveBands,
          excludeBands,
        )
      ) {
        setSelectedBands([]);
        setExclusiveBands(false);
        setExcludeBands(false);
      }
      const targetIsCartel5g = isCartel5gAntenna(ant);
      if (
        (carteles5gMode === 'hide' && targetIsCartel5g) ||
        (carteles5gMode === 'exclusive' && !targetIsCartel5g)
      ) {
        setCarteles5gMode('show');
      }
      setSelectedAntenna(ant);
      triggerFlyTo(ant.lat, ant.lon, 16);
    },
    [excludeBands, exclusiveBands, selectedBands, carteles5gMode, triggerFlyTo],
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
      searchQuery,
      setSearchQuery,
      selectedComunidad,
      setSelectedComunidad,
      selectedProvince,
      setSelectedProvince,
      selectedBands,
      toggleBand,
      clearBands,
      exclusiveBands,
      setExclusiveBands,
      excludeBands,
      setExcludeBands,
      onlyNovedades,
      setOnlyNovedades,
      novedadesDateRange,
      setNovedadesDateRange,
      carteles5gMode,
      setCarteles5gMode,
      onlyUnicoDeclared,
      setOnlyUnicoDeclared,
      onlyRedesMuyRuralesDeclared,
      setOnlyRedesMuyRuralesDeclared,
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
      highlightRedesMuyRuralesDeclared,
      toggleHighlightRedesMuyRuralesDeclared,
      showRedesMuyRuralesProjects,
      toggleShowRedesMuyRuralesProjects,
      sectionsMenuOpen,
      setSectionsMenuOpen,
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
      searchQuery,
      selectedComunidad,
      setSelectedComunidad,
      selectedProvince,
      setSelectedProvince,
      selectedBands,
      toggleBand,
      clearBands,
      exclusiveBands,
      excludeBands,
      onlyNovedades,
      novedadesDateRange,
      carteles5gMode,
      onlyUnicoDeclared,
      onlyRedesMuyRuralesDeclared,
      activeOperators,
      toggleOperator,
      selectAllOperators,
      clearAllOperators,
      resetAllFilters,
      hasActiveFilters,
      selectedAntenna,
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
      highlightRedesMuyRuralesDeclared,
      toggleHighlightRedesMuyRuralesDeclared,
      showRedesMuyRuralesProjects,
      toggleShowRedesMuyRuralesProjects,
      sectionsMenuOpen,
      setSectionsMenuOpen,
      focusAntennaOnMap,
    ],
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}
