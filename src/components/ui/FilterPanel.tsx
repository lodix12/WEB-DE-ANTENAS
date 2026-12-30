import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  CalendarDays,
  CalendarRange,
  ChevronDown,
  Crosshair,
  LocateFixed,
  MapPin,
  RadioTower,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import {
  bandCodeToDomId,
  computeMapFilterFacetCounts,
  findAntennasByCode,
  getAvailableBandsWithVirtualN78,
  getN78PlusAntennaIds,
  normalizeAntennaCodeInput,
  withN78PlusBandOption,
  type AntennaCodeMatch,
  type DerivedAntenasStructures,
  type MapFilterFacetCounts,
} from '../../hooks/useAntenasData';
import { formatUnicoInt } from '../../hooks/useUnico5gData';
import {
  OPERATOR_META,
  OPERATOR_ORDER,
  type AntennaRecord,
  type OperatorKey,
} from '../../types/antena';
import {
  CODE_HIGHLIGHT_DURATION_MS,
  DEFAULT_CARTELES_5G_MODE,
  DEFAULT_MICROS_MODE,
  type Carteles5gMode,
  type HighlightedAntennaTarget,
  type MicrosMode,
} from '../../types/map';
import type { UnicoFase } from '../../types/unico5g';
import { isPermanentHighlightedAntenna } from '../../utils/codeHighlight';
import { parseCoordinateInput } from '../../utils/export';
import {
  formatIsoDateToDmy,
  type NovedadesDateRange,
} from '../../utils/novedadesMapFilter';
import {
  formatDeclarationYearRangeLabel,
  type DeclarationYearRange,
} from '../../utils/yearMapFilter';
import { NovedadesDateRangePopover } from './NovedadesDateRangePopover';
import { OperatorLogo } from './OperatorLogo';
import { RegionFilterModal } from './RegionFilterModal';
import { YearRangePopover } from './YearRangePopover';
import { FiberBackhaulIcon, PrtrIcon } from '../map/MapLayerIcons';

const EMPTY_NOVEDADES_DATES: ReadonlySet<string> = new Set<string>();
const EMPTY_DECLARATION_YEARS: ReadonlySet<number> = new Set<number>();
const EMPTY_PROVINCES: ReadonlyArray<{ provincia: string; count: number }> = [];
const EMPTY_COMUNIDADES: ReadonlyArray<{ comunidad: string; count: number }> =
  [];

const EU_FLAG_STARS_PATH =
  'M12.00,1.65L12.26,2.44L13.09,2.44L12.43,2.94L12.68,3.73L12.00,3.25L11.32,3.73L11.57,2.94L10.91,2.44L11.74,2.44Z ' +
  'M14.60,2.35L14.86,3.13L15.69,3.14L15.03,3.64L15.28,4.43L14.60,3.95L13.92,4.43L14.17,3.64L13.51,3.14L14.34,3.13Z ' +
  'M16.50,4.25L16.77,5.04L17.60,5.04L16.93,5.54L17.18,6.33L16.50,5.85L15.83,6.33L16.08,5.54L15.41,5.04L16.24,5.04Z ' +
  'M17.20,6.85L17.46,7.64L18.29,7.64L17.63,8.14L17.88,8.93L17.20,8.45L16.52,8.93L16.77,8.14L16.11,7.64L16.94,7.64Z ' +
  'M16.50,9.45L16.77,10.24L17.60,10.24L16.93,10.74L17.18,11.53L16.50,11.05L15.83,11.53L16.08,10.74L15.41,10.24L16.24,10.24Z ' +
  'M14.60,11.35L14.86,12.14L15.69,12.15L15.03,12.64L15.28,13.43L14.60,12.95L13.92,13.43L14.17,12.64L13.51,12.15L14.34,12.14Z ' +
  'M12.00,12.05L12.26,12.84L13.09,12.84L12.43,13.34L12.68,14.13L12.00,13.65L11.32,14.13L11.57,13.34L10.91,12.84L11.74,12.84Z ' +
  'M9.40,11.35L9.66,12.14L10.49,12.15L9.83,12.64L10.08,13.43L9.40,12.95L8.72,13.43L8.97,12.64L8.31,12.15L9.14,12.14Z ' +
  'M7.50,9.45L7.76,10.24L8.59,10.24L7.92,10.74L8.17,11.53L7.50,11.05L6.82,11.53L7.07,10.74L6.40,10.24L7.23,10.24Z ' +
  'M6.80,6.85L7.06,7.64L7.89,7.64L7.23,8.14L7.48,8.93L6.80,8.45L6.12,8.93L6.37,8.14L5.71,7.64L6.54,7.64Z ' +
  'M7.50,4.25L7.76,5.04L8.59,5.04L7.92,5.54L8.17,6.33L7.50,5.85L6.82,6.33L7.07,5.54L6.40,5.04L7.23,5.04Z ' +
  'M9.40,2.35L9.66,3.13L10.49,3.14L9.83,3.64L10.08,4.43L9.40,3.95L8.72,4.43L8.97,3.64L8.31,3.14L9.14,3.13Z';

const SEARCH_DEBOUNCE_MS = 175;
const CODE_SEARCH_DEBOUNCE_MS = 120;

export interface FilterPanelProps {
  derived: DerivedAntenasStructures | null;
  filteredAntenas: AntennaRecord[];
  facetCounts?: MapFilterFacetCounts;
  cemeteryMode?: boolean;
  cemeteryStatus?: 'idle' | 'loading' | 'ready' | 'error';
  collapsed: boolean;
  mobileOpen: boolean;
  isMobileView?: boolean;
  onCollapseDesktop: () => void;
  onCloseMobile: () => void;

  searchQuery: string;
  onSearchChange: (q: string) => void;
  selectedComunidad?: string;
  onComunidadChange?: (ccaa: string) => void;
  selectedProvince?: string;
  onProvinceChange?: (prov: string) => void;
  selectedComunidades?: string[];
  selectedProvinces?: string[];
  onToggleComunidad?: (ccaa: string) => void;
  onToggleProvince?: (prov: string) => void;
  onClearComunidades?: () => void;
  onClearProvinces?: () => void;
  regionModalOpen?: boolean;
  onRegionModalOpenChange?: (open: boolean) => void;
  selectedBands: string[];
  onToggleBand: (band: string) => void;
  onClearBands: () => void;
  exclusiveBands: boolean;
  onExclusiveBandsChange: (exclusive: boolean) => void;
  matchAllBands?: boolean;
  onMatchAllBandsChange?: (matchAll: boolean) => void;
  excludeBands?: boolean;
  onExcludeBandsChange?: (exclude: boolean) => void;
  onlyNovedades?: boolean;
  onOnlyNovedadesChange?: (only: boolean) => void;
  novedadesDateRange?: NovedadesDateRange | null;
  novedadesOnlyNewAntennas?: boolean;
  onApplyNovedadesDateRange?: (
    range: NovedadesDateRange | null,
    onlyNewAntennas?: boolean,
  ) => void;
  novedadesCalendarOpen?: boolean;
  onNovedadesCalendarOpenChange?: (open: boolean) => void;
  availableNovedadesDates?: ReadonlySet<string>;
  novedadesStatus?: 'idle' | 'ready' | 'loading' | 'error';
  novedadesMatchedIds?: ReadonlySet<string> | null;
  novedadBandMaskById?: ReadonlyMap<string, number> | null;
  declarationYearRange?: DeclarationYearRange | null;
  yearOnlyNewAntennas?: boolean;
  yearShowAllAntennas?: boolean;
  onApplyDeclarationYearRange?: (
    range: DeclarationYearRange | null,
    onlyNewAntennas?: boolean,
    showAllAntennas?: boolean,
  ) => void;
  yearPopoverOpen?: boolean;
  onYearPopoverOpenChange?: (open: boolean) => void;
  availableDeclarationYears?: ReadonlySet<number>;
  yearMatchedIds?: ReadonlySet<string> | null;
  yearBandMaskById?: ReadonlyMap<string, number> | null;
  carteles5gMode?: Carteles5gMode;
  microsMode?: MicrosMode;
  onlyUnicoDeclared?: boolean;
  onOnlyUnicoDeclaredChange?: (only: boolean) => void;
  unicoDeclaredCount?: number;
  unicoStatus?: 'idle' | 'ready' | 'loading' | 'error';
  highlightUnicoDeclared?: boolean;
  activeUnicoFases?: readonly UnicoFase[];
  unicoDeclaredIds?: ReadonlySet<string> | ReadonlyMap<string, unknown> | null;
  onlyRedesMuyRuralesDeclared?: boolean;
  onOnlyRedesMuyRuralesDeclaredChange?: (only: boolean) => void;
  rmrDeclaredCount?: number;
  rmrStatus?: 'idle' | 'ready' | 'loading' | 'error';
  highlightRmrDeclared?: boolean;
  redesMuyRuralesDeclaredIds?:
    | ReadonlySet<string>
    | ReadonlyMap<string, unknown>
    | null;
  onlyUnicoBackhaulDeclared?: boolean;
  onOnlyUnicoBackhaulDeclaredChange?: (only: boolean) => void;
  backhaulDeclaredCount?: number;
  backhaulStatus?: 'idle' | 'ready' | 'loading' | 'error';
  highlightUnicoBackhaul?: boolean;
  backhaulDeclaredIds?:
    | ReadonlySet<string>
    | ReadonlyMap<string, unknown>
    | null;
  activeOperators: OperatorKey[];
  onToggleOperator: (op: OperatorKey) => void;
  onSelectAllOperators: () => void;
  onClearAllOperators: () => void;
  hasActiveFilters: boolean;
  onResetFilters: () => void;

  onFlyTo: (lat: number, lon: number, zoom?: number) => void;
  onLocateAntennaByCode?: (antenna: AntennaRecord, matchedCode: string) => void;
  highlightedAntenna?: HighlightedAntennaTarget | null;
  onClearHighlightedAntenna?: () => void;
}

export function FilterPanel({
  derived,
  filteredAntenas,
  facetCounts,
  cemeteryMode = false,
  cemeteryStatus = 'idle',
  collapsed,
  mobileOpen,
  isMobileView,
  onCollapseDesktop,
  onCloseMobile,
  searchQuery,
  onSearchChange,
  selectedComunidad = '',
  onComunidadChange,
  selectedProvince = '',
  onProvinceChange,
  selectedComunidades,
  selectedProvinces,
  onToggleComunidad,
  onToggleProvince,
  onClearComunidades,
  onClearProvinces,
  regionModalOpen,
  onRegionModalOpenChange,
  selectedBands,
  onToggleBand,
  exclusiveBands,
  onExclusiveBandsChange,
  matchAllBands = false,
  onMatchAllBandsChange,
  excludeBands = false,
  onExcludeBandsChange,
  onlyNovedades = false,
  onOnlyNovedadesChange,
  novedadesDateRange = null,
  novedadesOnlyNewAntennas = false,
  onApplyNovedadesDateRange,
  novedadesCalendarOpen,
  onNovedadesCalendarOpenChange,
  availableNovedadesDates = EMPTY_NOVEDADES_DATES,
  novedadesStatus = 'idle',
  novedadesMatchedIds,
  novedadBandMaskById,
  declarationYearRange = null,
  yearOnlyNewAntennas = false,
  yearShowAllAntennas = false,
  onApplyDeclarationYearRange,
  yearPopoverOpen,
  onYearPopoverOpenChange,
  availableDeclarationYears = EMPTY_DECLARATION_YEARS,
  yearMatchedIds,
  yearBandMaskById,
  carteles5gMode = DEFAULT_CARTELES_5G_MODE,
  microsMode = DEFAULT_MICROS_MODE,
  onlyUnicoDeclared = false,
  onOnlyUnicoDeclaredChange,
  unicoDeclaredCount = 0,
  unicoStatus = 'ready',
  activeUnicoFases,
  unicoDeclaredIds,
  onlyRedesMuyRuralesDeclared = false,
  onOnlyRedesMuyRuralesDeclaredChange,
  rmrDeclaredCount = 0,
  rmrStatus = 'ready',
  redesMuyRuralesDeclaredIds,
  onlyUnicoBackhaulDeclared = false,
  onOnlyUnicoBackhaulDeclaredChange,
  backhaulDeclaredCount = 0,
  backhaulStatus = 'ready',
  backhaulDeclaredIds,
  activeOperators,
  onToggleOperator,
  onSelectAllOperators,
  onClearAllOperators,
  hasActiveFilters,
  onResetFilters,
  onFlyTo,
  onLocateAntennaByCode,
  highlightedAntenna = null,
  onClearHighlightedAntenna,
}: FilterPanelProps) {
  const [localSearchInput, setLocalSearchInput] = useState(searchQuery);
  const lastEmittedSearchRef = useRef(searchQuery);
  const onSearchChangeRef = useRef(onSearchChange);
  const searchDebounceTimerRef = useRef<number | null>(null);

  const [codeQuery, setCodeQuery] = useState('');
  const [debouncedCodeQuery, setDebouncedCodeQuery] = useState('');
  const codeDebounceTimerRef = useRef<number | null>(null);
  const [codeDropdownOpen, setCodeDropdownOpen] = useState(false);
  const [activeCodeMatchIdx, setActiveCodeMatchIdx] = useState(0);
  const [notFoundCode, setNotFoundCode] = useState<string | null>(null);
  const [highlightRemainingSec, setHighlightRemainingSec] = useState<
    number | null
  >(null);
  const codeSearchSectionRef = useRef<HTMLDivElement | null>(null);
  const [internalCalendarOpen, setInternalCalendarOpen] = useState(false);
  const [internalYearPopoverOpen, setInternalYearPopoverOpen] = useState(false);
  const [internalRegionModalOpen, setInternalRegionModalOpen] = useState(false);
  const novedadesCardRef = useRef<HTMLDivElement | null>(null);
  const novedadesCalendarBtnRef = useRef<HTMLButtonElement | null>(null);
  const yearCardBtnRef = useRef<HTMLButtonElement | null>(null);

  const isNovedadesCalendarOpen =
    novedadesCalendarOpen !== undefined
      ? novedadesCalendarOpen
      : internalCalendarOpen;
  const setNovedadesCalendarOpen = (nextOpen: boolean) => {
    if (onNovedadesCalendarOpenChange) {
      onNovedadesCalendarOpenChange(nextOpen);
    } else {
      setInternalCalendarOpen(nextOpen);
    }
  };

  const isYearPopoverOpen =
    yearPopoverOpen !== undefined ? yearPopoverOpen : internalYearPopoverOpen;
  const setYearPopoverOpen = (nextOpen: boolean) => {
    if (onYearPopoverOpenChange) {
      onYearPopoverOpenChange(nextOpen);
    } else {
      setInternalYearPopoverOpen(nextOpen);
    }
  };

  const isRegionModalOpen =
    regionModalOpen !== undefined ? regionModalOpen : internalRegionModalOpen;
  const setRegionModalOpen = (nextOpen: boolean) => {
    if (onRegionModalOpenChange) {
      onRegionModalOpenChange(nextOpen);
    } else {
      setInternalRegionModalOpen(nextOpen);
    }
  };
  const hasCustomNovedadesRange = novedadesDateRange !== null;
  const hasCustomNovedadesIndicator =
    hasCustomNovedadesRange || novedadesOnlyNewAntennas;
  const hasActiveYearRange = declarationYearRange !== null;

  useEffect(() => {
    onSearchChangeRef.current = onSearchChange;
  }, [onSearchChange]);

  useEffect(() => {
    if (searchQuery === lastEmittedSearchRef.current) {
      return;
    }
    if (searchDebounceTimerRef.current !== null) {
      window.clearTimeout(searchDebounceTimerRef.current);
      searchDebounceTimerRef.current = null;
    }
    lastEmittedSearchRef.current = searchQuery;
    setLocalSearchInput(searchQuery);
  }, [searchQuery]);

  useEffect(() => {
    return () => {
      if (searchDebounceTimerRef.current !== null) {
        window.clearTimeout(searchDebounceTimerRef.current);
        searchDebounceTimerRef.current = null;
      }
      if (codeDebounceTimerRef.current !== null) {
        window.clearTimeout(codeDebounceTimerRef.current);
        codeDebounceTimerRef.current = null;
      }
    };
  }, []);

  const parsedCoords = useMemo(
    () => parseCoordinateInput(localSearchInput),
    [localSearchInput],
  );

  const normalizedCodeQuery = useMemo(
    () => normalizeAntennaCodeInput(codeQuery),
    [codeQuery],
  );

  const normalizedDebouncedCodeQuery = useMemo(
    () => normalizeAntennaCodeInput(debouncedCodeQuery),
    [debouncedCodeQuery],
  );

  const isCodeSearchPending = codeQuery !== debouncedCodeQuery;
  const hasCodeQuery = normalizedCodeQuery.length > 0;

  const preferredVisibleIds = useMemo<ReadonlySet<string> | undefined>(() => {
    if (!derived || !hasCodeQuery) {
      return undefined;
    }
    if (filteredAntenas.length >= derived.dataset.antenas.length) {
      return undefined;
    }
    const ids = new Set<string>();
    for (let i = 0; i < filteredAntenas.length; i++) {
      ids.add(filteredAntenas[i].id);
    }
    return ids;
  }, [derived, hasCodeQuery, filteredAntenas]);

  const codeMatches = useMemo(
    () =>
      findAntennasByCode(derived, debouncedCodeQuery, {
        limit: 6,
        preferredIds: preferredVisibleIds,
      }),
    [derived, debouncedCodeQuery, preferredVisibleIds],
  );

  const safeActiveCodeIdx =
    codeMatches.length > 0
      ? Math.min(activeCodeMatchIdx, codeMatches.length - 1)
      : 0;
  const activeCodeMatch = codeMatches[safeActiveCodeIdx];
  const showCodeResults =
    codeDropdownOpen &&
    normalizedCodeQuery.length > 0 &&
    codeMatches.length > 0;
  const showNotFoundNotice =
    !showCodeResults &&
    (notFoundCode !== null ||
      (codeDropdownOpen &&
        derived !== null &&
        !isCodeSearchPending &&
        normalizedDebouncedCodeQuery.length >= 3 &&
        codeMatches.length === 0));
  const notFoundDisplayCode =
    notFoundCode ?? (normalizedCodeQuery || codeQuery.trim());

  useEffect(() => {
    if (!codeDropdownOpen) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (
        codeSearchSectionRef.current &&
        event.target instanceof Node &&
        !codeSearchSectionRef.current.contains(event.target)
      ) {
        setCodeDropdownOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [codeDropdownOpen]);

  const isPermanentHighlight =
    isPermanentHighlightedAntenna(highlightedAntenna);

  useEffect(() => {
    if (
      !highlightedAntenna ||
      isPermanentHighlight ||
      highlightedAntenna.expiresAt === null
    ) {
      return;
    }
    const expiresAt = highlightedAntenna.expiresAt;
    const updateRemaining = () => {
      const remainingMs = expiresAt - Date.now();
      setHighlightRemainingSec(
        remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0,
      );
    };
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 250);
    return () => {
      window.clearInterval(timer);
    };
  }, [highlightedAntenna, isPermanentHighlight]);

  const displayedRemainingSec =
    highlightedAntenna &&
    !isPermanentHighlight &&
    highlightedAntenna.expiresAt !== null
      ? highlightRemainingSec !== null &&
        highlightRemainingSec > 0 &&
        highlightRemainingSec <= Math.ceil(CODE_HIGHLIGHT_DURATION_MS / 1000)
        ? highlightRemainingSec
        : Math.max(
            1,
            Math.ceil(
              Math.max(
                0,
                highlightedAntenna.expiresAt - highlightedAntenna.startedAt,
              ) / 1000,
            ),
          )
      : 0;

  function cancelSearchDebounce() {
    if (searchDebounceTimerRef.current !== null) {
      window.clearTimeout(searchDebounceTimerRef.current);
      searchDebounceTimerRef.current = null;
    }
  }

  function cancelCodeDebounce() {
    if (codeDebounceTimerRef.current !== null) {
      window.clearTimeout(codeDebounceTimerRef.current);
      codeDebounceTimerRef.current = null;
    }
  }

  function handleClearGeneralSearch() {
    cancelSearchDebounce();
    setLocalSearchInput('');
    lastEmittedSearchRef.current = '';
    onSearchChange('');
  }

  function locateCodeMatch(match: AntennaCodeMatch) {
    cancelCodeDebounce();
    setCodeQuery(match.matchedCode);
    setDebouncedCodeQuery(match.matchedCode);
    setCodeDropdownOpen(false);
    setNotFoundCode(null);
    setActiveCodeMatchIdx(0);
    if (onLocateAntennaByCode) {
      onLocateAntennaByCode(match.antenna, match.matchedCode);
    } else {
      onFlyTo(match.antenna.lat, match.antenna.lon, 16);
    }
    onCloseMobile();
  }

  function handleSubmitCodeSearch() {
    const trimmed = codeQuery.trim();
    if (!trimmed) {
      return;
    }
    let effectiveMatches = codeMatches;
    let effectiveIdx = safeActiveCodeIdx;
    if (codeQuery !== debouncedCodeQuery) {
      cancelCodeDebounce();
      setDebouncedCodeQuery(codeQuery);
      effectiveMatches = findAntennasByCode(derived, codeQuery, {
        limit: 6,
        preferredIds: preferredVisibleIds,
      });
      effectiveIdx = 0;
    }
    if (effectiveMatches.length > 0) {
      locateCodeMatch(effectiveMatches[effectiveIdx] ?? effectiveMatches[0]);
      return;
    }
    setCodeDropdownOpen(false);
    setNotFoundCode(normalizedCodeQuery || trimmed);
  }

  function handleClearCodeSearch() {
    cancelCodeDebounce();
    setCodeQuery('');
    setDebouncedCodeQuery('');
    setCodeDropdownOpen(false);
    setNotFoundCode(null);
    setActiveCodeMatchIdx(0);
  }

  function handleCodeInputKeyDown(
    event: ReactKeyboardEvent<HTMLInputElement>,
  ) {
    if (event.key === 'ArrowDown') {
      if (codeMatches.length > 0) {
        event.preventDefault();
        setCodeDropdownOpen(true);
        setActiveCodeMatchIdx((prev) =>
          codeDropdownOpen ? (prev + 1) % codeMatches.length : 0,
        );
      }
      return;
    }
    if (event.key === 'ArrowUp') {
      if (codeMatches.length > 0) {
        event.preventDefault();
        setCodeDropdownOpen(true);
        setActiveCodeMatchIdx((prev) =>
          codeDropdownOpen
            ? (prev - 1 + codeMatches.length) % codeMatches.length
            : codeMatches.length - 1,
        );
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      handleSubmitCodeSearch();
      return;
    }
    if (event.key === 'Escape' && codeDropdownOpen) {
      event.preventDefault();
      event.stopPropagation();
      setCodeDropdownOpen(false);
    }
  }

  const effectiveSelectedComunidades = useMemo<string[]>(() => {
    if (selectedComunidades !== undefined) {
      return selectedComunidades;
    }
    return selectedComunidad ? [selectedComunidad] : [];
  }, [selectedComunidades, selectedComunidad]);

  const effectiveSelectedProvinces = useMemo<string[]>(() => {
    if (selectedProvinces !== undefined) {
      return selectedProvinces;
    }
    return selectedProvince ? [selectedProvince] : [];
  }, [selectedProvinces, selectedProvince]);

  const fallbackFacetCounts = useMemo(
    () =>
      facetCounts
        ? null
        : computeMapFilterFacetCounts({
            derived,
            searchQuery,
            selectedComunidad,
            selectedProvince,
            selectedComunidades: effectiveSelectedComunidades,
            selectedProvinces: effectiveSelectedProvinces,
            activeOperators,
            selectedBands,
            exclusiveBands,
            matchAllBands,
            excludeBands,
            onlyNovedades: cemeteryMode ? false : onlyNovedades,
            novedadesMatchedIds: cemeteryMode
              ? undefined
              : novedadesMatchedIds,
            novedadBandMaskById: cemeteryMode
              ? undefined
              : novedadBandMaskById,
            yearMatchedIds: cemeteryMode ? undefined : yearMatchedIds,
            yearBandMaskById: cemeteryMode ? undefined : yearBandMaskById,
            carteles5gMode: cemeteryMode
              ? DEFAULT_CARTELES_5G_MODE
              : carteles5gMode,
            microsMode: cemeteryMode ? DEFAULT_MICROS_MODE : microsMode,
            onlyUnicoDeclared: cemeteryMode ? false : onlyUnicoDeclared,
            unicoDeclaredIds: cemeteryMode ? undefined : unicoDeclaredIds,
            onlyRedesMuyRuralesDeclared: cemeteryMode
              ? false
              : onlyRedesMuyRuralesDeclared,
            redesMuyRuralesDeclaredIds: cemeteryMode
              ? undefined
              : redesMuyRuralesDeclaredIds,
            onlyUnicoBackhaulDeclared: cemeteryMode
              ? false
              : onlyUnicoBackhaulDeclared,
            backhaulDeclaredIds: cemeteryMode ? undefined : backhaulDeclaredIds,
          }),
    [
      facetCounts,
      derived,
      searchQuery,
      selectedComunidad,
      selectedProvince,
      effectiveSelectedComunidades,
      effectiveSelectedProvinces,
      activeOperators,
      selectedBands,
      exclusiveBands,
      matchAllBands,
      excludeBands,
      onlyNovedades,
      novedadesMatchedIds,
      novedadBandMaskById,
      yearMatchedIds,
      yearBandMaskById,
      carteles5gMode,
      microsMode,
      onlyUnicoDeclared,
      unicoDeclaredIds,
      onlyRedesMuyRuralesDeclared,
      redesMuyRuralesDeclaredIds,
      onlyUnicoBackhaulDeclared,
      backhaulDeclaredIds,
      cemeteryMode,
    ],
  );
  const resolvedFacetCounts = facetCounts ?? fallbackFacetCounts;
  // Píldora virtual "N78+" (Movistar con N78 y DIGI en emplazamiento compartido < 18 m) justo después de "N78"
  const displayedBands = useMemo(
    () =>
      withN78PlusBandOption(
        resolvedFacetCounts
          ? resolvedFacetCounts.availableBands
          : getAvailableBandsWithVirtualN78(derived),
        resolvedFacetCounts?.n78PlusCount ??
          getN78PlusAntennaIds(derived).size,
      ),
    [resolvedFacetCounts, derived],
  );
  const allOperatorsActive =
    activeOperators.length === OPERATOR_ORDER.length &&
    OPERATOR_ORDER.every((key) => activeOperators.includes(key));

  const totalStations = derived?.dataset.total ?? 0;
  const visibleCount = filteredAntenas.length;
  const isLoaded = Boolean(derived);
  const isSubset = isLoaded && totalStations > 0 && visibleCount < totalStations;
  const isEmptyResult = isLoaded && totalStations > 0 && visibleCount === 0;
  const isFilteredHighlight =
    !isEmptyResult &&
    (isSubset || (hasActiveFilters && isLoaded && totalStations > 0));

  const visibleFormatted = visibleCount.toLocaleString('es-ES');
  const totalFormatted = totalStations.toLocaleString('es-ES');
  const unitLabel = cemeteryMode
    ? visibleCount === 1
      ? 'antena eliminada'
      : 'antenas eliminadas'
    : visibleCount === 1
      ? 'antena'
      : 'antenas';

  let shareLabel = '—';
  let meterWidthPercent = 0;
  if (isLoaded && totalStations > 0) {
    if (visibleCount <= 0) {
      shareLabel = '0%';
      meterWidthPercent = 0;
    } else if (visibleCount >= totalStations) {
      shareLabel = '100%';
      meterWidthPercent = 100;
    } else {
      const pct = (visibleCount / totalStations) * 100;
      meterWidthPercent = Math.max(2, Math.min(100, pct));
      if (pct < 0.1) {
        shareLabel = '< 0,1%';
      } else if (pct >= 99.95) {
        shareLabel = '> 99,9%';
      } else if (pct < 10) {
        shareLabel = `${pct.toLocaleString('es-ES', {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        })}%`;
      } else {
        shareLabel = `${pct.toLocaleString('es-ES', {
          minimumFractionDigits: 0,
          maximumFractionDigits: 1,
        })}%`;
      }
    }
  }

  function handleClosePanel() {
    setNovedadesCalendarOpen(false);
    setYearPopoverOpen(false);
    setRegionModalOpen(false);
    const effectiveMobile =
      isMobileView ??
      (typeof window !== 'undefined' &&
        Boolean(window.matchMedia?.('(max-width: 860px)').matches));
    if (effectiveMobile) {
      onCloseMobile();
    } else {
      onCollapseDesktop();
      onCloseMobile();
    }
  }

  function handleResetAll() {
    cancelSearchDebounce();
    setLocalSearchInput('');
    lastEmittedSearchRef.current = '';
    handleClearCodeSearch();
    setNovedadesCalendarOpen(false);
    setYearPopoverOpen(false);
    setRegionModalOpen(false);
    onClearHighlightedAntenna?.();
    onResetFilters();
  }

  function handleToggleProvince(prov: string) {
    if (onToggleProvince) {
      onToggleProvince(prov);
      return;
    }
    if (onProvinceChange) {
      onProvinceChange(selectedProvince === prov ? '' : prov);
    }
  }

  function handleToggleComunidad(ccaa: string) {
    if (onToggleComunidad) {
      onToggleComunidad(ccaa);
      return;
    }
    if (onComunidadChange) {
      onComunidadChange(selectedComunidad === ccaa ? '' : ccaa);
    }
  }

  function handleClearProvinces() {
    if (onClearProvinces) {
      onClearProvinces();
      return;
    }
    onProvinceChange?.('');
  }

  function handleClearComunidades() {
    if (onClearComunidades) {
      onClearComunidades();
      return;
    }
    onComunidadChange?.('');
  }

  const selectedProvCount = effectiveSelectedProvinces.length;
  const selectedCcaaCount = effectiveSelectedComunidades.length;
  const totalSelectedRegions = selectedProvCount + selectedCcaaCount;
  const hasRegionSelection = totalSelectedRegions > 0;

  let regionTriggerLabel = 'Todas';
  if (selectedProvCount === 1 && selectedCcaaCount === 0) {
    regionTriggerLabel = effectiveSelectedProvinces[0];
  } else if (selectedCcaaCount === 1 && selectedProvCount === 0) {
    regionTriggerLabel = effectiveSelectedComunidades[0];
  } else if (selectedProvCount > 1 && selectedCcaaCount === 0) {
    regionTriggerLabel = `${selectedProvCount} provincias`;
  } else if (selectedCcaaCount > 1 && selectedProvCount === 0) {
    regionTriggerLabel = `${selectedCcaaCount} comunidades`;
  } else if (totalSelectedRegions > 0) {
    regionTriggerLabel = `${totalSelectedRegions} regiones`;
  }

  const regionTriggerTitle = hasRegionSelection
    ? `Región seleccionada: ${[
        ...effectiveSelectedComunidades,
        ...effectiveSelectedProvinces,
      ].join(', ')}`
    : 'Filtrar por provincia o comunidad autónoma';

  const isUnicoDisabled =
    cemeteryMode || unicoStatus === 'loading' || unicoStatus === 'error';

  const unicoCountDisplay =
    unicoStatus === 'loading'
      ? '…'
      : unicoStatus === 'error'
        ? '—'
        : formatUnicoInt(unicoDeclaredCount);

  const unicoFaseSuffix =
    activeUnicoFases && activeUnicoFases.length === 1
      ? ` (Fase ${activeUnicoFases[0]})`
      : '';

  const unicoFilterTitle = cemeteryMode
    ? 'No aplicable en modo Cementerio'
    : unicoStatus === 'loading'
      ? 'Sincronizando declaraciones UNICO 5G…'
      : unicoStatus === 'error'
        ? 'No se pudo cargar el catálogo UNICO 5G'
        : unicoStatus === 'idle'
          ? `Activar y cargar filtro de antenas declaradas UNICO 5G${unicoFaseSuffix}`
          : onlyUnicoDeclared
            ? `Mostrando solo antenas declaradas UNICO 5G${unicoFaseSuffix} (${formatUnicoInt(unicoDeclaredCount)})`
            : `Filtrar solo antenas declaradas UNICO 5G${unicoFaseSuffix} (${formatUnicoInt(unicoDeclaredCount)} actuales)`;

  const unicoDeclaredControl = onOnlyUnicoDeclaredChange ? (
    <label
      htmlFor="filter-unico-declared-checkbox"
      className={`bands-exclusive-row bands-exclusive-compact unico-filter-row unico-filter-compact${onlyUnicoDeclared ? ' is-active' : ''}${isUnicoDisabled ? ' is-disabled' : ''}`}
      title={unicoFilterTitle}
    >
      <input
        id="filter-unico-declared-checkbox"
        type="checkbox"
        className="bands-exclusive-checkbox unico-filter-checkbox"
        checked={onlyUnicoDeclared}
        disabled={isUnicoDisabled}
        title={cemeteryMode ? 'No aplicable en modo Cementerio' : undefined}
        onChange={(e) => {
          if (!cemeteryMode) {
            onOnlyUnicoDeclaredChange(e.target.checked);
          }
        }}
      />
      <span className="unico-filter-compact-copy">
        <span className="unico-filter-compact-head">
          <svg
            className="unico-filter-eu-flag"
            viewBox="0 0 24 16"
            width="15"
            height="10"
            aria-hidden="true"
          >
            <rect width="24" height="16" rx="2" fill="#003399" />
            <path d={EU_FLAG_STARS_PATH} fill="#FFCC00" />
          </svg>
          <span className="bands-exclusive-title unico-filter-compact-title">
            UNICO 5G
          </span>
          <svg
            className="unico-filter-eu-flag"
            viewBox="0 0 24 16"
            width="15"
            height="10"
            role="img"
            aria-label="Unión Europea"
          >
            <rect width="24" height="16" rx="2" fill="#003399" />
            <path d={EU_FLAG_STARS_PATH} fill="#FFCC00" />
          </svg>
        </span>
        {unicoStatus !== 'idle' && (
          <span className="unico-filter-count-badge">
            {unicoStatus === 'ready' ? (
              <>
                <strong className="unico-filter-count-number mono">
                  {unicoCountDisplay}
                </strong>{' '}
                <span className="unico-filter-count-label">Declarados</span>
              </>
            ) : (
              <strong className="unico-filter-count-number mono">
                {unicoCountDisplay}
              </strong>
            )}
          </span>
        )}
      </span>
    </label>
  ) : null;

  const isRmrDisabled =
    cemeteryMode || rmrStatus === 'loading' || rmrStatus === 'error';

  const rmrCountDisplay =
    rmrStatus === 'loading'
      ? '…'
      : rmrStatus === 'error'
        ? '—'
        : formatUnicoInt(rmrDeclaredCount);

  const rmrFilterTitle = cemeteryMode
    ? 'No aplicable en modo Cementerio'
    : rmrStatus === 'loading'
      ? 'Sincronizando declaraciones 5G Redes Muy Rurales…'
      : rmrStatus === 'error'
        ? 'No se pudo cargar el catálogo 5G Redes Muy Rurales'
        : rmrStatus === 'idle'
          ? 'Activar y cargar filtro de antenas declaradas 5G Redes Muy Rurales'
          : onlyRedesMuyRuralesDeclared
            ? `Mostrando solo antenas declaradas 5G Redes Muy Rurales (${formatUnicoInt(rmrDeclaredCount)})`
            : `Filtrar solo antenas declaradas 5G Redes Muy Rurales (${formatUnicoInt(rmrDeclaredCount)} actuales)`;

  const rmrDeclaredControl = onOnlyRedesMuyRuralesDeclaredChange ? (
    <label
      htmlFor="filter-rmr-declared-checkbox"
      className={`bands-exclusive-row bands-exclusive-compact unico-filter-row unico-filter-compact rmr-filter-row${onlyRedesMuyRuralesDeclared ? ' is-active' : ''}${isRmrDisabled ? ' is-disabled' : ''}`}
      title={rmrFilterTitle}
    >
      <input
        id="filter-rmr-declared-checkbox"
        type="checkbox"
        className="bands-exclusive-checkbox unico-filter-checkbox rmr-filter-checkbox"
        checked={onlyRedesMuyRuralesDeclared}
        disabled={isRmrDisabled}
        aria-label={rmrFilterTitle}
        title={cemeteryMode ? 'No aplicable en modo Cementerio' : undefined}
        onChange={(e) => {
          if (!cemeteryMode) {
            onOnlyRedesMuyRuralesDeclaredChange(e.target.checked);
          }
        }}
      />
      <span className="unico-filter-compact-copy rmr-filter-compact-copy">
        <span className="unico-filter-compact-head rmr-filter-compact-head">
          <PrtrIcon className="rmr-filter-prtr-icon" />
          <span className="bands-exclusive-title unico-filter-compact-title rmr-filter-compact-title">
            5G MUY RURAL
          </span>
          <PrtrIcon className="rmr-filter-prtr-icon" />
        </span>
        {rmrStatus !== 'idle' && (
          <span className="unico-filter-count-badge rmr-filter-count-badge">
            {rmrStatus === 'ready' ? (
              <>
                <strong className="unico-filter-count-number rmr-filter-count-number mono">
                  {rmrCountDisplay}
                </strong>{' '}
                <span className="unico-filter-count-label">Declarados</span>
              </>
            ) : (
              <strong className="unico-filter-count-number rmr-filter-count-number mono">
                {rmrCountDisplay}
              </strong>
            )}
          </span>
        )}
      </span>
    </label>
  ) : null;

  const isBackhaulDisabled =
    cemeteryMode || backhaulStatus === 'loading' || backhaulStatus === 'error';

  const backhaulCountDisplay =
    backhaulStatus === 'loading'
      ? '…'
      : backhaulStatus === 'error'
        ? '—'
        : formatUnicoInt(backhaulDeclaredCount);

  const backhaulFilterTitle = cemeteryMode
    ? 'No aplicable en modo Cementerio'
    : backhaulStatus === 'loading'
      ? 'Sincronizando enlaces UNICO Backhaul…'
      : backhaulStatus === 'error'
        ? 'No se pudo cargar el catálogo UNICO Backhaul'
        : backhaulStatus === 'idle'
          ? 'Activar y cargar filtro de antenas enlazadas con UNICO Backhaul'
          : onlyUnicoBackhaulDeclared
            ? `Mostrando solo antenas enlazadas UNICO Backhaul (${formatUnicoInt(backhaulDeclaredCount)})`
            : `Filtrar solo antenas enlazadas UNICO Backhaul (${formatUnicoInt(backhaulDeclaredCount)} actuales)`;

  const backhaulDeclaredControl = onOnlyUnicoBackhaulDeclaredChange ? (
    <label
      htmlFor="filter-backhaul-declared-checkbox"
      className={`bands-exclusive-row bands-exclusive-compact backhaul-filter-row band-action-checkbox is-backhaul-declared${onlyUnicoBackhaulDeclared ? ' is-active' : ''}${isBackhaulDisabled ? ' is-disabled' : ''}`}
      title={backhaulFilterTitle}
    >
      <input
        id="filter-backhaul-declared-checkbox"
        type="checkbox"
        className="bands-exclusive-checkbox backhaul-filter-checkbox"
        checked={onlyUnicoBackhaulDeclared}
        disabled={isBackhaulDisabled}
        aria-label={backhaulFilterTitle}
        title={cemeteryMode ? 'No aplicable en modo Cementerio' : undefined}
        onChange={(e) => {
          if (!cemeteryMode) {
            onOnlyUnicoBackhaulDeclaredChange(e.target.checked);
          }
        }}
      />
      <span className="backhaul-filter-compact-copy">
        <span className="backhaul-filter-compact-head">
          <FiberBackhaulIcon className="backhaul-filter-icon" size={12} />
          <span className="bands-exclusive-title backhaul-filter-compact-title">
            BACKHAUL
          </span>
          <FiberBackhaulIcon className="backhaul-filter-icon" size={12} />
        </span>
        {backhaulStatus !== 'idle' && (
          <span className="backhaul-filter-count-badge">
            {backhaulStatus === 'ready' ? (
              <>
                <strong className="backhaul-filter-count-number mono">
                  {backhaulCountDisplay}
                </strong>{' '}
                <span className="backhaul-filter-count-label">Enlazadas</span>
              </>
            ) : (
              <strong className="backhaul-filter-count-number mono">
                {backhaulCountDisplay}
              </strong>
            )}
          </span>
        )}
      </span>
    </label>
  ) : null;

  const hasResettableState =
    hasActiveFilters ||
    localSearchInput.trim().length > 0 ||
    codeQuery.trim().length > 0 ||
    highlightedAntenna !== null;

  const panelActionButtons = (
    <>
      <button
        type="button"
        id="map-reset-filters-btn"
        className={`filter-reset-btn${hasResettableState ? ' has-active-filters' : ''}`}
        onClick={handleResetAll}
        title="Restablecer todos los filtros"
        aria-label="Restablecer filtros"
      >
        <RotateCcw size={18} strokeWidth={2.2} aria-hidden="true" />
      </button>

      <button
        type="button"
        id="sidebar-collapse-btn"
        className="filter-close-btn"
        onClick={handleClosePanel}
        title="Cerrar filtros"
        aria-label="Cerrar panel de filtros"
      >
        <X size={19} strokeWidth={2.25} aria-hidden="true" />
      </button>
    </>
  );

  const otrosMeta = OPERATOR_META.otros;
  const isOtrosActive = activeOperators.includes('otros');
  const isOtrosSelected = isOtrosActive && !allOperatorsActive;
  const otrosCount = resolvedFacetCounts
    ? (resolvedFacetCounts.operatorCounts.otros ?? 0)
    : (derived?.operatorCounts.otros ?? 0);
  const otrosTitle = allOperatorsActive
    ? `Seleccionar solo ${otrosMeta.shortName}`
    : isOtrosActive
      ? activeOperators.length === 1
        ? 'Mostrar todos los operadores'
        : `Quitar ${otrosMeta.shortName}`
      : `Añadir ${otrosMeta.shortName}`;

  const otrosFilterCard = (
    <button
      type="button"
      id="filter-op-otros"
      className={`bands-exclusive-row bands-exclusive-compact otros-filter-card ${
        isOtrosSelected
          ? 'is-active is-selected'
          : isOtrosActive
            ? 'is-active'
            : 'is-inactive'
      }`}
      onClick={() => onToggleOperator('otros')}
      aria-pressed={isOtrosActive}
      title={otrosTitle}
    >
      <span className="bands-exclusive-title otros-filter-name">OTROS</span>
      <span className="operator-pill-count otros-filter-count mono">
        {otrosCount.toLocaleString('es-ES')}
      </span>
    </button>
  );

  const yearRangeLabel =
    declarationYearRange !== null
      ? formatDeclarationYearRangeLabel(declarationYearRange)
      : '';
  const yearButtonDisplayLabel = yearRangeLabel.replace(/–/g, '-');
  const isSingleYearRange =
    declarationYearRange !== null &&
    declarationYearRange.start === declarationYearRange.end;
  const showYearRangeOnly =
    hasActiveYearRange && declarationYearRange !== null;
  const yearFilterTitle = cemeteryMode
    ? 'No aplicable en modo Cementerio'
    : hasActiveYearRange
      ? yearShowAllAntennas
        ? `Mostrando todas las antenas con resaltado de ${yearRangeLabel}`
        : `Filtrando por año de declaración: ${yearRangeLabel}${yearOnlyNewAntennas ? ' (solo antenas nuevas)' : ''}`
      : 'Filtrar antenas nuevas o con frecuencias declaradas en un rango de años';

  const yearFilterCard = (
    <button
      ref={yearCardBtnRef}
      type="button"
      id="filter-year-btn"
      className={`bands-exclusive-row bands-exclusive-compact year-filter-card${showYearRangeOnly ? ` is-active has-range${isSingleYearRange ? ' is-single-year' : ' is-year-range'}` : ''}${!cemeteryMode && isYearPopoverOpen ? ' is-open' : ''}${cemeteryMode ? ' is-disabled' : ''}`}
      disabled={cemeteryMode}
      aria-haspopup="dialog"
      aria-expanded={!cemeteryMode && isYearPopoverOpen}
      aria-controls="declaration-year-range-popover"
      aria-label={yearFilterTitle}
      onClick={() => {
        if (!cemeteryMode) {
          const nextOpen = !isYearPopoverOpen;
          if (nextOpen) {
            setNovedadesCalendarOpen(false);
          }
          setYearPopoverOpen(nextOpen);
        }
      }}
      title={yearFilterTitle}
    >
      {showYearRangeOnly ? (
        <span className="year-filter-range-badge mono">
          {yearButtonDisplayLabel}
        </span>
      ) : (
        <span className="year-filter-head">
          <CalendarRange
            size={13}
            strokeWidth={2.2}
            className="year-filter-icon"
            aria-hidden="true"
          />
          <span className="bands-exclusive-title year-filter-name">AÑO</span>
        </span>
      )}
    </button>
  );

  const bandModeToggles = (
    <div
      className="band-mode-toggles-group"
      role="group"
      aria-label="Modo de filtrado por bandas"
    >
      <label
        htmlFor="filter-bands-exclusive-checkbox"
        className={`bands-exclusive-row bands-exclusive-compact band-mode-toggle-btn band-mode-toggle-exclusive${exclusiveBands ? ' is-active' : ''}`}
        title={
          excludeBands
            ? 'U · Exclusivamente + Excluir: ocultar solo antenas con exactamente las bandas marcadas (incompatible con Y)'
            : 'U · Exclusivamente: solo antenas con exactamente las bandas marcadas (incompatible con Y)'
        }
      >
        <input
          id="filter-bands-exclusive-checkbox"
          type="checkbox"
          className="bands-exclusive-checkbox band-mode-toggle-checkbox"
          checked={exclusiveBands}
          aria-label={
            excludeBands
              ? 'Exclusivamente (U) con Excluir: ocultar solo antenas con exactamente las bandas marcadas'
              : 'Exclusivamente (U): solo antenas con exactamente las bandas marcadas'
          }
          onChange={(e) => onExclusiveBandsChange(e.target.checked)}
        />
        <span
          className="bands-exclusive-title band-mode-toggle-symbol"
          aria-hidden="true"
        >
          U
        </span>
      </label>

      <label
        htmlFor="filter-bands-exclude-checkbox"
        className={`bands-exclusive-row bands-exclusive-compact bands-exclude-row band-mode-toggle-btn band-mode-toggle-exclude${excludeBands ? ' is-active' : ''}`}
        title={
          exclusiveBands
            ? '∉ · Excluir + Exclusivamente: ocultar solo antenas con exactamente las bandas marcadas'
            : matchAllBands
              ? '∉ · Excluir + Y: ocultar antenas que tengan todas las bandas marcadas'
              : '∉ · Excluir: ocultar antenas que contengan cualquiera de las bandas marcadas'
        }
      >
        <input
          id="filter-bands-exclude-checkbox"
          type="checkbox"
          className="bands-exclusive-checkbox bands-exclude-checkbox band-mode-toggle-checkbox"
          checked={excludeBands}
          aria-label={
            exclusiveBands
              ? 'Excluir (∉) con Exclusivamente: ocultar solo antenas con exactamente las bandas marcadas'
              : matchAllBands
                ? 'Excluir (∉) con Y: ocultar antenas que tengan todas las bandas marcadas'
                : 'Excluir (∉): ocultar antenas que contengan cualquiera de las bandas marcadas'
          }
          onChange={(e) => onExcludeBandsChange?.(e.target.checked)}
        />
        <span
          className="bands-exclusive-title band-mode-toggle-symbol band-mode-toggle-symbol-exclude"
          aria-hidden="true"
        >
          {'\u2209'}
        </span>
      </label>

      <label
        htmlFor="filter-bands-match-all-checkbox"
        className={`bands-exclusive-row bands-exclusive-compact bands-match-all-row band-mode-toggle-btn band-mode-toggle-match-all${matchAllBands ? ' is-active' : ''}`}
        title={
          excludeBands
            ? 'Y · Todas + Excluir: ocultar antenas que tengan todas las bandas marcadas (incompatible con U)'
            : 'Y · Todas: solo antenas que tengan todas las bandas marcadas, aunque tengan otras (incompatible con U)'
        }
      >
        <input
          id="filter-bands-match-all-checkbox"
          type="checkbox"
          className="bands-exclusive-checkbox bands-match-all-checkbox band-mode-toggle-checkbox"
          checked={matchAllBands}
          aria-label={
            excludeBands
              ? 'Y (todas) con Excluir: ocultar antenas que tengan todas las bandas marcadas'
              : 'Y (todas): solo antenas que tengan todas las bandas marcadas, aunque tengan otras'
          }
          onChange={(e) => onMatchAllBandsChange?.(e.target.checked)}
        />
        <span
          className="bands-exclusive-title band-mode-toggle-symbol"
          aria-hidden="true"
        >
          Y
        </span>
      </label>
    </div>
  );

  return (
    <aside
      className={`filter-sidebar ${collapsed ? 'is-collapsed' : ''} ${
        mobileOpen ? 'is-mobile-open' : ''
      }`}
      aria-label="Panel de filtros cartográficos"
    >
      <div className="sidebar-header filter-sidebar-header">
        <div
          id="map-filter-antennas-summary"
          className={`filter-count-showcase${
            isEmptyResult
              ? ' is-empty'
              : isFilteredHighlight
                ? ' is-filtered'
                : ''
          }`}
          role="status"
          aria-live="polite"
          aria-atomic="true"
          aria-busy={cemeteryMode && cemeteryStatus === 'loading' ? true : undefined}
        >
          <div className="filter-count-top">
            <span className="filter-count-prefix">
              <RadioTower
                size={16}
                strokeWidth={2.15}
                className="filter-count-prefix-icon"
                aria-hidden="true"
              />
              <span>Mostrando</span>
            </span>
            <span
              className="filter-count-share mono"
              title={
                cemeteryMode
                  ? isLoaded && totalStations > 0
                    ? `${shareLabel} del cementerio (${totalFormatted} antenas eliminadas)`
                    : 'Cargando cementerio de antenas'
                  : isLoaded && totalStations > 0
                    ? `${shareLabel} del censo total (${totalFormatted} antenas)`
                    : 'Cargando censo de antenas'
              }
            >
              {shareLabel}
            </span>
          </div>

          <div className="filter-count-figure">
            <strong className="filter-count-current mono">
              {visibleFormatted}
            </strong>
            <span className="filter-count-context">
              <span className="filter-count-unit">{unitLabel}</span>{' '}
              <span className="filter-count-of">de</span>{' '}
              <strong className="filter-count-total mono">
                {totalFormatted}
              </strong>
            </span>
          </div>

          <div className="filter-count-meter" aria-hidden="true">
            <div
              className="filter-count-meter-fill"
              style={{ width: `${meterWidthPercent}%` }}
            />
          </div>
        </div>
      </div>

      <div className="sidebar-scroll">
        {/* Búsqueda instantánea + Coordenadas WGS84 + Buscador por código + Comunidad Autónoma y Provincia */}
        <section className="panel-section filter-search-territorial-section">
          <div className="search-filter-group" ref={codeSearchSectionRef}>
            <div className="search-inputs-row">
            <div className="search-input-field">
              <label htmlFor="map-search-input" className="sub-field-label">
                Buscador general
              </label>
              <div className="search-input-wrap">
                <span className="search-input-icon" aria-hidden="true">
                  <Search size={13} />
                </span>
                <input
                  id="map-search-input"
                  type="search"
                  className="search-input search-input-compact"
                  value={localSearchInput}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setLocalSearchInput(nextVal);
                    cancelSearchDebounce();
                    searchDebounceTimerRef.current = window.setTimeout(() => {
                      searchDebounceTimerRef.current = null;
                      lastEmittedSearchRef.current = nextVal;
                      onSearchChangeRef.current(nextVal);
                    }, SEARCH_DEBOUNCE_MS);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const immediateCoords =
                        parsedCoords ?? parseCoordinateInput(localSearchInput);
                      if (immediateCoords) {
                        e.preventDefault();
                        onFlyTo(immediateCoords.lat, immediateCoords.lon, 15);
                        onCloseMobile();
                      } else if (searchDebounceTimerRef.current !== null) {
                        cancelSearchDebounce();
                        lastEmittedSearchRef.current = localSearchInput;
                        onSearchChange(localSearchInput);
                      }
                    }
                  }}
                  placeholder="Municipio, calle…"
                  title="Filtrar por municipio, calle, banda o saltar a coordenadas WGS84"
                  autoComplete="off"
                />
                {localSearchInput && (
                  <button
                    type="button"
                    className="search-clear-btn"
                    onClick={handleClearGeneralSearch}
                    aria-label="Limpiar búsqueda"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>

            <div className="search-input-field">
              <label
                htmlFor="map-code-search-input"
                className="sub-field-label"
              >
                Código antena
              </label>
              <div className="search-input-wrap search-code-input-wrap">
                <span
                  className="search-input-icon search-code-icon"
                  aria-hidden="true"
                >
                  <Crosshair size={13} />
                </span>
                <input
                  id="map-code-search-input"
                  type="text"
                  inputMode="search"
                  enterKeyHint="search"
                  className={`search-input search-input-compact search-code-input mono${
                    codeQuery ? ' has-value' : ''
                  }`}
                  value={codeQuery}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setCodeQuery(nextVal);
                    setNotFoundCode(null);
                    setActiveCodeMatchIdx(0);
                    setCodeDropdownOpen(nextVal.trim().length > 0);
                    cancelCodeDebounce();
                    if (nextVal.trim().length === 0) {
                      setDebouncedCodeQuery('');
                    } else {
                      codeDebounceTimerRef.current = window.setTimeout(() => {
                        codeDebounceTimerRef.current = null;
                        setDebouncedCodeQuery(nextVal);
                      }, CODE_SEARCH_DEBOUNCE_MS);
                    }
                  }}
                  onFocus={() => {
                    if (codeQuery.trim().length > 0) {
                      setCodeDropdownOpen(true);
                    }
                  }}
                  onKeyDown={handleCodeInputKeyDown}
                  placeholder="Ej. 3600449"
                  title="Ir a una antena por su código sin ocultar las demás (resaltado 10 s)"
                  autoComplete="off"
                  spellCheck={false}
                  role="combobox"
                  aria-label="Buscar antena por código"
                  aria-autocomplete="list"
                  aria-controls="map-code-search-results"
                  aria-expanded={showCodeResults}
                  aria-activedescendant={
                    showCodeResults && activeCodeMatch
                      ? `map-code-result-${safeActiveCodeIdx}`
                      : undefined
                  }
                />
                {codeQuery && (
                  <button
                    type="button"
                    id="map-code-search-clear-btn"
                    className="search-clear-btn search-code-clear-btn"
                    onClick={handleClearCodeSearch}
                    aria-label="Limpiar código de antena"
                    title="Limpiar código"
                  >
                    <X size={18} strokeWidth={2.75} aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  id="map-code-search-submit-btn"
                  className={`search-code-go-btn${codeQuery.trim() ? ' is-ready' : ''}`}
                  onClick={handleSubmitCodeSearch}
                  disabled={!codeQuery.trim()}
                  aria-label="Localizar antena por código en el mapa"
                  title="Ir a la antena y resaltarla 10 s (Enter)"
                >
                  <LocateFixed size={13} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {showCodeResults && (
            <div
              id="map-code-search-results"
              className="code-search-results"
              role="listbox"
              aria-label="Coincidencias por código de antena"
            >
              {codeMatches.map((match, idx) => {
                const opMeta =
                  OPERATOR_META[match.antenna.op] ?? OPERATOR_META.otros;
                const isSelected = idx === safeActiveCodeIdx;
                const locationText = [match.antenna.mun, match.antenna.prov]
                  .filter(Boolean)
                  .join(', ');
                return (
                  <button
                    key={`${match.antenna.id}-${match.matchedCode}`}
                    id={`map-code-result-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`code-search-result-item${isSelected ? ' is-active' : ''}`}
                    onMouseEnter={() => setActiveCodeMatchIdx(idx)}
                    onClick={() => locateCodeMatch(match)}
                  >
                    <span
                      className="operator-dot"
                      style={{ backgroundColor: opMeta.color }}
                      aria-hidden="true"
                    />
                    <span className="code-search-result-body">
                      <span className="code-search-result-top">
                        <strong className="code-search-result-code mono">
                          #{match.matchedCode}
                        </strong>
                        {match.isMergedCode && (
                          <span className="code-search-result-tag">
                            → #{match.antenna.gid}
                          </span>
                        )}
                        {match.matchType === 'exact' && (
                          <span className="code-search-result-tag is-exact">
                            Exacto
                          </span>
                        )}
                      </span>
                      <span className="code-search-result-meta">
                        {opMeta.shortName}
                        {locationText ? ` · ${locationText}` : ''}
                      </span>
                    </span>
                    <LocateFixed
                      size={13}
                      className="code-search-result-go"
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          )}

          {showNotFoundNotice && (
            <div
              id="map-code-search-empty"
              className="code-search-empty"
              role="status"
              aria-live="polite"
            >
              <span>
                No se encontró ninguna antena con el código{' '}
                <strong className="mono">{notFoundDisplayCode}</strong>.
              </span>
            </div>
          )}

          {highlightedAntenna && !showCodeResults && (
            <div
              id="map-code-highlight-banner"
              className={`code-highlight-banner${isPermanentHighlight ? ' is-permanent' : ''}`}
              role="status"
              aria-live="polite"
            >
              <button
                type="button"
                className="code-highlight-banner-main"
                onClick={() => {
                  if (!isPermanentHighlight && onLocateAntennaByCode) {
                    onLocateAntennaByCode(
                      highlightedAntenna.antenna,
                      highlightedAntenna.matchedCode,
                    );
                  } else {
                    onFlyTo(
                      highlightedAntenna.antenna.lat,
                      highlightedAntenna.antenna.lon,
                      16,
                    );
                  }
                  onCloseMobile();
                }}
                title={
                  isPermanentHighlight
                    ? 'Centrar en la antena resaltada de forma permanente'
                    : 'Volver a centrar en el mapa y reiniciar resaltado de 10 s'
                }
              >
                <span className="code-highlight-pulse-dot" aria-hidden="true" />
                <span className="code-highlight-banner-copy">
                  <span className="code-highlight-banner-title">
                    <strong className="mono">
                      #{highlightedAntenna.matchedCode}
                    </strong>{' '}
                    ·{' '}
                    {OPERATOR_META[highlightedAntenna.antenna.op]?.shortName ??
                      'Antena'}
                  </span>
                  {highlightedAntenna.antenna.mun && (
                    <span className="code-highlight-banner-loc">
                      {highlightedAntenna.antenna.mun}
                    </span>
                  )}
                </span>
              </button>
              <span
                className={`code-highlight-countdown${isPermanentHighlight ? ' is-permanent' : ' mono'}`}
                title={
                  isPermanentHighlight
                    ? 'Resaltado permanente: vuelve a pulsar la antena o pulsa Atrás para quitarlo'
                    : 'Tiempo restante de resaltado en el mapa'
                }
              >
                {isPermanentHighlight ? 'Fija' : `${displayedRemainingSec} s`}
              </span>
              {onClearHighlightedAntenna && (
                <button
                  type="button"
                  id="map-code-highlight-dismiss-btn"
                  className="code-highlight-dismiss-btn"
                  onClick={onClearHighlightedAntenna}
                  aria-label="Quitar resaltado"
                  title="Quitar resaltado"
                >
                  <X size={12} aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {parsedCoords && (
            <div className="coord-jump-banner">
              <div className="coord-jump-info">
                <span className="coord-jump-title">Coordenadas detectadas</span>
                <span className="coord-jump-coords">
                  {parsedCoords.lat.toFixed(5)}, {parsedCoords.lon.toFixed(5)}
                </span>
              </div>
              <button
                type="button"
                id="coord-jump-action-btn"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  onFlyTo(parsedCoords.lat, parsedCoords.lon, 15);
                  onCloseMobile();
                }}
              >
                <MapPin size={13} aria-hidden="true" />
                <span>Ir a coordenadas</span>
              </button>
            </div>
          )}
          </div>

          <div className="territorial-selects-stack">
            <div className="territorial-select-field region-filter-field">
              <label
                htmlFor="map-region-filter-btn"
                className="sub-field-label"
              >
                Región
              </label>
              <button
                type="button"
                id="map-region-filter-btn"
                className={`select-control territorial-select-control region-filter-trigger${
                  hasRegionSelection ? ' is-filtered has-selection' : ''
                }${isRegionModalOpen ? ' is-open' : ''}`}
                onClick={() => setRegionModalOpen(true)}
                aria-label="Filtrar por región (provincia o comunidad autónoma)"
                aria-haspopup="dialog"
                aria-expanded={isRegionModalOpen}
                aria-controls="map-region-filter-modal"
                title={regionTriggerTitle}
              >
                <span className="region-filter-trigger-text">
                  {regionTriggerLabel}
                </span>
                <ChevronDown
                  size={14}
                  strokeWidth={2.25}
                  className="region-filter-trigger-chevron"
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>
        </section>

        {/* Operadores */}
        <section className="panel-section">
          <div className="field-label operators-field-label">
            <span className="operators-field-title">Operadoras</span>
            <span
              className="operators-field-actions"
              style={{ display: 'inline-flex', gap: 4 }}
            >
              <button
                type="button"
                className="text-link-btn"
                onClick={onSelectAllOperators}
                id="ops-select-all-btn"
              >
                Todos
              </button>
              <span
                className="operators-field-actions-sep"
                style={{ color: 'var(--border-default)' }}
              >
                /
              </span>
              <button
                type="button"
                className="text-link-btn"
                onClick={onClearAllOperators}
                id="ops-select-none-btn"
              >
                Ninguno
              </button>
            </span>
          </div>

          <div className="operator-pills-grid">
            {OPERATOR_ORDER.filter((opKey) => opKey !== 'otros').map((opKey) => {
              const meta = OPERATOR_META[opKey];
              const pillLabel =
                opKey === 'movistar'
                  ? 'TELEFONICA'
                  : meta.shortName.toUpperCase();
              const isActive = activeOperators.includes(opKey);
              const isSelected = isActive && !allOperatorsActive;
              const count = resolvedFacetCounts
                ? (resolvedFacetCounts.operatorCounts[opKey] ?? 0)
                : (derived?.operatorCounts[opKey] ?? 0);
              const pillTitle = allOperatorsActive
                ? `Seleccionar solo ${meta.shortName}`
                : isActive
                  ? activeOperators.length === 1
                    ? 'Mostrar todos los operadores'
                    : `Quitar ${meta.shortName}`
                  : `Añadir ${meta.shortName}`;
              return (
                <button
                  key={opKey}
                  type="button"
                  id={`filter-op-${opKey}`}
                  className={`operator-pill ${
                    isSelected
                      ? 'is-active is-selected'
                      : isActive
                        ? 'is-active'
                        : 'is-inactive'
                  }`}
                  onClick={() => onToggleOperator(opKey)}
                  aria-pressed={isActive}
                  title={pillTitle}
                >
                  <span
                    className="operator-pill-left"
                    style={
                      {
                        '--antenna-op-color': meta.color,
                      } as CSSProperties
                    }
                  >
                    <span
                      className="operator-dot"
                      style={{ backgroundColor: meta.color }}
                      aria-hidden="true"
                    />
                    <span className="operator-pill-name">{pillLabel}</span>
                    <OperatorLogo
                      operator={opKey}
                      size={15}
                      className="operator-pill-logo"
                    />
                  </span>
                  <span className="operator-pill-count">
                    {count.toLocaleString('es-ES')}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Filtro por Bandas de Frecuencia */}
        {derived && displayedBands.length > 0 && (
          <section className="panel-section">
            <div className="field-label bands-field-label">
              <span>Bandas</span>
            </div>

            <div
              className="band-pills-grid"
              role="group"
              aria-label="Filtrar por bandas"
            >
              {displayedBands.map((item) => {
                const isSelected = selectedBands.includes(item.band);
                return (
                  <button
                    key={item.band}
                    type="button"
                    id={bandCodeToDomId(item.band)}
                    className={`band-filter-pill${
                      isSelected
                        ? excludeBands
                          ? ' is-active is-exclude'
                          : ' is-active'
                        : ''
                    }`}
                    onClick={() => onToggleBand(item.band)}
                    aria-pressed={isSelected}
                    title={
                      excludeBands
                        ? exclusiveBands
                          ? isSelected
                            ? `Dejar de excluir la combinación exacta con ${item.band}`
                            : `Añadir ${item.band} a la combinación exacta excluida`
                          : matchAllBands
                            ? isSelected
                              ? `Dejar de excluir antenas con todas las bandas (incluida ${item.band})`
                              : `Añadir ${item.band} a la exclusión combinada (Y)`
                            : isSelected
                              ? `Dejar de excluir ${item.band}`
                              : `Excluir antenas con ${item.band}`
                        : exclusiveBands
                          ? isSelected
                            ? `Quitar ${item.band} del filtro exacto (U)`
                            : `Añadir ${item.band} al filtro exacto (U)`
                          : matchAllBands
                            ? isSelected
                              ? `Quitar ${item.band} del filtro obligatorio (Y)`
                              : `Exigir también la banda ${item.band} (Y)`
                            : isSelected
                              ? `Quitar banda ${item.band}`
                              : `Filtrar por banda ${item.band}`
                    }
                  >
                    <span className="band-filter-pill-label mono">
                      {item.band.endsWith('+') ? (
                        <>
                          {item.band.slice(0, -1)}
                          <span className="band-filter-pill-plus">+</span>
                        </>
                      ) : (
                        item.band
                      )}
                    </span>
                    <span className="band-filter-pill-count mono">
                      {item.count.toLocaleString('es-ES')}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="bands-actions-row">
              {rmrDeclaredControl}

              {unicoDeclaredControl}

              <div className="bands-actions-buttons">{panelActionButtons}</div>
            </div>

            <div className="bands-exclude-actions-row">
              {yearFilterCard}

              <div
                ref={novedadesCardRef}
                className={`bands-exclusive-row bands-exclusive-compact novedades-filter-row${onlyNovedades ? ' is-active' : ''}${!cemeteryMode && isNovedadesCalendarOpen ? ' is-calendar-open' : ''}${cemeteryMode || (novedadesStatus === 'error' && !onlyNovedades) ? ' is-disabled' : ''}`}
                title={
                  cemeteryMode
                    ? 'No aplicable en modo Cementerio'
                    : novedadesStatus === 'error'
                      ? 'No se pudo cargar el catálogo de novedades'
                      : novedadesStatus === 'loading'
                        ? 'Cargando catálogo de novedades…'
                        : hasCustomNovedadesRange && novedadesDateRange
                          ? `Mostrar solo ${novedadesOnlyNewAntennas ? 'antenas nuevas' : 'antenas con novedades'} del ${formatIsoDateToDmy(novedadesDateRange.start)} al ${formatIsoDateToDmy(novedadesDateRange.end)}`
                          : novedadesOnlyNewAntennas
                            ? 'Mostrar solo antenas nuevas en los últimos 7 días'
                            : 'Mostrar solo antenas con novedades en los últimos 7 días'
                }
              >
                <label
                  htmlFor="filter-novedades-checkbox"
                  className="novedades-filter-toggle-label"
                >
                  <input
                    id="filter-novedades-checkbox"
                    type="checkbox"
                    className="bands-exclusive-checkbox novedades-filter-checkbox"
                    checked={onlyNovedades}
                    disabled={
                      cemeteryMode ||
                      (novedadesStatus === 'error' && !onlyNovedades)
                    }
                    title={
                      cemeteryMode
                        ? 'No aplicable en modo Cementerio'
                        : undefined
                    }
                    onChange={(e) => {
                      if (!cemeteryMode) {
                        onOnlyNovedadesChange?.(e.target.checked);
                      }
                    }}
                  />
                  <span className="bands-exclusive-title novedades-filter-title">
                    NOVEDADES
                  </span>
                </label>

                <button
                  ref={novedadesCalendarBtnRef}
                  type="button"
                  id="filter-novedades-calendar-btn"
                  className={`novedades-calendar-trigger-btn${hasCustomNovedadesIndicator ? ' has-custom-range' : ''}${!cemeteryMode && isNovedadesCalendarOpen ? ' is-open' : ''}`}
                  disabled={cemeteryMode}
                  onClick={() => {
                    if (!cemeteryMode) {
                      const nextOpen = !isNovedadesCalendarOpen;
                      if (nextOpen) {
                        setYearPopoverOpen(false);
                      }
                      setNovedadesCalendarOpen(nextOpen);
                    }
                  }}
                  aria-label="Elegir rango de fechas de novedades"
                  aria-expanded={!cemeteryMode && isNovedadesCalendarOpen}
                  aria-controls="novedades-date-range-popover"
                  aria-haspopup="dialog"
                  title={
                    cemeteryMode
                      ? 'No aplicable en modo Cementerio'
                      : hasCustomNovedadesRange && novedadesDateRange
                        ? `Rango personalizado: ${formatIsoDateToDmy(novedadesDateRange.start)} – ${formatIsoDateToDmy(novedadesDateRange.end)}${novedadesOnlyNewAntennas ? ' · Solo antenas nuevas' : ''}`
                        : novedadesOnlyNewAntennas
                          ? 'Últimos 7 días · Solo antenas nuevas'
                          : 'Elegir rango de fechas personalizado (por defecto últimos 7 días)'
                  }
                >
                  <CalendarDays
                    size={16}
                    strokeWidth={2.2}
                    aria-hidden="true"
                  />
                  {hasCustomNovedadesIndicator && (
                    <span
                      className="novedades-calendar-custom-dot"
                      aria-hidden="true"
                    />
                  )}
                </button>
              </div>

              {bandModeToggles}
            </div>

            <div className="bands-otros-actions-row">
              {otrosFilterCard}

              {backhaulDeclaredControl}
            </div>
          </section>
        )}

        {(!derived || displayedBands.length === 0) && (
          <section className="panel-section">
            <div className="bands-actions-row bands-actions-fallback">
              {rmrDeclaredControl}
              {unicoDeclaredControl}
              <div className="bands-actions-buttons">{panelActionButtons}</div>
            </div>

            <div className="bands-otros-actions-row">
              {otrosFilterCard}
              {backhaulDeclaredControl}
              {yearFilterCard}
            </div>
          </section>
        )}
      </div>

      {!cemeteryMode && isNovedadesCalendarOpen && (
        <NovedadesDateRangePopover
          appliedRange={novedadesDateRange}
          appliedOnlyNewAntennas={novedadesOnlyNewAntennas}
          availableDates={availableNovedadesDates}
          anchorRef={novedadesCardRef}
          triggerRef={novedadesCalendarBtnRef}
          isMobileView={isMobileView}
          isLoadingDates={novedadesStatus === 'loading'}
          onApply={(range, onlyNew) => {
            if (onApplyNovedadesDateRange) {
              onApplyNovedadesDateRange(range, onlyNew);
            } else {
              onOnlyNovedadesChange?.(true);
              setNovedadesCalendarOpen(false);
            }
          }}
          onClose={() => setNovedadesCalendarOpen(false)}
        />
      )}

      {!cemeteryMode && isYearPopoverOpen && (
        <YearRangePopover
          appliedRange={declarationYearRange}
          appliedOnlyNewAntennas={yearOnlyNewAntennas}
          appliedShowAllAntennas={yearShowAllAntennas}
          availableYears={availableDeclarationYears}
          anchorRef={yearCardBtnRef}
          triggerRef={yearCardBtnRef}
          isMobileView={isMobileView}
          onApply={(range, onlyNew, showAll) => {
            onApplyDeclarationYearRange?.(range, onlyNew, showAll);
            setYearPopoverOpen(false);
          }}
          onClose={() => setYearPopoverOpen(false)}
        />
      )}

      {isRegionModalOpen && (
        <RegionFilterModal
          isOpen={isRegionModalOpen}
          onClose={() => setRegionModalOpen(false)}
          provinces={derived?.provincesByAlpha ?? EMPTY_PROVINCES}
          comunidades={derived?.comunidadesByAlpha ?? EMPTY_COMUNIDADES}
          provinceCounts={resolvedFacetCounts?.provinceCounts}
          comunidadCounts={resolvedFacetCounts?.comunidadCounts}
          selectedProvinces={effectiveSelectedProvinces}
          selectedComunidades={effectiveSelectedComunidades}
          onToggleProvince={handleToggleProvince}
          onToggleComunidad={handleToggleComunidad}
          onClearProvinces={handleClearProvinces}
          onClearComunidades={handleClearComunidades}
          isMobileView={isMobileView}
        />
      )}
    </aside>
  );
}
