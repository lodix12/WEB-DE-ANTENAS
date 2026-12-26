import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AlertCircle,
  Check,
  Group,
  Layers,
  Loader2,
  LocateFixed,
  Lock,
  LockOpen,
  MapPin,
  Moon,
  Radio,
  RadioTower,
  Ruler,
  TrainFront,
  Ungroup,
  X,
} from 'lucide-react';
import { formatUnicoInt } from '../../hooks/useUnico5gData';
import {
  DEFAULT_GOOGLE_DARK_ENABLED,
  DEFAULT_GOOGLE_TRANSIT_ENABLED,
  OPENFREEMAP_STYLES,
  getMapStyleOption,
  isGoogleMapsStyleId,
  type OpenFreeMapStyleOption,
} from '../../types/antena';
import {
  CARTELES_5G_MODE_OPTIONS,
  CLUSTERING_LEVEL_OPTIONS,
  DEFAULT_CARTELES_5G_MODE,
  DEFAULT_CLUSTERING_LEVEL,
  DEFAULT_MICROS_MODE,
  MICROS_MODE_OPTIONS,
  computePinOperatorsPopoverPosition,
  getCarteles5gModeConfig,
  getClusteringLevelConfig,
  getMicrosModeConfig,
  type Carteles5gMode,
  type ClusteringLevel,
  type MeasurePoint,
  type MicrosMode,
  type PinMenuProgram,
  type PinPopoverAnchorRect,
} from '../../types/map';
import {
  ALL_UNICO_FASES,
  UNICO_OPERATOR_META,
  UNICO_OPERATOR_ORDER,
  type UnicoFase,
  type UnicoOperatorKey,
} from '../../types/unico5g';
import {
  RMR_OPERATOR_ORDER,
  type RedesMuyRuralesOperatorKey,
} from '../../types/redesMuyRurales5g';
import {
  UNICO_BACKHAUL_OPERATOR_META,
  UNICO_BACKHAUL_OPERATOR_ORDER,
  type UnicoBackhaulOperatorKey,
} from '../../types/unicoBackhaul';
import {
  createLongPressTracker,
  type LongPressTracker,
} from '../../utils/longPress';
import {
  Cartel5gIcon,
  CemeteryIcon,
  EuFlagIcon,
  FiberBackhaulIcon,
  MicroCellIcon,
  PrtrIcon,
} from './MapLayerIcons';

const EMPTY_MEASURE_POINTS: MeasurePoint[] = [];

function normalizeOperatorSelection<T extends string>(
  order: readonly T[],
  selected: readonly T[] | undefined,
): T[] {
  if (!selected) {
    return [...order];
  }
  const set = new Set(selected);
  return order.filter((key) => set.has(key));
}

function appendLongPressHint(baseTitle: string, isFiltered: boolean): string {
  const hint = 'Mantén pulsado para elegir empresas';
  if (isFiltered) {
    return `${baseTitle} (filtro de empresas activo). ${hint}`;
  }
  return `${baseTitle}. ${hint}`;
}

interface PinOperatorOptionItem {
  key: string;
  label: string;
  color: string;
  count: number;
  isDarkDot: boolean;
}

export interface MapOverlaysProps {
  styleId: OpenFreeMapStyleOption['id'];
  onStyleChange: (styleId: OpenFreeMapStyleOption['id']) => void;
  showGoogleTransit?: boolean;
  onToggleShowGoogleTransit?: () => void;
  googleDarkMode?: boolean;
  onToggleGoogleDarkMode?: () => void;
  measurePoints?: MeasurePoint[];
  onMeasurePointsChange?: (points: MeasurePoint[]) => void;
  measureModeActive?: boolean;
  onToggleMeasureMode?: () => void;
  lock3dPitch?: boolean;
  onToggleLock3dPitch?: () => void;
  cemeteryMode?: boolean;
  onToggleCemeteryMode?: () => void;
  showBandsOnMap?: boolean;
  onToggleShowBandsOnMap?: () => void;
  clusteringLevel?: ClusteringLevel;
  onClusteringLevelChange?: (level: ClusteringLevel) => void;
  carteles5gMode?: Carteles5gMode;
  onCarteles5gModeChange?: (mode: Carteles5gMode) => void;
  microsMode?: MicrosMode;
  onMicrosModeChange?: (mode: MicrosMode) => void;
  activeUnicoFases?: readonly UnicoFase[];
  onToggleUnicoFase?: (fase: UnicoFase) => void;
  highlightUnicoDeclared?: boolean;
  onToggleHighlightUnicoDeclared?: () => void;
  showUnicoProjects?: boolean;
  onToggleShowUnicoProjects?: () => void;
  unicoProjectsCount?: number;
  unicoProjectOperators?: readonly UnicoOperatorKey[];
  onUnicoProjectOperatorsChange?: (ops: UnicoOperatorKey[]) => void;
  unicoProjectCountsByOperator?: Partial<Record<UnicoOperatorKey, number>>;
  showUnicoMissingProjects?: boolean;
  onToggleShowUnicoMissingProjects?: () => void;
  unicoMissingProjectsCount?: number;
  highlightRmrDeclared?: boolean;
  onToggleHighlightRmrDeclared?: () => void;
  showRmrProjects?: boolean;
  onToggleShowRmrProjects?: () => void;
  rmrProjectsCount?: number;
  rmrProjectOperators?: readonly RedesMuyRuralesOperatorKey[];
  onRmrProjectOperatorsChange?: (ops: RedesMuyRuralesOperatorKey[]) => void;
  rmrProjectCountsByOperator?: Partial<Record<RedesMuyRuralesOperatorKey, number>>;
  showRmrMissingProjects?: boolean;
  onToggleShowRmrMissingProjects?: () => void;
  rmrMissingProjectsCount?: number;
  highlightUnicoBackhaul?: boolean;
  onToggleHighlightUnicoBackhaul?: () => void;
  showUnicoBackhaulProjects?: boolean;
  onToggleShowUnicoBackhaulProjects?: () => void;
  showUnicoBackhaulMissingProjects?: boolean;
  onToggleShowUnicoBackhaulMissingProjects?: () => void;
  backhaulMissingProjectsCount?: number;
  backhaulProjectsCount?: number;
  backhaulProjectOperators?: readonly UnicoBackhaulOperatorKey[];
  onBackhaulProjectOperatorsChange?: (ops: UnicoBackhaulOperatorKey[]) => void;
  backhaulProjectCountsByOperator?: Partial<
    Record<UnicoBackhaulOperatorKey, number>
  >;
  onFlyToRegion: (lon: number, lat: number, zoom: number) => void;
}

export function MapOverlays({
  styleId,
  onStyleChange,
  showGoogleTransit = DEFAULT_GOOGLE_TRANSIT_ENABLED,
  onToggleShowGoogleTransit,
  googleDarkMode = DEFAULT_GOOGLE_DARK_ENABLED,
  onToggleGoogleDarkMode,
  measurePoints = EMPTY_MEASURE_POINTS,
  onMeasurePointsChange,
  measureModeActive,
  onToggleMeasureMode,
  lock3dPitch = true,
  onToggleLock3dPitch,
  cemeteryMode = false,
  onToggleCemeteryMode,
  showBandsOnMap = false,
  onToggleShowBandsOnMap,
  clusteringLevel = DEFAULT_CLUSTERING_LEVEL,
  onClusteringLevelChange,
  carteles5gMode = DEFAULT_CARTELES_5G_MODE,
  onCarteles5gModeChange,
  microsMode = DEFAULT_MICROS_MODE,
  onMicrosModeChange,
  activeUnicoFases = ALL_UNICO_FASES,
  onToggleUnicoFase,
  highlightUnicoDeclared = true,
  onToggleHighlightUnicoDeclared,
  showUnicoProjects = false,
  onToggleShowUnicoProjects,
  unicoProjectsCount = 0,
  unicoProjectOperators,
  onUnicoProjectOperatorsChange,
  unicoProjectCountsByOperator,
  showUnicoMissingProjects = false,
  onToggleShowUnicoMissingProjects,
  unicoMissingProjectsCount = 0,
  highlightRmrDeclared = true,
  onToggleHighlightRmrDeclared,
  showRmrProjects = false,
  onToggleShowRmrProjects,
  rmrProjectsCount = 0,
  rmrProjectOperators,
  onRmrProjectOperatorsChange,
  rmrProjectCountsByOperator,
  showRmrMissingProjects = false,
  onToggleShowRmrMissingProjects,
  rmrMissingProjectsCount = 0,
  highlightUnicoBackhaul = true,
  onToggleHighlightUnicoBackhaul,
  showUnicoBackhaulProjects = false,
  onToggleShowUnicoBackhaulProjects,
  showUnicoBackhaulMissingProjects = false,
  onToggleShowUnicoBackhaulMissingProjects,
  backhaulMissingProjectsCount = 0,
  backhaulProjectsCount = 0,
  backhaulProjectOperators,
  onBackhaulProjectOperatorsChange,
  backhaulProjectCountsByOperator,
  onFlyToRegion,
}: MapOverlaysProps) {
  const [styleMenuOpen, setStyleMenuOpen] = useState(false);
  const [openPinMenuProgram, setOpenPinMenuProgram] =
    useState<PinMenuProgram | null>(null);
  const [pinAnchorRect, setPinAnchorRect] =
    useState<PinPopoverAnchorRect | null>(null);
  const [internalUnicoOperators, setInternalUnicoOperators] = useState<
    UnicoOperatorKey[]
  >(() => [...UNICO_OPERATOR_ORDER]);
  const [internalRmrOperators, setInternalRmrOperators] = useState<
    RedesMuyRuralesOperatorKey[]
  >(() => [...RMR_OPERATOR_ORDER]);
  const [internalBackhaulOperators, setInternalBackhaulOperators] = useState<
    UnicoBackhaulOperatorKey[]
  >(() => [...UNICO_BACKHAUL_OPERATOR_ORDER]);
  const [isLocating, setIsLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const stylePopoverRef = useRef<HTMLDivElement | null>(null);
  const stylePopoverDialogRef = useRef<HTMLDivElement | null>(null);
  const pinPopoverRef = useRef<HTMLDivElement | null>(null);
  const pinButtonRefs = useRef<
    Partial<Record<PinMenuProgram, HTMLButtonElement | null>>
  >({});
  const pinAnchorRectsRef = useRef<
    Partial<Record<PinMenuProgram, PinPopoverAnchorRect>>
  >({});
  const pinLongPressTrackerRef = useRef<LongPressTracker<PinMenuProgram> | null>(
    null,
  );
  const clusteringBtnRefs = useRef<
    Partial<Record<ClusteringLevel, HTMLButtonElement | null>>
  >({});
  const cartelesBtnRefs = useRef<
    Partial<Record<Carteles5gMode, HTMLButtonElement | null>>
  >({});
  const microsBtnRefs = useRef<
    Partial<Record<MicrosMode, HTMLButtonElement | null>>
  >({});

  const toggleMeasureAction = onToggleMeasureMode;
  const isMeasureActive = Boolean(measureModeActive);
  const hasActiveMeasurement =
    isMeasureActive || measurePoints.length > 0;

  const currentStyle = useMemo(() => getMapStyleOption(styleId), [styleId]);

  const currentClusteringOption = useMemo(
    () => getClusteringLevelConfig(clusteringLevel),
    [clusteringLevel],
  );

  const currentCarteles5gOption = useMemo(
    () => getCarteles5gModeConfig(carteles5gMode),
    [carteles5gMode],
  );

  const currentMicrosOption = useMemo(
    () => getMicrosModeConfig(microsMode),
    [microsMode],
  );

  const hasUnicoSection = Boolean(
    onToggleHighlightUnicoDeclared ||
      onToggleShowUnicoProjects ||
      onToggleShowUnicoMissingProjects,
  );
  const hasRmrSection = Boolean(
    onToggleHighlightRmrDeclared ||
      onToggleShowRmrProjects ||
      onToggleShowRmrMissingProjects,
  );
  const hasBackhaulSection = Boolean(
    onToggleHighlightUnicoBackhaul ||
      onToggleShowUnicoBackhaulProjects ||
      onToggleShowUnicoBackhaulMissingProjects,
  );

  const effectiveUnicoOperators = useMemo(
    () =>
      normalizeOperatorSelection(
        UNICO_OPERATOR_ORDER,
        unicoProjectOperators ?? internalUnicoOperators,
      ),
    [unicoProjectOperators, internalUnicoOperators],
  );
  const effectiveRmrOperators = useMemo(
    () =>
      normalizeOperatorSelection(
        RMR_OPERATOR_ORDER,
        rmrProjectOperators ?? internalRmrOperators,
      ),
    [rmrProjectOperators, internalRmrOperators],
  );
  const effectiveBackhaulOperators = useMemo(
    () =>
      normalizeOperatorSelection(
        UNICO_BACKHAUL_OPERATOR_ORDER,
        backhaulProjectOperators ?? internalBackhaulOperators,
      ),
    [backhaulProjectOperators, internalBackhaulOperators],
  );

  const isUnicoFiltered =
    effectiveUnicoOperators.length < UNICO_OPERATOR_ORDER.length;
  const isRmrFiltered =
    effectiveRmrOperators.length < RMR_OPERATOR_ORDER.length;
  const isBackhaulFiltered =
    effectiveBackhaulOperators.length < UNICO_BACKHAUL_OPERATOR_ORDER.length;

  const closePinMenu = useCallback(() => {
    setOpenPinMenuProgram(null);
    setPinAnchorRect(null);
  }, []);

  const closeStyleMenu = useCallback(() => {
    setOpenPinMenuProgram(null);
    setPinAnchorRect(null);
    setStyleMenuOpen(false);
  }, []);

  useEffect(() => {
    const tracker = createLongPressTracker<PinMenuProgram>({
      durationMs: 450,
      moveTolerancePx: 10,
      onTrigger: (program) => {
        const btn = pinButtonRefs.current[program];
        const nextRect = btn
          ? btn.getBoundingClientRect()
          : (pinAnchorRectsRef.current[program] ?? null);
        if (nextRect) {
          pinAnchorRectsRef.current[program] = nextRect;
          setPinAnchorRect({
            top: nextRect.top,
            bottom: nextRect.bottom,
            left: nextRect.left,
            right: nextRect.right,
            width: nextRect.width,
            height: nextRect.height,
          });
        }
        setOpenPinMenuProgram(program);
      },
    });
    pinLongPressTrackerRef.current = tracker;
    return () => {
      tracker.destroy();
      pinLongPressTrackerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!styleMenuOpen) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (pinPopoverRef.current?.contains(target)) {
        return;
      }
      if (stylePopoverRef.current?.contains(target)) {
        if (openPinMenuProgram !== null) {
          closePinMenu();
        }
        return;
      }
      closeStyleMenu();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (openPinMenuProgram !== null) {
          closePinMenu();
          return;
        }
        closeStyleMenu();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [styleMenuOpen, openPinMenuProgram, closePinMenu, closeStyleMenu]);

  useEffect(() => {
    if (!styleMenuOpen || openPinMenuProgram === null) {
      return;
    }

    const updateAnchor = () => {
      const btn = pinButtonRefs.current[openPinMenuProgram];
      if (!btn) {
        return;
      }
      const nextRect = btn.getBoundingClientRect();
      pinAnchorRectsRef.current[openPinMenuProgram] = nextRect;
      setPinAnchorRect({
        top: nextRect.top,
        bottom: nextRect.bottom,
        left: nextRect.left,
        right: nextRect.right,
        width: nextRect.width,
        height: nextRect.height,
      });
    };

    const popoverEl = stylePopoverDialogRef.current;
    popoverEl?.addEventListener('scroll', updateAnchor, { passive: true });
    window.addEventListener('resize', updateAnchor);
    return () => {
      popoverEl?.removeEventListener('scroll', updateAnchor);
      window.removeEventListener('resize', updateAnchor);
    };
  }, [styleMenuOpen, openPinMenuProgram]);

  const activePinMenuData = useMemo(() => {
    if (!openPinMenuProgram) {
      return null;
    }
    if (openPinMenuProgram === 'unico') {
      const items: PinOperatorOptionItem[] = UNICO_OPERATOR_ORDER.map((key) => ({
        key,
        label: UNICO_OPERATOR_META[key].name,
        color: UNICO_OPERATOR_META[key].color,
        count: unicoProjectCountsByOperator?.[key] ?? 0,
        isDarkDot: false,
      }));
      return {
        program: 'unico' as const,
        title: 'UNICO 5G',
        allKeys: UNICO_OPERATOR_ORDER as readonly string[],
        selectedKeys: effectiveUnicoOperators as readonly string[],
        items,
      };
    }
    if (openPinMenuProgram === 'rmr') {
      const items: PinOperatorOptionItem[] = RMR_OPERATOR_ORDER.map((key) => ({
        key,
        label: UNICO_OPERATOR_META[key].name,
        color: UNICO_OPERATOR_META[key].color,
        count: rmrProjectCountsByOperator?.[key] ?? 0,
        isDarkDot: false,
      }));
      return {
        program: 'rmr' as const,
        title: '5G Muy Rural',
        allKeys: RMR_OPERATOR_ORDER as readonly string[],
        selectedKeys: effectiveRmrOperators as readonly string[],
        items,
      };
    }
    const items: PinOperatorOptionItem[] = UNICO_BACKHAUL_OPERATOR_ORDER.map(
      (key) => ({
        key,
        label: UNICO_BACKHAUL_OPERATOR_META[key].label,
        color: UNICO_BACKHAUL_OPERATOR_META[key].pinColor,
        count: backhaulProjectCountsByOperator?.[key] ?? 0,
        isDarkDot: Boolean(UNICO_BACKHAUL_OPERATOR_META[key].needsDarkBorder),
      }),
    );
    return {
      program: 'backhaul' as const,
      title: 'UNICO Backhaul',
      allKeys: UNICO_BACKHAUL_OPERATOR_ORDER as readonly string[],
      selectedKeys: effectiveBackhaulOperators as readonly string[],
      items,
    };
  }, [
    openPinMenuProgram,
    unicoProjectCountsByOperator,
    effectiveUnicoOperators,
    rmrProjectCountsByOperator,
    effectiveRmrOperators,
    backhaulProjectCountsByOperator,
    effectiveBackhaulOperators,
  ]);

  const pinPopoverLayout = useMemo(() => {
    if (!activePinMenuData || !pinAnchorRect) {
      return null;
    }
    const viewportWidth =
      typeof window !== 'undefined' ? window.innerWidth : 1024;
    const viewportHeight =
      typeof window !== 'undefined' ? window.innerHeight : 768;
    const position = computePinOperatorsPopoverPosition(
      pinAnchorRect,
      viewportWidth,
      viewportHeight,
      activePinMenuData.items.length,
    );
    const style =
      position.placement === 'top'
        ? {
            left: `${position.left}px`,
            bottom: `${Math.max(10, Math.round(viewportHeight - pinAnchorRect.top + 8))}px`,
            maxHeight: `${position.maxHeight}px`,
          }
        : {
            left: `${position.left}px`,
            top: `${position.top}px`,
            maxHeight: `${position.maxHeight}px`,
          };
    return { position, style };
  }, [activePinMenuData, pinAnchorRect]);

  const applyProgramOperators = useCallback(
    (program: PinMenuProgram, rawNext: readonly string[]) => {
      if (program === 'unico') {
        const next = normalizeOperatorSelection(
          UNICO_OPERATOR_ORDER,
          rawNext as readonly UnicoOperatorKey[],
        );
        if (unicoProjectOperators === undefined) {
          setInternalUnicoOperators(next);
        }
        onUnicoProjectOperatorsChange?.(next);
        if (next.length >= 1 && !showUnicoProjects) {
          onToggleShowUnicoProjects?.();
        }
        return;
      }
      if (program === 'rmr') {
        const next = normalizeOperatorSelection(
          RMR_OPERATOR_ORDER,
          rawNext as readonly RedesMuyRuralesOperatorKey[],
        );
        if (rmrProjectOperators === undefined) {
          setInternalRmrOperators(next);
        }
        onRmrProjectOperatorsChange?.(next);
        if (next.length >= 1 && !showRmrProjects) {
          onToggleShowRmrProjects?.();
        }
        return;
      }
      const next = normalizeOperatorSelection(
        UNICO_BACKHAUL_OPERATOR_ORDER,
        rawNext as readonly UnicoBackhaulOperatorKey[],
      );
      if (backhaulProjectOperators === undefined) {
        setInternalBackhaulOperators(next);
      }
      onBackhaulProjectOperatorsChange?.(next);
      if (next.length >= 1 && !showUnicoBackhaulProjects) {
        onToggleShowUnicoBackhaulProjects?.();
      }
    },
    [
      unicoProjectOperators,
      onUnicoProjectOperatorsChange,
      showUnicoProjects,
      onToggleShowUnicoProjects,
      rmrProjectOperators,
      onRmrProjectOperatorsChange,
      showRmrProjects,
      onToggleShowRmrProjects,
      backhaulProjectOperators,
      onBackhaulProjectOperatorsChange,
      showUnicoBackhaulProjects,
      onToggleShowUnicoBackhaulProjects,
    ],
  );

  const handleTogglePinOperator = (operatorKey: string) => {
    if (!activePinMenuData) {
      return;
    }
    const { program, selectedKeys } = activePinMenuData;
    const exists = selectedKeys.includes(operatorKey);
    const next = exists
      ? selectedKeys.filter((key) => key !== operatorKey)
      : [...selectedKeys, operatorKey];
    applyProgramOperators(program, next);
  };

  const handlePinPointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    program: PinMenuProgram,
  ) => {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    const tracker = pinLongPressTrackerRef.current;
    if (!tracker) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    pinAnchorRectsRef.current[program] = {
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      right: rect.right,
      width: rect.width,
      height: rect.height,
    };
    if (!tracker.notePointerDown(event.pointerId)) {
      return;
    }
    tracker.arm(event.pointerId, event.clientX, event.clientY, program);
  };

  const handlePinPointerMove = (
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    pinLongPressTrackerRef.current?.notePointerMove(
      event.pointerId,
      event.clientX,
      event.clientY,
    );
  };

  const handlePinPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    pinLongPressTrackerRef.current?.notePointerUp(event.pointerId);
  };

  const handlePinPointerCancel = (
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    pinLongPressTrackerRef.current?.notePointerUp(event.pointerId);
  };

  const handlePinPointerLeave = () => {
    pinLongPressTrackerRef.current?.cancelPending();
  };

  const handlePinContextMenu = (
    event: ReactMouseEvent<HTMLButtonElement>,
  ) => {
    if (pinLongPressTrackerRef.current?.shouldSuppressContextMenu()) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  const handlePinClick = (toggleFn?: () => void) => {
    if (pinLongPressTrackerRef.current?.consumeSuppressedClick()) {
      return;
    }
    toggleFn?.();
  };

  useEffect(() => {
    if (!geoError) {
      return;
    }
    const timer = window.setTimeout(() => setGeoError(null), 5000);
    return () => window.clearTimeout(timer);
  }, [geoError]);

  const handleGeolocate = () => {
    if (!('geolocation' in navigator)) {
      setGeoError('Tu navegador no soporta geolocalización GPS.');
      return;
    }

    setGeoError(null);
    setIsLocating(true);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setIsLocating(false);
        const lat = Number(position.coords.latitude.toFixed(6));
        const lon = Number(position.coords.longitude.toFixed(6));
        onFlyToRegion(lon, lat, 14.5);
      },
      (error) => {
        setIsLocating(false);
        if (error.code === error.PERMISSION_DENIED) {
          setGeoError('Permiso de ubicación denegado en el navegador.');
        } else {
          setGeoError('No fue posible obtener la ubicación actual.');
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 60000,
      },
    );
  };

  const handleMeasureButtonClick = () => {
    if (hasActiveMeasurement) {
      onMeasurePointsChange?.([]);
      if (isMeasureActive) {
        toggleMeasureAction?.();
      }
    } else {
      toggleMeasureAction?.();
    }
  };

  const handleClusteringKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % CLUSTERING_LEVEL_OPTIONS.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex =
        (currentIndex - 1 + CLUSTERING_LEVEL_OPTIONS.length) %
        CLUSTERING_LEVEL_OPTIONS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = CLUSTERING_LEVEL_OPTIONS.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const nextOption = CLUSTERING_LEVEL_OPTIONS[nextIndex];
      onClusteringLevelChange?.(nextOption.id);
      clusteringBtnRefs.current[nextOption.id]?.focus();
    }
  };

  const handleCarteles5gKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % CARTELES_5G_MODE_OPTIONS.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex =
        (currentIndex - 1 + CARTELES_5G_MODE_OPTIONS.length) %
        CARTELES_5G_MODE_OPTIONS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = CARTELES_5G_MODE_OPTIONS.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const nextOption = CARTELES_5G_MODE_OPTIONS[nextIndex];
      onCarteles5gModeChange?.(nextOption.id);
      cartelesBtnRefs.current[nextOption.id]?.focus();
    }
  };

  const handleMicrosKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % MICROS_MODE_OPTIONS.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex =
        (currentIndex - 1 + MICROS_MODE_OPTIONS.length) %
        MICROS_MODE_OPTIONS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = MICROS_MODE_OPTIONS.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const nextOption = MICROS_MODE_OPTIONS[nextIndex];
      onMicrosModeChange?.(nextOption.id);
      microsBtnRefs.current[nextOption.id]?.focus();
    }
  };

  return (
    <div className="map-overlay-top-stack">
      <div className="map-top-row">
        {/* Herramientas cartográficas inferiores derechas: Ubicación GPS, Medición hasta 10 puntos, Bandas en mapa y Estilo OpenFreeMap + Bloqueo 3D */}
        <div className="map-tools-cluster">
          <button
            id="map-locate-gps-btn"
            type="button"
            className="map-tool-btn map-locate-btn"
            onClick={handleGeolocate}
            disabled={isLocating}
            title="Centrar mapa en mi ubicación GPS actual"
          >
            {isLocating ? (
              <Loader2 size={15} className="map-spin" aria-hidden="true" />
            ) : (
              <LocateFixed size={15} aria-hidden="true" />
            )}
            <span className="map-tool-btn-label">Mi ubicación</span>
          </button>

          {toggleMeasureAction && (
            <button
              id="map-toggle-radar-btn"
              type="button"
              className={`map-tool-btn${hasActiveMeasurement ? ' is-active' : ''}`}
              onClick={handleMeasureButtonClick}
              aria-pressed={hasActiveMeasurement}
              title={
                hasActiveMeasurement
                  ? 'Desactivar medición y borrar puntos (Esc)'
                  : 'Medir distancia seleccionando hasta 10 puntos en el mapa'
              }
            >
              <Ruler size={15} aria-hidden="true" />
              <span className="map-tool-btn-label">Medir en mapa</span>
            </button>
          )}

          {onToggleShowBandsOnMap && (
            <button
              id="map-toggle-bands-btn"
              type="button"
              className={`map-tool-btn${showBandsOnMap ? ' is-active' : ''}`}
              onClick={() => onToggleShowBandsOnMap()}
              aria-pressed={showBandsOnMap}
              title={
                showBandsOnMap
                  ? 'Ocultar las tarjetas de códigos de banda en el mapa'
                  : 'Mostrar directamente los códigos de banda que emite cada antena sin hacer clic'
              }
            >
              <Radio size={15} aria-hidden="true" />
              <span className="map-tool-btn-label">Mostrar bandas</span>
            </button>
          )}

          <div className="map-style-switcher-wrap" ref={stylePopoverRef}>
            <button
              id="map-style-switcher-btn"
              type="button"
              className={`map-tool-btn map-style-switcher-btn${styleMenuOpen ? ' is-active' : ''}`}
              onClick={() =>
                styleMenuOpen ? closeStyleMenu() : setStyleMenuOpen(true)
              }
              aria-haspopup="dialog"
              aria-expanded={styleMenuOpen}
              title="Cambiar estilo cartográfico y opciones de vista del mapa"
            >
              <Layers size={15} aria-hidden="true" />
              <span className="map-tool-btn-label">{currentStyle.label}</span>
            </button>

            {styleMenuOpen && (
              <>
                <div
                  ref={stylePopoverDialogRef}
                  className="map-style-popover"
                  role="dialog"
                  aria-label="Opciones de cartografía y vista del mapa"
                >
                  <div className="map-style-popover-header">
                    Capas cartográficas
                  </div>

                  <div
                    className="map-style-options-list"
                    role="group"
                    aria-label="Capas cartográficas del mapa"
                  >
                    {OPENFREEMAP_STYLES.map((option) => {
                      const selected = option.id === styleId;
                      const supportsGoogleTransit = isGoogleMapsStyleId(
                        option.id,
                      );
                      const supportsGoogleDark = option.id === 'google-standard';
                      const hasCardActions =
                        supportsGoogleTransit || supportsGoogleDark;
                      const isDarkPreview =
                        supportsGoogleDark && googleDarkMode;

                      const styleButton = (
                        <button
                          key={hasCardActions ? undefined : option.id}
                          id={`map-style-option-${option.id}`}
                          type="button"
                          aria-pressed={selected}
                          className={
                            hasCardActions
                              ? 'map-style-option-trigger'
                              : `map-style-option${selected ? ' is-selected' : ''}`
                          }
                          title={option.label}
                          onClick={() => {
                            onStyleChange(option.id);
                            closeStyleMenu();
                          }}
                        >
                          <span
                            className="map-style-swatch"
                            data-style={option.id}
                            data-dark={isDarkPreview ? 'true' : undefined}
                            aria-hidden="true"
                          >
                            {selected && (
                              <Check
                                size={12}
                                strokeWidth={3}
                                className="map-style-check"
                                aria-hidden="true"
                              />
                            )}
                          </span>
                          <span className="map-style-option-title">
                            {option.label}
                          </span>
                        </button>
                      );

                      if (!hasCardActions) {
                        return styleButton;
                      }

                      return (
                        <div
                          key={option.id}
                          className={`map-style-option-card${selected ? ' is-selected' : ''}`}
                        >
                          {styleButton}
                          <div className="map-style-option-actions">
                            {supportsGoogleTransit && (
                              <button
                                id={`map-google-transit-toggle-${option.id}`}
                                type="button"
                                role="switch"
                                aria-checked={showGoogleTransit}
                                aria-label={`Líneas de Metro y Renfe Cercanías en ${option.label}`}
                                title={
                                  showGoogleTransit
                                    ? 'Ocultar líneas de Metro y Renfe Cercanías (Google Maps)'
                                    : 'Mostrar líneas de Metro y Renfe Cercanías (Google Maps)'
                                }
                                className={`map-style-transit-btn${showGoogleTransit ? ' is-active' : ''}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onToggleShowGoogleTransit?.();
                                }}
                              >
                                <TrainFront
                                  size={13}
                                  strokeWidth={2.2}
                                  aria-hidden="true"
                                />
                              </button>
                            )}

                            {supportsGoogleDark && (
                              <button
                                id="map-google-dark-toggle"
                                type="button"
                                role="switch"
                                aria-checked={googleDarkMode}
                                aria-label={`Modo oscuro en ${option.label}`}
                                title={
                                  googleDarkMode
                                    ? 'Desactivar modo oscuro en Google Maps'
                                    : 'Activar modo oscuro en Google Maps'
                                }
                                className={`map-style-transit-btn map-style-dark-btn${googleDarkMode ? ' is-active' : ''}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onToggleGoogleDarkMode?.();
                                }}
                              >
                                <Moon
                                  size={13}
                                  strokeWidth={2.2}
                                  aria-hidden="true"
                                />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {(hasRmrSection || hasUnicoSection) && (
                    <div
                      className={`map-dual-layer-row map-subsidies-row${hasRmrSection && hasUnicoSection ? '' : ' is-single'}`}
                    >
                      {hasRmrSection && (
                      <div
                        id="map-rmr-5g-section"
                        className="map-layer-group-card map-unico-5g-card map-rmr-5g-card"
                        role="group"
                        aria-labelledby="map-rmr-5g-heading"
                      >
                        <div
                          id="map-rmr-5g-heading"
                          className="map-layer-group-header"
                        >
                          <PrtrIcon className="map-rmr-prtr-icon" />
                          <span className="map-layer-group-title">
                            5G MUY RURAL
                          </span>
                          <PrtrIcon className="map-rmr-prtr-icon" />
                        </div>

                        <div className="map-unico-actions-grid">
                          {onToggleHighlightRmrDeclared && (
                            <button
                              id="map-highlight-rmr-option"
                              type="button"
                              role="switch"
                              aria-checked={highlightRmrDeclared}
                              className={`map-unico-action-btn is-highlight is-rmr${highlightRmrDeclared ? ' is-rmr-active' : ''}`}
                              title={
                                highlightRmrDeclared
                                  ? 'Desactivar resaltado con aro marrón y verde en antenas declaradas 5G Redes Muy Rurales'
                                  : 'Destacar con aro marrón y verde las antenas declaradas en 5G Redes Muy Rurales'
                              }
                              onClick={() => onToggleHighlightRmrDeclared()}
                            >
                              <span
                                className="map-unico-action-icon"
                                aria-hidden="true"
                              >
                                <RadioTower size={15} aria-hidden="true" />
                              </span>
                              <span className="map-unico-action-label">
                                RESALTAR
                              </span>
                            </button>
                          )}

                          {onToggleShowRmrProjects && (
                            <button
                              ref={(node) => {
                                pinButtonRefs.current.rmr = node;
                              }}
                              id="map-rmr-projects-option"
                              type="button"
                              role="switch"
                              aria-checked={showRmrProjects}
                              aria-label="Mostrar todas las coordenadas oficiales 5G Redes Muy Rurales"
                              className={`map-unico-action-btn is-coords is-icon-only is-rmr${showRmrProjects ? ' is-rmr-coords-active' : ''}${isRmrFiltered ? ' has-operator-filter' : ''}`}
                              title={appendLongPressHint(
                                rmrProjectsCount > 0
                                  ? `Mostrar todas las coordenadas oficiales exactas 5G Redes Muy Rurales (${formatUnicoInt(rmrProjectsCount)} ubicaciones)`
                                  : 'Mostrar todas las coordenadas oficiales exactas de proyectos 5G Redes Muy Rurales',
                                isRmrFiltered,
                              )}
                              onPointerDown={(event) =>
                                handlePinPointerDown(event, 'rmr')
                              }
                              onPointerMove={handlePinPointerMove}
                              onPointerUp={handlePinPointerUp}
                              onPointerCancel={handlePinPointerCancel}
                              onPointerLeave={handlePinPointerLeave}
                              onContextMenu={handlePinContextMenu}
                              onClick={() =>
                                handlePinClick(onToggleShowRmrProjects)
                              }
                            >
                              <span
                                className="map-unico-action-icon"
                                aria-hidden="true"
                              >
                                <MapPin size={15} aria-hidden="true" />
                              </span>
                              {isRmrFiltered && (
                                <span
                                  className="map-pin-filter-badge"
                                  aria-hidden="true"
                                >
                                  {effectiveRmrOperators.length}
                                </span>
                              )}
                            </button>
                          )}

                          {onToggleShowRmrMissingProjects && (
                            <button
                              id="map-rmr-missing-option"
                              type="button"
                              role="switch"
                              aria-checked={showRmrMissingProjects}
                              className={`map-unico-action-btn is-missing is-rmr${showRmrMissingProjects ? ' is-rmr-missing-active' : ''}`}
                              title={
                                rmrMissingProjectsCount > 0
                                  ? showRmrProjects
                                    ? `Resaltar proyectos 5G Redes Muy Rurales sin declarar sobre todas las coordenadas (${formatUnicoInt(rmrMissingProjectsCount)} pendientes)`
                                    : `Mostrar solo proyectos 5G Redes Muy Rurales sin declarar (${formatUnicoInt(rmrMissingProjectsCount)} pendientes); junto a la chincheta, resalta los que faltan`
                                  : showRmrProjects
                                    ? 'Resaltar proyectos 5G Redes Muy Rurales sin declarar sobre todas las coordenadas'
                                    : 'Mostrar solo proyectos 5G Redes Muy Rurales sin declarar; junto a la chincheta, resalta los que faltan'
                              }
                              onClick={() => onToggleShowRmrMissingProjects()}
                            >
                              <span
                                className="map-unico-action-icon"
                                aria-hidden="true"
                              >
                                <AlertCircle size={14} aria-hidden="true" />
                              </span>
                              <span className="map-unico-action-label">
                                FALTAN
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                      {hasUnicoSection && (
                      <div
                        id="map-unico-5g-section"
                        className="map-layer-group-card map-unico-5g-card"
                        role="group"
                        aria-labelledby="map-unico-5g-heading"
                      >
                        <div
                          id="map-unico-5g-heading"
                          className="map-layer-group-header map-unico-header-with-fases"
                        >
                          <span
                            className="map-unico-header-spacer"
                            aria-hidden="true"
                          />
                          <span className="map-unico-header-title-wrap">
                            <EuFlagIcon className="map-unico-eu-flag" />
                            <span className="map-layer-group-title">
                              UNICO 5G
                            </span>
                            <EuFlagIcon className="map-unico-eu-flag" />
                          </span>
                          {onToggleUnicoFase && (
                            <div
                              className="map-unico-fases-group"
                              role="group"
                              aria-label="Fases UNICO 5G"
                            >
                              {(() => {
                                const allFasesActive =
                                  activeUnicoFases.includes(1) &&
                                  activeUnicoFases.includes(2);
                                return ALL_UNICO_FASES.map((fase) => {
                                  const isActive =
                                    activeUnicoFases.includes(fase);
                                  const isSelected = isActive && !allFasesActive;
                                  const title = allFasesActive
                                    ? `Mostrar solo proyectos UNICO 5G Fase ${fase}`
                                    : isSelected
                                      ? 'Volver a mostrar Fase 1 y Fase 2 UNICO 5G'
                                      : `Añadir también proyectos UNICO 5G Fase ${fase}`;
                                  return (
                                    <button
                                      key={fase}
                                      id={`map-unico-fase-${fase}-btn`}
                                      type="button"
                                      className={`map-unico-fase-btn ${isSelected ? 'is-active is-selected' : isActive ? 'is-active' : 'is-inactive'}`}
                                      aria-pressed={isActive}
                                      aria-label={`Fase ${fase} UNICO 5G`}
                                      title={title}
                                      onClick={() => onToggleUnicoFase(fase)}
                                    >
                                      {fase}
                                    </button>
                                  );
                                });
                              })()}
                            </div>
                          )}
                        </div>

                        <div className="map-unico-actions-grid">
                          {onToggleHighlightUnicoDeclared && (
                            <button
                              id="map-highlight-unico-option"
                              type="button"
                              role="switch"
                              aria-checked={highlightUnicoDeclared}
                              className={`map-unico-action-btn is-highlight${highlightUnicoDeclared ? ' is-unico-active' : ''}`}
                              title={
                                highlightUnicoDeclared
                                  ? 'Desactivar resaltado con aro verde en antenas declaradas UNICO 5G'
                                  : 'Destacar con aro verde las antenas declaradas en UNICO 5G'
                              }
                              onClick={() => onToggleHighlightUnicoDeclared()}
                            >
                              <span
                                className="map-unico-action-icon"
                                aria-hidden="true"
                              >
                                <RadioTower size={15} aria-hidden="true" />
                              </span>
                              <span className="map-unico-action-label">
                                RESALTAR
                              </span>
                            </button>
                          )}

                          {onToggleShowUnicoProjects && (
                            <button
                              ref={(node) => {
                                pinButtonRefs.current.unico = node;
                              }}
                              id="map-unico-projects-option"
                              type="button"
                              role="switch"
                              aria-checked={showUnicoProjects}
                              aria-label="Mostrar todas las coordenadas oficiales UNICO 5G"
                              className={`map-unico-action-btn is-coords is-icon-only${showUnicoProjects ? ' is-unico-coords-active' : ''}${isUnicoFiltered ? ' has-operator-filter' : ''}`}
                              title={appendLongPressHint(
                                unicoProjectsCount > 0
                                  ? `Mostrar todas las coordenadas oficiales exactas UNICO 5G (${formatUnicoInt(unicoProjectsCount)} ubicaciones)`
                                  : 'Mostrar todas las coordenadas oficiales exactas de proyectos UNICO 5G',
                                isUnicoFiltered,
                              )}
                              onPointerDown={(event) =>
                                handlePinPointerDown(event, 'unico')
                              }
                              onPointerMove={handlePinPointerMove}
                              onPointerUp={handlePinPointerUp}
                              onPointerCancel={handlePinPointerCancel}
                              onPointerLeave={handlePinPointerLeave}
                              onContextMenu={handlePinContextMenu}
                              onClick={() =>
                                handlePinClick(onToggleShowUnicoProjects)
                              }
                            >
                              <span
                                className="map-unico-action-icon"
                                aria-hidden="true"
                              >
                                <MapPin size={15} aria-hidden="true" />
                              </span>
                              {isUnicoFiltered && (
                                <span
                                  className="map-pin-filter-badge"
                                  aria-hidden="true"
                                >
                                  {effectiveUnicoOperators.length}
                                </span>
                              )}
                            </button>
                          )}

                          {onToggleShowUnicoMissingProjects && (
                            <button
                              id="map-unico-missing-option"
                              type="button"
                              role="switch"
                              aria-checked={showUnicoMissingProjects}
                              className={`map-unico-action-btn is-missing${showUnicoMissingProjects ? ' is-unico-missing-active' : ''}`}
                              title={
                                unicoMissingProjectsCount > 0
                                  ? showUnicoProjects
                                    ? `Resaltar proyectos UNICO 5G sin declarar sobre todas las coordenadas (${formatUnicoInt(unicoMissingProjectsCount)} pendientes)`
                                    : `Mostrar solo proyectos UNICO 5G sin declarar (${formatUnicoInt(unicoMissingProjectsCount)} pendientes); junto a la chincheta, resalta los que faltan`
                                  : showUnicoProjects
                                    ? 'Resaltar proyectos UNICO 5G sin declarar sobre todas las coordenadas'
                                    : 'Mostrar solo proyectos UNICO 5G sin declarar; junto a la chincheta, resalta los que faltan'
                              }
                              onClick={() => onToggleShowUnicoMissingProjects()}
                            >
                              <span
                                className="map-unico-action-icon"
                                aria-hidden="true"
                              >
                                <AlertCircle size={14} aria-hidden="true" />
                              </span>
                              <span className="map-unico-action-label">
                                FALTAN
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    </div>
                  )}

                  <div
                    className={`map-dual-layer-row map-clustering-backhaul-row${hasBackhaulSection ? '' : ' is-single'}`}
                  >
                    <div
                      id="map-clustering-level-control"
                      className="map-layer-group-card map-clustering-control map-clustering-card"
                      data-clustering-level={currentClusteringOption.id}
                    >
                      <div className="map-clustering-header">
                        <span
                          className="map-lock-3d-icon map-clustering-icon"
                          aria-hidden="true"
                        >
                          {currentClusteringOption.id === 'none' ? (
                            <Ungroup size={15} aria-hidden="true" />
                          ) : (
                            <Group size={15} aria-hidden="true" />
                          )}
                        </span>
                        <span className="map-style-option-body">
                          <span className="map-style-option-title map-style-option-name">
                            Nivel de clustering
                          </span>
                          <span
                            id="map-clustering-level-desc"
                            className="map-style-option-desc"
                          >
                            {currentClusteringOption.description}
                          </span>
                        </span>
                      </div>

                      <div
                        className="map-clustering-segmented"
                        role="radiogroup"
                        aria-label="Nivel de clustering"
                        aria-describedby="map-clustering-level-desc"
                      >
                        {CLUSTERING_LEVEL_OPTIONS.map((option, index) => {
                          const selected =
                            option.id === currentClusteringOption.id;
                          return (
                            <button
                              key={option.id}
                              ref={(node) => {
                                clusteringBtnRefs.current[option.id] = node;
                              }}
                              id={`map-clustering-level-${option.id}`}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              tabIndex={selected ? 0 : -1}
                              className={`map-clustering-segment${selected ? ' is-selected' : ''}`}
                              title={option.description}
                              onClick={() =>
                                onClusteringLevelChange?.(option.id)
                              }
                              onKeyDown={(event) =>
                                handleClusteringKeyDown(event, index)
                              }
                            >
                              {option.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {hasBackhaulSection && (
                      <div
                        id="map-backhaul-section"
                        className="map-layer-group-card map-unico-5g-card map-backhaul-card"
                        role="group"
                        aria-labelledby="map-backhaul-heading"
                      >
                        <div
                          id="map-backhaul-heading"
                          className="map-layer-group-header"
                        >
                          <FiberBackhaulIcon
                            className="map-backhaul-title-icon"
                            size={16}
                          />
                          <span className="map-layer-group-title">
                            UNICO BACKHAUL
                          </span>
                          <FiberBackhaulIcon
                            className="map-backhaul-title-icon"
                            size={16}
                          />
                        </div>

                        <div className="map-backhaul-actions-grid">
                          {onToggleHighlightUnicoBackhaul && (
                            <button
                              id="map-highlight-backhaul-option"
                              type="button"
                              role="switch"
                              aria-checked={highlightUnicoBackhaul}
                              className={`map-unico-action-btn is-highlight is-backhaul${highlightUnicoBackhaul ? ' is-backhaul-active' : ''}`}
                              title={
                                highlightUnicoBackhaul
                                  ? 'Desactivar resaltado con aro amarillo en antenas enlazadas con UNICO Backhaul'
                                  : 'Destacar con aro amarillo las antenas enlazadas con UNICO Backhaul'
                              }
                              onClick={() => onToggleHighlightUnicoBackhaul()}
                            >
                              <span
                                className="map-unico-action-icon"
                                aria-hidden="true"
                              >
                                <FiberBackhaulIcon size={15} />
                              </span>
                              <span className="map-unico-action-label">
                                RESALTAR
                              </span>
                            </button>
                          )}

                          {onToggleShowUnicoBackhaulProjects && (
                            <button
                              ref={(node) => {
                                pinButtonRefs.current.backhaul = node;
                              }}
                              id="map-backhaul-projects-option"
                              type="button"
                              role="switch"
                              aria-checked={showUnicoBackhaulProjects}
                              aria-label="Mostrar ubicaciones oficiales UNICO Backhaul"
                              className={`map-unico-action-btn is-coords is-icon-only is-backhaul${showUnicoBackhaulProjects ? ' is-backhaul-coords-active' : ''}${isBackhaulFiltered ? ' has-operator-filter' : ''}`}
                              title={appendLongPressHint(
                                backhaulProjectsCount > 0
                                  ? `Mostrar ubicaciones UNICO Backhaul (${formatUnicoInt(backhaulProjectsCount)})`
                                  : 'Mostrar ubicaciones oficiales de UNICO Backhaul',
                                isBackhaulFiltered,
                              )}
                              onPointerDown={(event) =>
                                handlePinPointerDown(event, 'backhaul')
                              }
                              onPointerMove={handlePinPointerMove}
                              onPointerUp={handlePinPointerUp}
                              onPointerCancel={handlePinPointerCancel}
                              onPointerLeave={handlePinPointerLeave}
                              onContextMenu={handlePinContextMenu}
                              onClick={() =>
                                handlePinClick(
                                  onToggleShowUnicoBackhaulProjects,
                                )
                              }
                            >
                              <span
                                className="map-unico-action-icon"
                                aria-hidden="true"
                              >
                                <MapPin size={15} aria-hidden="true" />
                              </span>
                              {isBackhaulFiltered && (
                                <span
                                  className="map-pin-filter-badge"
                                  aria-hidden="true"
                                >
                                  {effectiveBackhaulOperators.length}
                                </span>
                              )}
                            </button>
                          )}

                          {onToggleShowUnicoBackhaulMissingProjects && (
                            <button
                              id="map-backhaul-missing-option"
                              type="button"
                              role="switch"
                              aria-checked={showUnicoBackhaulMissingProjects}
                              className={`map-unico-action-btn is-missing is-backhaul${showUnicoBackhaulMissingProjects ? ' is-backhaul-missing-active' : ''}`}
                              title={
                                backhaulMissingProjectsCount > 0
                                  ? showUnicoBackhaulProjects
                                    ? `Resaltar emplazamientos Backhaul de Telefónica y Orange (+ Totem) sin declarar sobre las ubicaciones visibles (${formatUnicoInt(backhaulMissingProjectsCount)} pendientes)`
                                    : `Mostrar solo emplazamientos Backhaul de Telefónica y Orange (+ Totem) sin declarar (${formatUnicoInt(backhaulMissingProjectsCount)} pendientes); junto a la chincheta, resalta los que faltan`
                                  : showUnicoBackhaulProjects
                                    ? 'Resaltar emplazamientos Backhaul de Telefónica y Orange (+ Totem) sin declarar sobre las ubicaciones visibles'
                                    : 'Mostrar solo emplazamientos Backhaul de Telefónica y Orange (+ Totem) sin declarar; junto a la chincheta, resalta los que faltan'
                              }
                              onClick={() =>
                                onToggleShowUnicoBackhaulMissingProjects()
                              }
                            >
                              <span
                                className="map-unico-action-icon"
                                aria-hidden="true"
                              >
                                <AlertCircle size={14} aria-hidden="true" />
                              </span>
                              <span className="map-unico-action-label">
                                FALTAN
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="map-dual-layer-row map-small-cells-row">
                    <div
                      id="map-micros-control"
                      className="map-layer-group-card map-micros-card"
                      data-micros-mode={currentMicrosOption.id}
                    >
                      <div
                        id="map-micros-heading"
                        className="map-layer-group-header"
                      >
                        <MicroCellIcon
                          side="left"
                          className="map-micros-icon"
                        />
                        <span className="map-layer-group-title">MICROS</span>
                        <MicroCellIcon
                          side="right"
                          className="map-micros-icon"
                        />
                      </div>

                      <div
                        className="map-micros-segmented"
                        role="radiogroup"
                        aria-labelledby="map-micros-heading"
                      >
                        {MICROS_MODE_OPTIONS.map((option, index) => {
                          const selected = option.id === currentMicrosOption.id;
                          return (
                            <button
                              key={option.id}
                              ref={(node) => {
                                microsBtnRefs.current[option.id] = node;
                              }}
                              id={`map-micros-${option.id}`}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              tabIndex={selected ? 0 : -1}
                              data-mode={option.id}
                              className={`map-micros-segment${selected ? ' is-selected' : ''}`}
                              title={option.description}
                              onClick={() => onMicrosModeChange?.(option.id)}
                              onKeyDown={(event) =>
                                handleMicrosKeyDown(event, index)
                              }
                            >
                              {option.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div
                      id="map-carteles-5g-control"
                      className="map-layer-group-card map-carteles-5g-card"
                      data-carteles-5g-mode={currentCarteles5gOption.id}
                    >
                      <div
                        id="map-carteles-5g-heading"
                        className="map-layer-group-header"
                      >
                        <Cartel5gIcon
                          side="left"
                          className="map-carteles-5g-icon"
                        />
                        <span className="map-layer-group-title">
                          CARTELES 5G
                        </span>
                        <Cartel5gIcon
                          side="right"
                          className="map-carteles-5g-icon"
                        />
                      </div>

                      <div
                        className="map-carteles-5g-segmented"
                        role="radiogroup"
                        aria-labelledby="map-carteles-5g-heading"
                      >
                        {CARTELES_5G_MODE_OPTIONS.map((option, index) => {
                          const selected =
                            option.id === currentCarteles5gOption.id;
                          return (
                            <button
                              key={option.id}
                              ref={(node) => {
                                cartelesBtnRefs.current[option.id] = node;
                              }}
                              id={`map-carteles-5g-${option.id}`}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              tabIndex={selected ? 0 : -1}
                              data-mode={option.id}
                              className={`map-carteles-5g-segment${selected ? ' is-selected' : ''}`}
                              title={option.description}
                              onClick={() =>
                                onCarteles5gModeChange?.(option.id)
                              }
                              onKeyDown={(event) =>
                                handleCarteles5gKeyDown(event, index)
                              }
                            >
                              {option.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {(onToggleLock3dPitch || onToggleCemeteryMode) && (
                    <div
                      className={`map-bottom-actions-row${
                        onToggleLock3dPitch && onToggleCemeteryMode
                          ? ''
                          : ' is-single'
                      }`}
                    >
                      {onToggleLock3dPitch && (
                        <button
                          id="map-lock-3d-option"
                          type="button"
                          role="switch"
                          aria-checked={lock3dPitch}
                          aria-label="Bloquear vista 3D / inclinación vertical"
                          title={
                            lock3dPitch
                              ? 'Bloqueo 3D activo (plano cenital 2D a 0°). Pulsa para desbloquear la vista 3D'
                              : 'Vista 3D desbloqueada. Pulsa para bloquear en plano cenital 2D (0°)'
                          }
                          className={`map-bottom-toggle-btn map-lock-3d-option${lock3dPitch ? ' is-locked' : ''}`}
                          onClick={() => onToggleLock3dPitch()}
                        >
                          <span
                            className="map-bottom-toggle-icon"
                            aria-hidden="true"
                          >
                            {lock3dPitch ? (
                              <Lock
                                size={13}
                                strokeWidth={2.25}
                                aria-hidden="true"
                              />
                            ) : (
                              <LockOpen
                                size={13}
                                strokeWidth={2.25}
                                aria-hidden="true"
                              />
                            )}
                          </span>
                          <span className="map-bottom-toggle-label">3D</span>
                        </button>
                      )}

                      {onToggleCemeteryMode && (
                        <button
                          id="map-cemetery-option"
                          type="button"
                          role="switch"
                          aria-checked={cemeteryMode}
                          aria-label="Modo Cementerio: mostrar antenas eliminadas en el mapa"
                          title={
                            cemeteryMode
                              ? 'Modo Cementerio activo: mostrando antenas eliminadas. Pulsa para volver al mapa de antenas activas'
                              : 'Activar modo Cementerio para ver en el mapa las antenas eliminadas del censo'
                          }
                          className={`map-bottom-toggle-btn map-cemetery-option${cemeteryMode ? ' is-cemetery-active' : ''}`}
                          onClick={() => onToggleCemeteryMode()}
                        >
                          <span
                            className="map-bottom-toggle-icon"
                            aria-hidden="true"
                          >
                            <CemeteryIcon className="map-cemetery-icon-svg" />
                          </span>
                          <span className="map-bottom-toggle-label">
                            Cementerio
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {activePinMenuData && pinPopoverLayout && (
                  <div
                    ref={pinPopoverRef}
                    id="map-pin-operators-popover"
                    className="map-pin-operators-popover"
                    role="dialog"
                    data-program={activePinMenuData.program}
                    data-placement={pinPopoverLayout.position.placement}
                    aria-label={`Empresas a marcar en ${activePinMenuData.title}`}
                    style={pinPopoverLayout.style}
                  >
                    <div className="map-pin-operators-header">
                      <div className="map-pin-operators-heading">
                        <span className="map-pin-operators-title">
                          {activePinMenuData.title}
                        </span>
                        <span className="map-pin-operators-subtitle">
                          Empresas a marcar
                        </span>
                      </div>
                      <button
                        id="map-pin-operators-close"
                        type="button"
                        className="map-pin-operators-close-btn"
                        aria-label="Cerrar selector de empresas"
                        title="Cerrar (Esc)"
                        onClick={closePinMenu}
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </div>

                    <div className="map-pin-operators-toolbar">
                      <div className="map-pin-operators-quick-btns">
                        <button
                          id="map-pin-operators-select-all"
                          type="button"
                          className="map-pin-operators-quick-btn"
                          onClick={() =>
                            applyProgramOperators(
                              activePinMenuData.program,
                              activePinMenuData.allKeys,
                            )
                          }
                        >
                          Todas
                        </button>
                        <button
                          id="map-pin-operators-clear-all"
                          type="button"
                          className="map-pin-operators-quick-btn"
                          disabled={activePinMenuData.selectedKeys.length === 0}
                          onClick={() =>
                            applyProgramOperators(activePinMenuData.program, [])
                          }
                        >
                          Ninguna
                        </button>
                      </div>
                      <span
                        className="map-pin-operators-count"
                        aria-live="polite"
                      >
                        {activePinMenuData.selectedKeys.length}/
                        {activePinMenuData.allKeys.length}
                      </span>
                    </div>

                    <div className="map-pin-operators-list">
                      {activePinMenuData.items.map((item) => {
                        const checked = activePinMenuData.selectedKeys.includes(
                          item.key,
                        );
                        return (
                          <button
                            key={item.key}
                            type="button"
                            role="checkbox"
                            aria-checked={checked}
                            data-operator={item.key}
                            className={`map-pin-operator-item${checked ? ' is-checked' : ''}`}
                            onClick={() => handleTogglePinOperator(item.key)}
                          >
                            <span
                              className="map-pin-operator-check"
                              aria-hidden="true"
                            >
                              {checked && (
                                <Check
                                  size={10}
                                  strokeWidth={3}
                                  aria-hidden="true"
                                />
                              )}
                            </span>
                            <span
                              className={`map-pin-operator-dot${item.isDarkDot ? ' is-dark-color' : ''}`}
                              style={{ backgroundColor: item.color }}
                              aria-hidden="true"
                            />
                            <span className="map-pin-operator-label">
                              {item.label}
                            </span>
                            {item.count > 0 && (
                              <span className="map-pin-operator-item-count">
                                {formatUnicoInt(item.count)}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {geoError && (
        <div className="map-geo-alert" role="alert">
          <span>{geoError}</span>
        </div>
      )}
    </div>
  );
}
