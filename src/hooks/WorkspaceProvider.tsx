import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_MAP_STYLE_ID,
  OPERATOR_ORDER,
  resolveInitialMapStyleId,
  type AntennaRecord,
  type OpenFreeMapStyleOption,
  type OperatorKey,
} from '../types/antena';
import {
  CODE_HIGHLIGHT_DURATION_MS,
  DEFAULT_CLUSTERING_LEVEL,
  type ClusteringLevel,
  type FlyToTarget,
  type HighlightedAntennaTarget,
  type MeasurePoint,
  type RadarPoint,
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
  getComunidadAutonomaByProvince,
  matchesAntennaBandsFilter,
} from './useAntenasData';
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

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedComunidad, setSelectedComunidadState] = useState('');
  const [selectedProvince, setSelectedProvinceState] = useState('');
  const [selectedBands, setSelectedBands] = useState<string[]>([]);
  const [exclusiveBands, setExclusiveBands] = useState<boolean>(false);
  const [onlyUnicoDeclared, setOnlyUnicoDeclared] = useState<boolean>(false);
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
  const [radarRadiusKm, setRadarRadiusKmState] = useState<number>(2);
  const [radarPoint, setRadarPointState] = useState<RadarPoint | null>(null);
  const [radarModeActive, setRadarModeActive] = useState<boolean>(false);

  const [measurePoints, setMeasurePoints] = useState<MeasurePoint[]>([]);
  const [measureModeActive, setMeasureModeActive] = useState<boolean>(false);
  const [showBandsOnMap, setShowBandsOnMap] = useState<boolean>(false);
  const [clusteringLevel, setClusteringLevel] = useState<ClusteringLevel>(
    DEFAULT_CLUSTERING_LEVEL,
  );
  const [highlightUnicoDeclared, setHighlightUnicoDeclared] =
    useState<boolean>(true);
  const [showUnicoProjects, setShowUnicoProjects] = useState<boolean>(false);
  const [sectionsMenuOpen, setSectionsMenuOpen] = useState<boolean>(false);

  const [gpsLoading, setGpsLoading] = useState<boolean>(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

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

  const setViewMode = useCallback((mode: ViewMode) => {
    setViewModeOverride(mode);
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
    setOnlyUnicoDeclared(false);
    setActiveOperators([...OPERATOR_ORDER]);
  }, []);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    selectedComunidad !== '' ||
    selectedProvince !== '' ||
    selectedBands.length > 0 ||
    exclusiveBands ||
    onlyUnicoDeclared ||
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

  const setRadarPoint = useCallback(
    (point: RadarPoint | null) => {
      setGpsError(null);
      if (!point) {
        setRadarPointState(null);
        return;
      }
      setRadarPointState({
        ...point,
        radiusKm: point.radiusKm ?? radarRadiusKm,
      });
    },
    [radarRadiusKm],
  );

  const setRadarRadiusKm = useCallback((nextRadius: number) => {
    setRadarRadiusKmState(nextRadius);
    setRadarPointState((prev) =>
      prev ? { ...prev, radiusKm: nextRadius } : null,
    );
  }, []);

  const toggleRadarMode = useCallback(() => {
    setRadarModeActive((prev) => {
      const next = !prev;
      if (next) {
        setMeasureModeActive(false);
        setMeasurePoints([]);
      }
      return next;
    });
  }, []);

  const toggleMeasureMode = useCallback(() => {
    setMeasureModeActive((prev) => {
      const next = !prev;
      if (next) {
        setRadarModeActive(false);
        setMeasurePoints([]);
      } else {
        setMeasurePoints([]);
      }
      return next;
    });
  }, []);

  const clearMeasurement = useCallback(() => {
    setMeasurePoints([]);
    setMeasureModeActive(false);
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

  const toggleSectionsMenu = useCallback(() => {
    setSectionsMenuOpen((prev) => !prev);
  }, []);

  const jumpToCoordinates = useCallback(
    (lat: number, lon: number, _label?: string) => {
      setRadarModeActive(false);
      setGpsError(null);
      triggerFlyTo(lat, lon, 15);
    },
    [triggerFlyTo],
  );

  const requestGpsLocation = useCallback(
    (flyOnSuccess = true) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setGpsError('Tu navegador no soporta geolocalización GPS.');
        return;
      }
      setGpsLoading(true);
      setGpsError(null);
      setRadarModeActive(false);

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setGpsLoading(false);
          const { latitude, longitude } = pos.coords;
          if (flyOnSuccess) {
            triggerFlyTo(latitude, longitude, 14.2);
          }
        },
        (err) => {
          setGpsLoading(false);
          if (err.code === err.PERMISSION_DENIED) {
            setGpsError(
              'Permiso de ubicación denegado. Puedes escribir coordenadas en el buscador superior.',
            );
          } else {
            setGpsError(
              'No se pudo obtener la señal GPS. Prueba a introducir coordenadas en el buscador.',
            );
          }
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 60000,
        },
      );
    },
    [triggerFlyTo],
  );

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
        !matchesAntennaBandsFilter(ant.bandas, selectedBands, exclusiveBands)
      ) {
        setSelectedBands([]);
        setExclusiveBands(false);
      }
      setSelectedAntenna(ant);
      triggerFlyTo(ant.lat, ant.lon, 16);
    },
    [exclusiveBands, selectedBands, triggerFlyTo],
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      theme,
      toggleTheme,
      viewMode,
      setViewMode,
      toggleViewMode,
      isMobileView,
      styleId,
      setStyleId,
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
      onlyUnicoDeclared,
      setOnlyUnicoDeclared,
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
      radarPoint,
      setRadarPoint,
      radarRadiusKm,
      setRadarRadiusKm,
      radarModeActive,
      setRadarModeActive,
      toggleRadarMode,
      measurePoints,
      setMeasurePoints,
      clearMeasurement,
      measureModeActive,
      setMeasureModeActive,
      toggleMeasureMode,
      showBandsOnMap,
      setShowBandsOnMap,
      toggleShowBandsOnMap,
      clusteringLevel,
      setClusteringLevel,
      highlightUnicoDeclared,
      setHighlightUnicoDeclared,
      toggleHighlightUnicoDeclared,
      showUnicoProjects,
      setShowUnicoProjects,
      toggleShowUnicoProjects,
      sectionsMenuOpen,
      setSectionsMenuOpen,
      toggleSectionsMenu,
      gpsLoading,
      gpsError,
      requestGpsLocation,
      focusAntennaOnMap,
      jumpToCoordinates,
    }),
    [
      theme,
      toggleTheme,
      viewMode,
      setViewMode,
      toggleViewMode,
      isMobileView,
      styleId,
      setStyleId,
      searchQuery,
      selectedComunidad,
      setSelectedComunidad,
      selectedProvince,
      setSelectedProvince,
      selectedBands,
      toggleBand,
      clearBands,
      exclusiveBands,
      onlyUnicoDeclared,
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
      radarPoint,
      setRadarPoint,
      radarRadiusKm,
      setRadarRadiusKm,
      radarModeActive,
      toggleRadarMode,
      measurePoints,
      clearMeasurement,
      measureModeActive,
      toggleMeasureMode,
      showBandsOnMap,
      setShowBandsOnMap,
      toggleShowBandsOnMap,
      clusteringLevel,
      setClusteringLevel,
      highlightUnicoDeclared,
      setHighlightUnicoDeclared,
      toggleHighlightUnicoDeclared,
      showUnicoProjects,
      setShowUnicoProjects,
      toggleShowUnicoProjects,
      sectionsMenuOpen,
      setSectionsMenuOpen,
      toggleSectionsMenu,
      gpsLoading,
      gpsError,
      requestGpsLocation,
      focusAntennaOnMap,
      jumpToCoordinates,
    ],
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}
