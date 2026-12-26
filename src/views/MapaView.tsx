import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearch } from '@tanstack/react-router';
import {
  LayoutGrid,
  PanelLeftOpen,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { AntenasMap } from '../components/map/AntenasMap';
import { AntennaInfoCard } from '../components/ui/AntennaInfoCard';
import { FilterPanel } from '../components/ui/FilterPanel';
import {
  getComunidadAutonomaByProvince,
  getN78PlusAntennaIds,
  inferOperatorKeyFromAntennaId,
  resolveLiveSelectedAntenna,
  useAntenasData,
  useFilteredAntenas,
  useMapFilterFacetCounts,
} from '../hooks/useAntenasData';
import { useEliminacionesData } from '../hooks/useEliminacionesData';
import { useNovedadesData } from '../hooks/useNovedadesData';
import { useRedesMuyRurales5gData } from '../hooks/useRedesMuyRurales5gData';
import { useUnico5gData } from '../hooks/useUnico5gData';
import { useUnicoBackhaulData } from '../hooks/useUnicoBackhaulData';
import { useWorkspace } from '../hooks/useWorkspace';
import type { AntennaRecord } from '../types/antena';
import {
  CODE_HIGHLIGHT_DURATION_MS,
  DEFAULT_CARTELES_5G_MODE,
  DEFAULT_MICROS_MODE,
} from '../types/map';
import { RMR_OPERATOR_ORDER } from '../types/redesMuyRurales5g';
import { ALL_UNICO_FASES, UNICO_OPERATOR_ORDER } from '../types/unico5g';
import { UNICO_BACKHAUL_OPERATOR_ORDER } from '../types/unicoBackhaul';
import { buildDerivedCemeteryAntenas } from '../utils/cemeteryAntenas';
import {
  buildNovedadesMapMatchIndex,
  collectAvailableNovedadesDates,
  getDefaultNovedadesDateRange,
  type NovedadesDateRange,
} from '../utils/novedadesMapFilter';
import {
  applyN78PlusFilterBit,
  buildSelectedRfBandsMask,
  computeAntennaRfBandMask,
  isCartel5gAntenna,
  isMicroAntenna,
  matchesRfBandMask,
  matchesScopedAntennaBandsFilter,
  relaxSmallCellModesForAntenna,
} from '../utils/rfBands';
import { buildUnicoBackhaulProjectsGeoJson } from '../utils/unicoBackhaulMap';
import { filterUnicoDataByFases } from '../utils/unicoProjectsMap';
import {
  buildYearMapMatchIndex,
  collectAvailableDeclarationYears,
  combineScopedBandHighlightMasks,
  combineScopedNewAntennaIds,
  type DeclarationYearRange,
} from '../utils/yearMapFilter';

export function MapaView() {
  const { derived, isLoading, isError, error, refetch } = useAntenasData();
  const {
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
    toggleComunidad,
    clearComunidades,
    selectedProvince,
    setSelectedProvince,
    selectedProvinces,
    toggleProvince,
    clearProvinces,
    selectedBands,
    toggleBand,
    clearBands,
    exclusiveBands,
    setExclusiveBands,
    matchAllBands = false,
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
    onlyUnicoBackhaulDeclared = false,
    setOnlyUnicoBackhaulDeclared,
    activeOperators,
    toggleOperator,
    selectAllOperators,
    clearAllOperators,
    hasActiveFilters,
    resetAllFilters,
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
    highlightUnicoBackhaul = true,
    toggleHighlightUnicoBackhaul,
    showUnicoBackhaulProjects = false,
    toggleShowUnicoBackhaulProjects,
    showUnicoBackhaulMissingProjects = false,
    toggleShowUnicoBackhaulMissingProjects,
    unicoProjectOperators = UNICO_OPERATOR_ORDER,
    setUnicoProjectOperators,
    rmrProjectOperators = RMR_OPERATOR_ORDER,
    setRmrProjectOperators,
    backhaulProjectOperators = UNICO_BACKHAUL_OPERATOR_ORDER,
    setBackhaulProjectOperators,
    cemeteryMode,
    setCemeteryMode,
    toggleCemeteryMode,
    sectionsMenuOpen,
    setSectionsMenuOpen,
    syncRegionModalHistory,
    isMobileView,
    focusAntennaOnMap,
  } = useWorkspace();

  const rmrEnabled =
    onlyRedesMuyRuralesDeclared ||
    highlightRedesMuyRuralesDeclared ||
    showRedesMuyRuralesProjects ||
    showRedesMuyRuralesMissingProjects ||
    selectedAntenna !== null;

  const unicoEnabled =
    onlyUnicoDeclared ||
    highlightUnicoDeclared ||
    showUnicoProjects ||
    showUnicoMissingProjects ||
    activeUnicoFases.length !== ALL_UNICO_FASES.length ||
    rmrEnabled ||
    selectedAntenna !== null;

  const backhaulEnabled =
    !cemeteryMode &&
    (onlyUnicoBackhaulDeclared ||
      highlightUnicoBackhaul ||
      showUnicoBackhaulProjects ||
      showUnicoBackhaulMissingProjects ||
      selectedAntenna !== null);

  const {
    dataset: unicoDataset,
    declaredMasks: unicoDeclaredMasks,
    declaredRealAntennasById,
    isLoading: isUnicoLoading,
    isError: isUnicoError,
  } = useUnico5gData({ enabled: unicoEnabled });

  const {
    dataset: rmrDataset,
    declaredMasks: rmrDeclaredMasks,
    declaredRealAntennasById: rmrDeclaredRealAntennasById,
    isLoading: isRmrLoading,
    isError: isRmrError,
  } = useRedesMuyRurales5gData({
    enabled: rmrEnabled,
    excludedUnicoById: declaredRealAntennasById,
  });

  const {
    dataset: backhaulDataset,
    declaredProjectIds: backhaulDeclaredProjectIds,
    declaredRealAntennasById: backhaulDeclaredRealAntennasById,
    matchedRealAntennaIdByProjectId: backhaulMatchedAntennaIdByProjectId,
    isLoading: isBackhaulLoading,
    isError: isBackhaulError,
  } = useUnicoBackhaulData({
    enabled: backhaulEnabled,
    includeRealMatch: true,
  });

  const searchParams = useSearch({ from: '/' });
  const appliedGidRef = useRef<string | null>(null);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [novedadesCalendarOpen, setNovedadesCalendarOpen] = useState(false);
  const [yearPopoverOpen, setYearPopoverOpen] = useState(false);
  const [regionModalOpen, setRegionModalOpen] = useState(false);
  const regionModalOpenRef = useRef(false);

  const handleRegionModalOpenChange = useCallback(
    (open: boolean) => {
      if (regionModalOpenRef.current === open) {
        return;
      }
      regionModalOpenRef.current = open;
      setRegionModalOpen(open);
      syncRegionModalHistory(open, () => {
        regionModalOpenRef.current = false;
        setRegionModalOpen(false);
      });
    },
    [syncRegionModalHistory],
  );

  useEffect(() => {
    return () => {
      if (regionModalOpenRef.current) {
        regionModalOpenRef.current = false;
        syncRegionModalHistory(false);
      }
    };
  }, [syncRegionModalHistory]);

  const [prevCemeteryMode, setPrevCemeteryMode] = useState(cemeteryMode);
  if (prevCemeteryMode !== cemeteryMode) {
    setPrevCemeteryMode(cemeteryMode);
    if (cemeteryMode && novedadesCalendarOpen) {
      setNovedadesCalendarOpen(false);
    }
    if (cemeteryMode && yearPopoverOpen) {
      setYearPopoverOpen(false);
    }
  }
  const effectiveMobilePanelOpen = isMobileView && mobilePanelOpen;
  const effectiveNovedadesCalendarOpen = !cemeteryMode && novedadesCalendarOpen;
  const effectiveYearPopoverOpen = !cemeteryMode && yearPopoverOpen;

  const novedadesEnabled =
    onlyNovedades || effectiveNovedadesCalendarOpen || selectedAntenna !== null;
  const {
    data: novedadesDataset,
    isLoading: isNovedadesLoading,
    isError: isNovedadesError,
  } = useNovedadesData({ enabled: novedadesEnabled });

  const eliminacionesEnabled =
    cemeteryMode || selectedAntenna !== null || declarationYearRange !== null;
  const {
    data: eliminacionesDataset,
    isLoading: isEliminacionesLoading,
    isError: isEliminacionesError,
  } = useEliminacionesData({
    enabled: eliminacionesEnabled,
  });

  const isEliminacionesPendingLoad =
    eliminacionesEnabled && !eliminacionesDataset && !isEliminacionesError;
  const isEliminacionesAwaitingData =
    isEliminacionesLoading || isEliminacionesPendingLoad;

  const cemeteryStatus: 'idle' | 'loading' | 'ready' | 'error' =
    isEliminacionesError
      ? 'error'
      : !eliminacionesDataset && isEliminacionesAwaitingData
        ? 'loading'
        : eliminacionesDataset
          ? 'ready'
          : 'idle';

  const cemeteryDerived = useMemo(
    () =>
      cemeteryMode
        ? buildDerivedCemeteryAntenas(eliminacionesDataset, derived)
        : null,
    [cemeteryMode, eliminacionesDataset, derived],
  );
  const effectiveDerived = cemeteryMode ? cemeteryDerived : derived;
  // IDs "N78+" (Movistar con N78 y DIGI en emplazamiento compartido < 18 m) del dataset activo y del efectivo
  const n78PlusAntennaIds = useMemo(
    () => getN78PlusAntennaIds(derived),
    [derived],
  );
  const effectiveN78PlusAntennaIds = useMemo(
    () => getN78PlusAntennaIds(effectiveDerived),
    [effectiveDerived],
  );

  const isNovedadesPendingLoad =
    novedadesEnabled && !novedadesDataset && !isNovedadesError;
  const isNovedadesAwaitingData = isNovedadesLoading || isNovedadesPendingLoad;

  const novedadesStatus: 'idle' | 'ready' | 'loading' | 'error' =
    isNovedadesError
      ? 'error'
      : !novedadesDataset && isNovedadesAwaitingData
        ? 'loading'
        : novedadesDataset
          ? 'ready'
          : 'idle';

  const effectiveNovedadesDateRange = useMemo(
    () => novedadesDateRange ?? getDefaultNovedadesDateRange(),
    [novedadesDateRange],
  );

  const availableNovedadesDates = useMemo(
    () => collectAvailableNovedadesDates(novedadesDataset?.novedades),
    [novedadesDataset?.novedades],
  );

  const novedadesMatchIndex = useMemo(
    () =>
      onlyNovedades && novedadesDataset
        ? buildNovedadesMapMatchIndex(
            derived,
            novedadesDataset.novedades,
            effectiveNovedadesDateRange,
          )
        : null,
    [onlyNovedades, novedadesDataset, derived, effectiveNovedadesDateRange],
  );

  const activeNovedadesMatchedIds =
    onlyNovedades && novedadesMatchIndex
      ? novedadesOnlyNewAntennas
        ? novedadesMatchIndex.newAntennaIds
        : novedadesMatchIndex.matchedAntennaIds
      : undefined;
  const activeNovedadBandMaskById =
    onlyNovedades && novedadesMatchIndex
      ? novedadesMatchIndex.novedadBandMaskByAntennaId
      : undefined;
  const activeNovedadesNewAntennaIds =
    onlyNovedades && novedadesMatchIndex
      ? novedadesMatchIndex.newAntennaIds
      : undefined;

  const availableDeclarationYears = useMemo(
    () => collectAvailableDeclarationYears(derived?.dataset.antenas),
    [derived],
  );

  const yearMatchIndex = useMemo(
    () =>
      !cemeteryMode && declarationYearRange
        ? buildYearMapMatchIndex(
            derived,
            declarationYearRange,
            eliminacionesDataset?.eliminaciones,
          )
        : null,
    [
      cemeteryMode,
      declarationYearRange,
      derived,
      eliminacionesDataset?.eliminaciones,
    ],
  );

  const activeYearMatchedIds =
    !cemeteryMode && yearMatchIndex && !yearShowAllAntennas
      ? yearOnlyNewAntennas
        ? yearMatchIndex.newAntennaIds
        : yearMatchIndex.matchedAntennaIds
      : undefined;
  const activeYearBandMaskById =
    !cemeteryMode && yearMatchIndex
      ? yearMatchIndex.yearBandMaskByAntennaId
      : undefined;
  const activeYearNewAntennaIds =
    !cemeteryMode && yearMatchIndex ? yearMatchIndex.newAntennaIds : undefined;
  const activeYearFutureBandMaskById =
    !cemeteryMode && yearMatchIndex
      ? yearMatchIndex.futureBandMaskByAntennaId
      : undefined;

  const activeScopedHighlightBandMaskById = useMemo(
    () =>
      combineScopedBandHighlightMasks(
        cemeteryMode ? undefined : activeNovedadBandMaskById,
        activeYearBandMaskById,
      ),
    [cemeteryMode, activeNovedadBandMaskById, activeYearBandMaskById],
  );

  const activeScopedNewAntennaIds = useMemo(
    () =>
      combineScopedNewAntennaIds(
        cemeteryMode ? undefined : activeNovedadesNewAntennaIds,
        activeYearNewAntennaIds,
      ),
    [cemeteryMode, activeNovedadesNewAntennaIds, activeYearNewAntennaIds],
  );

  const phaseFilteredUnico = useMemo(
    () =>
      filterUnicoDataByFases(
        unicoDataset?.antenas,
        unicoDeclaredMasks,
        declaredRealAntennasById,
        activeUnicoFases,
      ),
    [
      unicoDataset?.antenas,
      unicoDeclaredMasks,
      declaredRealAntennasById,
      activeUnicoFases,
    ],
  );

  const handleNovedadesCalendarOpenChange = useCallback((open: boolean) => {
    setNovedadesCalendarOpen(open);
    if (open) {
      setYearPopoverOpen(false);
    }
  }, []);

  const handleYearPopoverOpenChange = useCallback((open: boolean) => {
    setYearPopoverOpen(open);
    if (open) {
      setNovedadesCalendarOpen(false);
    }
  }, []);

  const handleApplyNovedadesDateRange = useCallback(
    (range: NovedadesDateRange | null, onlyNew?: boolean) => {
      setNovedadesDateRange(range);
      if (onlyNew !== undefined) {
        setNovedadesOnlyNewAntennas(onlyNew);
      }
      setOnlyNovedades(true);
      setNovedadesCalendarOpen(false);
    },
    [setNovedadesDateRange, setNovedadesOnlyNewAntennas, setOnlyNovedades],
  );

  const handleApplyDeclarationYearRange = useCallback(
    (
      range: DeclarationYearRange | null,
      onlyNew?: boolean,
      showAll?: boolean,
    ) => {
      setDeclarationYearRange(range);
      if (range === null) {
        setYearOnlyNewAntennas(false);
        setYearShowAllAntennas(false);
      } else if (showAll) {
        setYearShowAllAntennas(true);
        setYearOnlyNewAntennas(false);
      } else if (onlyNew) {
        setYearOnlyNewAntennas(true);
        setYearShowAllAntennas(false);
      } else {
        setYearOnlyNewAntennas(false);
        setYearShowAllAntennas(false);
      }
      setYearPopoverOpen(false);
    },
    [setDeclarationYearRange, setYearOnlyNewAntennas, setYearShowAllAntennas],
  );

  const antennaMatchesActiveNovedades = useCallback(
    (antenna: AntennaRecord): boolean => {
      if (!onlyNovedades) return true;
      if (!novedadesMatchIndex) return true;
      const targetIds = novedadesOnlyNewAntennas
        ? novedadesMatchIndex.newAntennaIds
        : novedadesMatchIndex.matchedAntennaIds;
      if (!targetIds.has(antenna.id)) {
        return false;
      }
      if (selectedBands.length === 0) return true;
      const selectedMask = buildSelectedRfBandsMask(selectedBands);
      const isN78Plus = n78PlusAntennaIds.has(antenna.id);
      const fullMask = applyN78PlusFilterBit(
        derived?.bandCodeMasksById.get(antenna.id) ??
          computeAntennaRfBandMask(antenna),
        isN78Plus,
        antenna.op === 'digi',
      );
      const novMask = applyN78PlusFilterBit(
        novedadesMatchIndex.novedadBandMaskByAntennaId.get(antenna.id) ?? 0,
        isN78Plus,
      );
      return matchesScopedAntennaBandsFilter(
        fullMask,
        novMask,
        selectedMask,
        exclusiveBands,
        excludeBands,
        matchAllBands,
      );
    },
    [
      onlyNovedades,
      novedadesMatchIndex,
      novedadesOnlyNewAntennas,
      selectedBands,
      exclusiveBands,
      matchAllBands,
      excludeBands,
      derived,
      n78PlusAntennaIds,
    ],
  );

  const antennaMatchesActiveYearRange = useCallback(
    (antenna: AntennaRecord, intersectWithNovedades = true): boolean => {
      if (!declarationYearRange) return true;
      if (!yearMatchIndex) return true;
      if (!yearShowAllAntennas) {
        const targetIds = yearOnlyNewAntennas
          ? yearMatchIndex.newAntennaIds
          : yearMatchIndex.matchedAntennaIds;
        if (!targetIds.has(antenna.id)) {
          return false;
        }
      }
      if (selectedBands.length === 0) return true;
      const selectedMask = buildSelectedRfBandsMask(selectedBands);
      const isN78Plus = n78PlusAntennaIds.has(antenna.id);
      const fullMask = applyN78PlusFilterBit(
        derived?.bandCodeMasksById.get(antenna.id) ??
          computeAntennaRfBandMask(antenna),
        isN78Plus,
        antenna.op === 'digi',
      );
      const rawYearMask =
        yearMatchIndex.yearBandMaskByAntennaId.get(antenna.id) ?? 0;
      const rawScopedMask =
        intersectWithNovedades && onlyNovedades && novedadesMatchIndex
          ? rawYearMask &
            (novedadesMatchIndex.novedadBandMaskByAntennaId.get(antenna.id) ??
              0)
          : rawYearMask;
      const scopedMask = applyN78PlusFilterBit(rawScopedMask, isN78Plus);
      return matchesScopedAntennaBandsFilter(
        fullMask,
        scopedMask,
        selectedMask,
        exclusiveBands,
        excludeBands,
        matchAllBands,
      );
    },
    [
      declarationYearRange,
      yearMatchIndex,
      yearOnlyNewAntennas,
      yearShowAllAntennas,
      onlyNovedades,
      novedadesMatchIndex,
      selectedBands,
      exclusiveBands,
      matchAllBands,
      excludeBands,
      derived,
      n78PlusAntennaIds,
    ],
  );

  const matchesAntennaInActiveScope = useCallback(
    (
      antenna: AntennaRecord,
      keepNovedades: boolean,
      keepYear: boolean,
      isN78Plus: boolean,
    ): boolean => {
      if (selectedBands.length === 0) return true;
      const selectedMask = buildSelectedRfBandsMask(selectedBands);
      const fullMask = applyN78PlusFilterBit(
        effectiveDerived?.bandCodeMasksById.get(antenna.id) ??
          computeAntennaRfBandMask(antenna),
        isN78Plus,
        antenna.op === 'digi',
      );
      const activeNovMask =
        keepNovedades && novedadesMatchIndex
          ? (novedadesMatchIndex.novedadBandMaskByAntennaId.get(antenna.id) ??
            0)
          : null;
      const activeYearMask =
        keepYear && yearMatchIndex
          ? (yearMatchIndex.yearBandMaskByAntennaId.get(antenna.id) ?? 0)
          : null;
      if (activeNovMask === null && activeYearMask === null) {
        return matchesRfBandMask(
          fullMask,
          selectedMask,
          exclusiveBands,
          excludeBands,
          matchAllBands,
        );
      }
      const rawScopedMask =
        activeNovMask !== null && activeYearMask !== null
          ? activeNovMask & activeYearMask
          : activeNovMask !== null
            ? activeNovMask
            : activeYearMask!;
      const scopedMask = applyN78PlusFilterBit(rawScopedMask, isN78Plus);
      return matchesScopedAntennaBandsFilter(
        fullMask,
        scopedMask,
        selectedMask,
        exclusiveBands,
        excludeBands,
        matchAllBands,
      );
    },
    [
      effectiveDerived,
      novedadesMatchIndex,
      yearMatchIndex,
      selectedBands,
      exclusiveBands,
      matchAllBands,
      excludeBands,
    ],
  );

  const relaxSubsidyFiltersForAntenna = useCallback(
    (antennaId: string) => {
      if (
        !onlyUnicoDeclared &&
        !onlyRedesMuyRuralesDeclared &&
        !onlyUnicoBackhaulDeclared
      ) {
        return;
      }
      const matchesUnico =
        onlyUnicoDeclared &&
        (!unicoDataset ||
          phaseFilteredUnico.declaredRealAntennasById.has(antennaId));
      const matchesRmr =
        onlyRedesMuyRuralesDeclared &&
        (!rmrDataset || rmrDeclaredRealAntennasById.has(antennaId));
      const matchesBackhaul =
        onlyUnicoBackhaulDeclared &&
        (!backhaulDataset || backhaulDeclaredRealAntennasById.has(antennaId));
      if (matchesUnico || matchesRmr || matchesBackhaul) {
        return;
      }
      if (onlyUnicoDeclared) {
        setOnlyUnicoDeclared(false);
      }
      if (onlyRedesMuyRuralesDeclared) {
        setOnlyRedesMuyRuralesDeclared(false);
      }
      if (onlyUnicoBackhaulDeclared) {
        setOnlyUnicoBackhaulDeclared?.(false);
      }
    },
    [
      onlyUnicoDeclared,
      onlyRedesMuyRuralesDeclared,
      onlyUnicoBackhaulDeclared,
      unicoDataset,
      phaseFilteredUnico.declaredRealAntennasById,
      rmrDataset,
      rmrDeclaredRealAntennasById,
      backhaulDataset,
      backhaulDeclaredRealAntennasById,
      setOnlyUnicoDeclared,
      setOnlyRedesMuyRuralesDeclared,
      setOnlyUnicoBackhaulDeclared,
    ],
  );

  useEffect(() => {
    document.title =
      'Redes Moviles España · Mapa Interactivo de Antenas de Redes Móviles';
  }, []);

  useEffect(() => {
    if (!effectiveMobilePanelOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !regionModalOpenRef.current) {
        setMobilePanelOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [effectiveMobilePanelOpen]);

  // Soporte de enlace directo #/?gid=3600449&id=... y respaldo por coordenadas #/?lat=...&lon=...
  useEffect(() => {
    const targetId = searchParams.id;
    const targetGid = searchParams.gid;
    const targetLat = searchParams.lat;
    const targetLon = searchParams.lon;
    const hasCoords = targetLat !== undefined && targetLon !== undefined;
    if (!targetId && !targetGid && !hasCoords) {
      appliedGidRef.current = null;
      return;
    }
    if (!derived) return;

    const targetKey = `${targetId ?? ''}|${targetGid ?? ''}|${targetLat ?? ''}|${targetLon ?? ''}`;
    if (appliedGidRef.current === targetKey) return;

    const exactById = targetId ? derived.byId.get(targetId) : undefined;
    const candidateByGid = targetGid ? derived.byGid.get(targetGid) : undefined;
    const expectedOpFromId = targetId
      ? inferOperatorKeyFromAntennaId(targetId)
      : null;
    const found =
      exactById ??
      (candidateByGid &&
      (!expectedOpFromId || candidateByGid.op === expectedOpFromId)
        ? candidateByGid
        : undefined);
    if (found) {
      appliedGidRef.current = targetKey;
      if (cemeteryMode) {
        setCemeteryMode(false);
      }
      if (
        selectedComunidades.length > 0 &&
        !selectedComunidades.includes(getComunidadAutonomaByProvince(found.prov))
      ) {
        clearComunidades();
      }
      if (
        selectedProvinces.length > 0 &&
        !selectedProvinces.includes(found.prov)
      ) {
        clearProvinces();
      }
      const keepNovedades =
        onlyNovedades && antennaMatchesActiveNovedades(found);
      if (onlyNovedades && !keepNovedades) {
        setOnlyNovedades(false);
      }
      const keepYear =
        declarationYearRange !== null &&
        antennaMatchesActiveYearRange(found, keepNovedades);
      const clearedYear = declarationYearRange !== null && !keepYear;
      if (clearedYear) {
        setDeclarationYearRange(null);
      }
      const foundIsCartel5g = isCartel5gAntenna(found);
      const foundIsMicro = !foundIsCartel5g && derived.microIds.has(found.id);
      const { nextCarteles5gMode, nextMicrosMode } =
        relaxSmallCellModesForAntenna(
          carteles5gMode,
          microsMode,
          foundIsCartel5g,
          foundIsMicro,
        );
      if (nextCarteles5gMode !== carteles5gMode) {
        setCarteles5gMode(nextCarteles5gMode);
      }
      if (nextMicrosMode !== microsMode) {
        setMicrosMode(nextMicrosMode);
      }
      const foundIsN78Plus = n78PlusAntennaIds.has(found.id);
      if (
        selectedBands.length > 0 &&
        !matchesAntennaInActiveScope(
          found,
          keepNovedades,
          keepYear,
          foundIsN78Plus,
        )
      ) {
        clearBands();
        setExclusiveBands(false);
        setMatchAllBands?.(false);
        setExcludeBands(false);
      }
      relaxSubsidyFiltersForAntenna(found.id);
      if (searchQuery.trim().length > 0) {
        setSearchQuery('');
      }
      focusAntennaOnMap(found, foundIsMicro, foundIsN78Plus, {
        ignoreDeclarationYearRange: clearedYear,
        skipBandsCheck: true,
      });
    } else if (hasCoords) {
      appliedGidRef.current = targetKey;
      triggerFlyTo(targetLat, targetLon, 16);
    }
  }, [
    searchParams.id,
    searchParams.gid,
    searchParams.lat,
    searchParams.lon,
    derived,
    n78PlusAntennaIds,
    cemeteryMode,
    setCemeteryMode,
    selectedComunidades,
    selectedProvinces,
    selectedBands,
    onlyNovedades,
    antennaMatchesActiveNovedades,
    setOnlyNovedades,
    declarationYearRange,
    antennaMatchesActiveYearRange,
    setDeclarationYearRange,
    matchesAntennaInActiveScope,
    carteles5gMode,
    setCarteles5gMode,
    microsMode,
    setMicrosMode,
    relaxSubsidyFiltersForAntenna,
    searchQuery,
    clearComunidades,
    clearProvinces,
    clearBands,
    setExclusiveBands,
    setMatchAllBands,
    setExcludeBands,
    setSearchQuery,
    focusAntennaOnMap,
    triggerFlyTo,
  ]);

  const baseFilteredAntenas = useFilteredAntenas({
    derived: effectiveDerived,
    searchQuery,
    selectedComunidad,
    selectedComunidades,
    selectedProvince,
    selectedProvinces,
    activeOperators,
    selectedBands,
    exclusiveBands,
    matchAllBands,
    excludeBands,
    onlyNovedades: cemeteryMode ? false : onlyNovedades,
    novedadesMatchedIds: cemeteryMode ? undefined : activeNovedadesMatchedIds,
    novedadBandMaskById: cemeteryMode ? undefined : activeNovedadBandMaskById,
    yearMatchedIds: cemeteryMode ? undefined : activeYearMatchedIds,
    yearBandMaskById: cemeteryMode ? undefined : activeYearBandMaskById,
    carteles5gMode: cemeteryMode ? DEFAULT_CARTELES_5G_MODE : carteles5gMode,
    microsMode: cemeteryMode ? DEFAULT_MICROS_MODE : microsMode,
  });

  const isUnicoPendingLoad = unicoEnabled && !unicoDataset && !isUnicoError;
  const isUnicoAwaitingData = isUnicoLoading || isUnicoPendingLoad;

  const unicoStatus: 'idle' | 'ready' | 'loading' | 'error' = isUnicoError
    ? 'error'
    : !unicoDataset && isUnicoAwaitingData
      ? 'loading'
      : unicoDataset
        ? 'ready'
        : 'idle';

  const isUnicoDeclaredPending =
    !unicoDataset &&
    isUnicoAwaitingData &&
    !isUnicoError &&
    declaredRealAntennasById.size === 0;

  const isRmrPendingLoad = rmrEnabled && !rmrDataset && !isRmrError;
  const isRmrAwaitingData = isRmrLoading || isRmrPendingLoad;

  const rmrStatus: 'idle' | 'ready' | 'loading' | 'error' = isRmrError
    ? 'error'
    : !rmrDataset && isRmrAwaitingData
      ? 'loading'
      : rmrDataset
        ? 'ready'
        : 'idle';

  const isRmrDeclaredPending =
    !rmrDataset &&
    isRmrAwaitingData &&
    !isRmrError &&
    rmrDeclaredRealAntennasById.size === 0;

  const isBackhaulPendingLoad =
    backhaulEnabled && !backhaulDataset && !isBackhaulError;
  const isBackhaulAwaitingData = isBackhaulLoading || isBackhaulPendingLoad;

  const backhaulStatus: 'idle' | 'ready' | 'loading' | 'error' = isBackhaulError
    ? 'error'
    : !backhaulDataset && isBackhaulAwaitingData
      ? 'loading'
      : backhaulDataset
        ? 'ready'
        : 'idle';

  const isBackhaulDeclaredPending =
    !cemeteryMode &&
    !backhaulDataset &&
    isBackhaulAwaitingData &&
    !isBackhaulError &&
    backhaulDeclaredRealAntennasById.size === 0;

  const backhaulProjectsGeoJson = useMemo(() => {
    if (
      (!showUnicoBackhaulProjects && !showUnicoBackhaulMissingProjects) ||
      !backhaulDataset?.antenas.length
    ) {
      return {
        type: 'FeatureCollection' as const,
        features: [],
      };
    }
    return buildUnicoBackhaulProjectsGeoJson(
      backhaulDataset.antenas,
      backhaulDeclaredProjectIds,
      backhaulMatchedAntennaIdByProjectId,
      backhaulDeclaredRealAntennasById,
      backhaulProjectOperators,
    );
  }, [
    showUnicoBackhaulProjects,
    showUnicoBackhaulMissingProjects,
    backhaulDataset,
    backhaulDeclaredProjectIds,
    backhaulMatchedAntennaIdByProjectId,
    backhaulDeclaredRealAntennasById,
    backhaulProjectOperators,
  ]);

  const canCountUnico = Boolean(unicoDataset) || !isUnicoAwaitingData;
  const canCountRmr = Boolean(rmrDataset) || !isRmrAwaitingData;
  const canCountBackhaul = Boolean(backhaulDataset) || !isBackhaulAwaitingData;
  const applyUnicoFilter = !cemeteryMode && onlyUnicoDeclared && canCountUnico;
  const applyRmrFilter =
    !cemeteryMode && onlyRedesMuyRuralesDeclared && canCountRmr;
  const applyBackhaulFilter =
    !cemeteryMode && onlyUnicoBackhaulDeclared && canCountBackhaul;
  const applySubsidyFilter =
    applyUnicoFilter || applyRmrFilter || applyBackhaulFilter;

  const {
    filteredAntenas,
    unicoDeclaredInBaseCount,
    rmrDeclaredInBaseCount,
    backhaulDeclaredInBaseCount,
  } = useMemo(() => {
    const checkUnico =
      !cemeteryMode &&
      canCountUnico &&
      phaseFilteredUnico.declaredRealAntennasById.size > 0;
    const checkRmr =
      !cemeteryMode && canCountRmr && rmrDeclaredRealAntennasById.size > 0;
    const checkBackhaul =
      !cemeteryMode &&
      canCountBackhaul &&
      backhaulDeclaredRealAntennasById.size > 0;

    let unicoCount = 0;
    let rmrCount = 0;
    let backhaulCount = 0;

    if (!applySubsidyFilter) {
      if (checkUnico || checkRmr || checkBackhaul) {
        for (let i = 0; i < baseFilteredAntenas.length; i++) {
          const antId = baseFilteredAntenas[i].id;
          if (
            checkUnico &&
            phaseFilteredUnico.declaredRealAntennasById.has(antId)
          ) {
            unicoCount += 1;
          }
          if (checkRmr && rmrDeclaredRealAntennasById.has(antId)) {
            rmrCount += 1;
          }
          if (checkBackhaul && backhaulDeclaredRealAntennasById.has(antId)) {
            backhaulCount += 1;
          }
        }
      }
      return {
        filteredAntenas: baseFilteredAntenas,
        unicoDeclaredInBaseCount: unicoCount,
        rmrDeclaredInBaseCount: rmrCount,
        backhaulDeclaredInBaseCount: backhaulCount,
      };
    }

    const matched: AntennaRecord[] = [];
    for (let i = 0; i < baseFilteredAntenas.length; i++) {
      const ant = baseFilteredAntenas[i];
      const isUnico =
        checkUnico && phaseFilteredUnico.declaredRealAntennasById.has(ant.id);
      const isRmr = checkRmr && rmrDeclaredRealAntennasById.has(ant.id);
      const isBackhaul =
        checkBackhaul && backhaulDeclaredRealAntennasById.has(ant.id);
      if (isUnico) unicoCount += 1;
      if (isRmr) rmrCount += 1;
      if (isBackhaul) backhaulCount += 1;
      if (
        (applyUnicoFilter && isUnico) ||
        (applyRmrFilter && isRmr) ||
        (applyBackhaulFilter && isBackhaul)
      ) {
        matched.push(ant);
      }
    }

    return {
      filteredAntenas: matched,
      unicoDeclaredInBaseCount: unicoCount,
      rmrDeclaredInBaseCount: rmrCount,
      backhaulDeclaredInBaseCount: backhaulCount,
    };
  }, [
    applyBackhaulFilter,
    applyRmrFilter,
    applySubsidyFilter,
    applyUnicoFilter,
    backhaulDeclaredRealAntennasById,
    baseFilteredAntenas,
    canCountBackhaul,
    canCountRmr,
    canCountUnico,
    cemeteryMode,
    phaseFilteredUnico.declaredRealAntennasById,
    rmrDeclaredRealAntennasById,
  ]);

  const activeUnicoDeclaredIds = applyUnicoFilter
    ? phaseFilteredUnico.declaredRealAntennasById
    : undefined;

  const activeRmrDeclaredIds = applyRmrFilter
    ? rmrDeclaredRealAntennasById
    : undefined;

  const activeBackhaulDeclaredIds = applyBackhaulFilter
    ? backhaulDeclaredRealAntennasById
    : undefined;

  const effectiveFacetUnicoOrBackhaulIds = useMemo<
    ReadonlySet<string> | ReadonlyMap<string, unknown> | undefined
  >(() => {
    if (cemeteryMode) return undefined;
    if (activeUnicoDeclaredIds && activeBackhaulDeclaredIds) {
      const combined = new Set<string>();
      for (const id of activeUnicoDeclaredIds.keys()) {
        combined.add(id);
      }
      for (const id of activeBackhaulDeclaredIds.keys()) {
        combined.add(id);
      }
      return combined;
    }
    return activeUnicoDeclaredIds ?? activeBackhaulDeclaredIds;
  }, [cemeteryMode, activeUnicoDeclaredIds, activeBackhaulDeclaredIds]);

  const facetCounts = useMapFilterFacetCounts({
    derived: effectiveDerived,
    searchQuery,
    selectedComunidad,
    selectedComunidades,
    selectedProvince,
    selectedProvinces,
    activeOperators,
    selectedBands,
    exclusiveBands,
    matchAllBands,
    excludeBands,
    onlyNovedades: cemeteryMode ? false : onlyNovedades,
    novedadesMatchedIds: cemeteryMode ? undefined : activeNovedadesMatchedIds,
    novedadBandMaskById: cemeteryMode ? undefined : activeNovedadBandMaskById,
    yearMatchedIds: cemeteryMode ? undefined : activeYearMatchedIds,
    yearBandMaskById: cemeteryMode ? undefined : activeYearBandMaskById,
    carteles5gMode: cemeteryMode ? DEFAULT_CARTELES_5G_MODE : carteles5gMode,
    microsMode: cemeteryMode ? DEFAULT_MICROS_MODE : microsMode,
    onlyUnicoDeclared: cemeteryMode
      ? false
      : onlyUnicoDeclared || onlyUnicoBackhaulDeclared,
    unicoDeclaredIds: effectiveFacetUnicoOrBackhaulIds,
    onlyRedesMuyRuralesDeclared: cemeteryMode
      ? false
      : onlyRedesMuyRuralesDeclared,
    redesMuyRuralesDeclaredIds: cemeteryMode ? undefined : activeRmrDeclaredIds,
  });

  const handleLocateAntennaByCode = useCallback(
    (antenna: AntennaRecord, matchedCode: string) => {
      // No filtrar ni ocultar las demás antenas: solo relajar filtros previos si impiden ver esta antena
      const isAlreadyVisible = filteredAntenas.some(
        (item) => item.id === antenna.id,
      );
      if (!isAlreadyVisible) {
        if (!activeOperators.includes(antenna.op)) {
          toggleOperator(antenna.op);
        }
        if (
          selectedComunidades.length > 0 &&
          !selectedComunidades.includes(
            getComunidadAutonomaByProvince(antenna.prov),
          )
        ) {
          clearComunidades();
        }
        if (
          selectedProvinces.length > 0 &&
          !selectedProvinces.includes(antenna.prov)
        ) {
          clearProvinces();
        }
        let keepNovedades = false;
        let keepYear = false;
        if (!cemeteryMode) {
          keepNovedades =
            onlyNovedades && antennaMatchesActiveNovedades(antenna);
          if (onlyNovedades && !keepNovedades) {
            setOnlyNovedades(false);
          }
          keepYear =
            declarationYearRange !== null &&
            antennaMatchesActiveYearRange(antenna, keepNovedades);
          if (declarationYearRange !== null && !keepYear) {
            setDeclarationYearRange(null);
          }
          const antennaIsCartel5g = isCartel5gAntenna(antenna);
          const antennaIsMicro =
            !antennaIsCartel5g &&
            (derived?.microIds.has(antenna.id) ?? isMicroAntenna(antenna));
          const { nextCarteles5gMode, nextMicrosMode } =
            relaxSmallCellModesForAntenna(
              carteles5gMode,
              microsMode,
              antennaIsCartel5g,
              antennaIsMicro,
            );
          if (nextCarteles5gMode !== carteles5gMode) {
            setCarteles5gMode(nextCarteles5gMode);
          }
          if (nextMicrosMode !== microsMode) {
            setMicrosMode(nextMicrosMode);
          }
        }
        if (
          selectedBands.length > 0 &&
          !matchesAntennaInActiveScope(
            antenna,
            keepNovedades,
            keepYear,
            effectiveN78PlusAntennaIds.has(antenna.id),
          )
        ) {
          clearBands();
          setExclusiveBands(false);
          setMatchAllBands?.(false);
          setExcludeBands(false);
        }
        if (!cemeteryMode) {
          relaxSubsidyFiltersForAntenna(antenna.id);
        }
        if (searchQuery.trim().length > 0) {
          setSearchQuery('');
        }
      }

      highlightAntennaTimed(antenna, matchedCode, CODE_HIGHLIGHT_DURATION_MS);
      triggerFlyTo(antenna.lat, antenna.lon, 16);
    },
    [
      cemeteryMode,
      derived,
      effectiveN78PlusAntennaIds,
      filteredAntenas,
      activeOperators,
      toggleOperator,
      selectedComunidades,
      clearComunidades,
      selectedProvinces,
      clearProvinces,
      onlyNovedades,
      antennaMatchesActiveNovedades,
      setOnlyNovedades,
      declarationYearRange,
      antennaMatchesActiveYearRange,
      setDeclarationYearRange,
      matchesAntennaInActiveScope,
      carteles5gMode,
      setCarteles5gMode,
      microsMode,
      setMicrosMode,
      selectedBands,
      clearBands,
      setExclusiveBands,
      setMatchAllBands,
      setExcludeBands,
      relaxSubsidyFiltersForAntenna,
      searchQuery,
      setSearchQuery,
      highlightAntennaTimed,
      triggerFlyTo,
    ],
  );

  const handleFocusBackhaulMatchedAntenna = useCallback(
    (antennaId: string) => {
      const found = derived?.byId.get(antennaId);
      if (!found) return;
      if (cemeteryMode) {
        setCemeteryMode(false);
      }
      relaxSubsidyFiltersForAntenna(found.id);
      const keepNovedades =
        onlyNovedades && antennaMatchesActiveNovedades(found);
      if (onlyNovedades && !keepNovedades) {
        setOnlyNovedades(false);
      }
      const keepYear =
        declarationYearRange !== null &&
        antennaMatchesActiveYearRange(found, keepNovedades);
      const clearedYear = declarationYearRange !== null && !keepYear;
      if (clearedYear) {
        setDeclarationYearRange(null);
      }
      const hasLoadedScope =
        (keepNovedades && novedadesMatchIndex !== null) ||
        (keepYear && yearMatchIndex !== null);
      focusAntennaOnMap(
        found,
        derived?.microIds.has(found.id),
        n78PlusAntennaIds.has(found.id),
        {
          ignoreDeclarationYearRange: clearedYear,
          skipBandsCheck: hasLoadedScope,
        },
      );
    },
    [
      derived,
      cemeteryMode,
      setCemeteryMode,
      relaxSubsidyFiltersForAntenna,
      onlyNovedades,
      antennaMatchesActiveNovedades,
      setOnlyNovedades,
      declarationYearRange,
      antennaMatchesActiveYearRange,
      setDeclarationYearRange,
      novedadesMatchIndex,
      yearMatchIndex,
      focusAntennaOnMap,
      n78PlusAntennaIds,
    ],
  );

  const liveSelectedAntenna = useMemo(
    () => resolveLiveSelectedAntenna(selectedAntenna, effectiveDerived),
    [selectedAntenna, effectiveDerived],
  );

  const handleCloseAntennaCard = useCallback(() => {
    setSelectedAntenna(null);
  }, [setSelectedAntenna]);

  useEffect(() => {
    if (selectedAntenna && effectiveDerived && !liveSelectedAntenna) {
      setSelectedAntenna(null);
    }
  }, [
    selectedAntenna,
    effectiveDerived,
    liveSelectedAntenna,
    setSelectedAntenna,
  ]);

  if (isError) {
    return (
      <main className="mapa-workspace">
        <button
          type="button"
          id="error-open-sections-btn"
          className="btn btn-secondary btn-sm page-floating-sections-btn map-error-sections-btn"
          onClick={() => setSectionsMenuOpen(true)}
          aria-expanded={sectionsMenuOpen}
          aria-controls="sections-drawer"
        >
          <LayoutGrid size={14} aria-hidden="true" />
          <span>Secciones</span>
        </button>

        <div className="state-center-box">
          <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>
            Error al cargar la cartografía de estaciones
          </h1>
          <p style={{ maxWidth: 460 }}>
            {error instanceof Error
              ? error.message
              : 'No se pudo descargar data/antenas.json.'}
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void refetch()}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Reintentar descarga</span>
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="mapa-workspace">
      {/* Encabezado accesible para lectores de pantalla */}
      <h1
        style={{
          position: 'absolute',
          width: 1,
          height: 1,
          padding: 0,
          margin: -1,
          overflow: 'hidden',
          clip: 'rect(0, 0, 0, 0)',
          whiteSpace: 'nowrap',
          border: 0,
        }}
      >
        Mapa Interactivo de Estaciones Base y Antenas Móviles en España
      </h1>

      {effectiveMobilePanelOpen && (
        <div
          className="mobile-backdrop"
          onClick={() => {
            setNovedadesCalendarOpen(false);
            setYearPopoverOpen(false);
            handleRegionModalOpenChange(false);
            setMobilePanelOpen(false);
          }}
          aria-hidden="true"
        />
      )}

      <FilterPanel
        derived={effectiveDerived}
        filteredAntenas={filteredAntenas}
        facetCounts={facetCounts}
        cemeteryMode={cemeteryMode}
        cemeteryStatus={cemeteryStatus}
        collapsed={sidebarCollapsed}
        mobileOpen={effectiveMobilePanelOpen}
        isMobileView={isMobileView}
        onCollapseDesktop={() => {
          setNovedadesCalendarOpen(false);
          setYearPopoverOpen(false);
          handleRegionModalOpenChange(false);
          setSidebarCollapsed(true);
        }}
        onCloseMobile={() => {
          setNovedadesCalendarOpen(false);
          setYearPopoverOpen(false);
          handleRegionModalOpenChange(false);
          setMobilePanelOpen(false);
        }}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        selectedComunidad={selectedComunidad}
        onComunidadChange={setSelectedComunidad}
        selectedComunidades={selectedComunidades}
        onToggleComunidad={toggleComunidad}
        onClearComunidades={clearComunidades}
        selectedProvince={selectedProvince}
        onProvinceChange={setSelectedProvince}
        selectedProvinces={selectedProvinces}
        onToggleProvince={toggleProvince}
        onClearProvinces={clearProvinces}
        regionModalOpen={regionModalOpen}
        onRegionModalOpenChange={handleRegionModalOpenChange}
        selectedBands={selectedBands}
        onToggleBand={toggleBand}
        onClearBands={clearBands}
        exclusiveBands={exclusiveBands}
        onExclusiveBandsChange={setExclusiveBands}
        matchAllBands={matchAllBands}
        onMatchAllBandsChange={setMatchAllBands}
        excludeBands={excludeBands}
        onExcludeBandsChange={setExcludeBands}
        onlyNovedades={onlyNovedades}
        onOnlyNovedadesChange={setOnlyNovedades}
        novedadesDateRange={novedadesDateRange}
        novedadesOnlyNewAntennas={novedadesOnlyNewAntennas}
        onApplyNovedadesDateRange={handleApplyNovedadesDateRange}
        novedadesCalendarOpen={effectiveNovedadesCalendarOpen}
        onNovedadesCalendarOpenChange={handleNovedadesCalendarOpenChange}
        availableNovedadesDates={availableNovedadesDates}
        novedadesStatus={novedadesStatus}
        novedadesMatchedIds={activeNovedadesMatchedIds}
        novedadBandMaskById={activeNovedadBandMaskById}
        declarationYearRange={declarationYearRange}
        yearOnlyNewAntennas={yearOnlyNewAntennas}
        yearShowAllAntennas={yearShowAllAntennas}
        onApplyDeclarationYearRange={handleApplyDeclarationYearRange}
        yearPopoverOpen={effectiveYearPopoverOpen}
        onYearPopoverOpenChange={handleYearPopoverOpenChange}
        availableDeclarationYears={availableDeclarationYears}
        yearMatchedIds={cemeteryMode ? undefined : activeYearMatchedIds}
        yearBandMaskById={cemeteryMode ? undefined : activeYearBandMaskById}
        carteles5gMode={carteles5gMode}
        microsMode={microsMode}
        onlyUnicoDeclared={onlyUnicoDeclared}
        onOnlyUnicoDeclaredChange={setOnlyUnicoDeclared}
        activeUnicoFases={activeUnicoFases}
        unicoDeclaredCount={unicoDeclaredInBaseCount}
        unicoStatus={unicoStatus}
        highlightUnicoDeclared={highlightUnicoDeclared}
        onlyRedesMuyRuralesDeclared={onlyRedesMuyRuralesDeclared}
        onOnlyRedesMuyRuralesDeclaredChange={setOnlyRedesMuyRuralesDeclared}
        rmrDeclaredCount={rmrDeclaredInBaseCount}
        rmrStatus={rmrStatus}
        highlightRmrDeclared={highlightRedesMuyRuralesDeclared}
        redesMuyRuralesDeclaredIds={activeRmrDeclaredIds}
        onlyUnicoBackhaulDeclared={onlyUnicoBackhaulDeclared}
        onOnlyUnicoBackhaulDeclaredChange={setOnlyUnicoBackhaulDeclared}
        backhaulDeclaredCount={backhaulDeclaredInBaseCount}
        backhaulStatus={backhaulStatus}
        highlightUnicoBackhaul={highlightUnicoBackhaul}
        backhaulDeclaredIds={activeBackhaulDeclaredIds}
        activeOperators={activeOperators}
        onToggleOperator={toggleOperator}
        onSelectAllOperators={selectAllOperators}
        onClearAllOperators={clearAllOperators}
        hasActiveFilters={hasActiveFilters}
        onResetFilters={resetAllFilters}
        onFlyTo={triggerFlyTo}
        onLocateAntennaByCode={handleLocateAntennaByCode}
        highlightedAntenna={highlightedAntenna}
        onClearHighlightedAntenna={clearHighlightedAntenna}
      />

      <div className="map-stage">
        {/* Botones flotantes inferiores izquierdos en escritorio: Filtros a la derecha de Secciones */}
        <div
          className={`desktop-floating-controls${sidebarCollapsed ? '' : ' is-sidebar-open'}`}
        >
          <button
            type="button"
            id="desktop-open-sections-btn"
            className="btn btn-secondary btn-sm desktop-sections-btn"
            onClick={() => setSectionsMenuOpen(true)}
            aria-expanded={sectionsMenuOpen}
            aria-controls="sections-drawer"
          >
            <LayoutGrid size={14} aria-hidden="true" />
            <span>Secciones</span>
          </button>

          {sidebarCollapsed && (
            <button
              type="button"
              id="sidebar-reopen-btn"
              className="btn btn-secondary btn-sm sidebar-reopen-btn"
              onClick={() => setSidebarCollapsed(false)}
            >
              <PanelLeftOpen size={14} aria-hidden="true" />
              <span>
                Filtros (
                <span className="mono">
                  {filteredAntenas.length.toLocaleString('es-ES')}
                </span>
                )
              </span>
            </button>
          )}
        </div>

        {/* Botones flotantes inferiores izquierdos en móvil: Filtros a la derecha de Secciones */}
        <div className="mobile-controls-bar">
          <button
            type="button"
            id="mobile-open-sections-btn"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setNovedadesCalendarOpen(false);
              setYearPopoverOpen(false);
              handleRegionModalOpenChange(false);
              setMobilePanelOpen(false);
              setSectionsMenuOpen(true);
            }}
            aria-expanded={sectionsMenuOpen}
            aria-controls="sections-drawer"
          >
            <LayoutGrid size={14} aria-hidden="true" />
            <span>Secciones</span>
          </button>

          <button
            type="button"
            id="mobile-open-filters-btn"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setSectionsMenuOpen(false);
              setMobilePanelOpen(true);
            }}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span>
              Filtros ·{' '}
              <span className="mono">
                {filteredAntenas.length.toLocaleString('es-ES')}
              </span>
            </span>
          </button>
        </div>

        {isLoading && !derived ? (
          <div className="state-center-box" style={{ height: '100%' }}>
            <div className="spinner-ring" aria-hidden="true" />
            <p style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
              Cargando censo nacional de antenas móviles…
            </p>
          </div>
        ) : (
          <AntenasMap
            antenas={filteredAntenas}
            selectedAntenna={liveSelectedAntenna}
            onSelectAntenna={setSelectedAntenna}
            styleId={styleId}
            onStyleChange={setStyleId}
            showGoogleTransit={showGoogleTransit}
            onToggleShowGoogleTransit={toggleShowGoogleTransit}
            googleDarkMode={googleDarkMode}
            onToggleGoogleDarkMode={toggleGoogleDarkMode}
            flyToTarget={flyToTarget}
            highlightedAntenna={highlightedAntenna}
            onTogglePermanentHighlight={togglePermanentHighlight}
            onClearHighlightedAntenna={clearHighlightedAntenna}
            bandCodeMasksById={effectiveDerived?.bandCodeMasksById}
            n78PlusAntennaIds={effectiveN78PlusAntennaIds}
            novedadBandMasksById={
              cemeteryMode ? undefined : activeScopedHighlightBandMaskById
            }
            futureBandMasksById={
              cemeteryMode ? undefined : activeYearFutureBandMaskById
            }
            newAntennaIds={
              cemeteryMode ? undefined : activeScopedNewAntennaIds
            }
            colocatedSiteIndex={effectiveDerived?.colocatedSiteIndex}
            cemeteryMode={cemeteryMode}
            onToggleCemeteryMode={toggleCemeteryMode}
            isUnicoDeclaredPending={isUnicoDeclaredPending}
            isRmrDeclaredPending={isRmrDeclaredPending}
            isBackhaulDeclaredPending={isBackhaulDeclaredPending}
            measurePoints={measurePoints}
            onMeasurePointsChange={(pts) => {
              setMeasurePoints(pts);
            }}
            measureModeActive={measureModeActive}
            onToggleMeasureMode={toggleMeasureMode}
            showBandsOnMap={showBandsOnMap}
            onToggleShowBandsOnMap={toggleShowBandsOnMap}
            clusteringLevel={clusteringLevel}
            onClusteringLevelChange={setClusteringLevel}
            carteles5gMode={carteles5gMode}
            onCarteles5gModeChange={setCarteles5gMode}
            microsMode={microsMode}
            onMicrosModeChange={setMicrosMode}
            unicoDeclaredById={phaseFilteredUnico.declaredRealAntennasById}
            highlightUnicoDeclared={highlightUnicoDeclared}
            onToggleHighlightUnicoDeclared={toggleHighlightUnicoDeclared}
            unicoProjects={phaseFilteredUnico.projects}
            unicoDeclaredMasks={phaseFilteredUnico.declaredMasks}
            activeUnicoFases={activeUnicoFases}
            onToggleUnicoFase={toggleUnicoFase}
            showUnicoProjects={showUnicoProjects}
            onToggleShowUnicoProjects={toggleShowUnicoProjects}
            showUnicoMissingProjects={showUnicoMissingProjects}
            onToggleShowUnicoMissingProjects={toggleShowUnicoMissingProjects}
            unicoProjectOperators={unicoProjectOperators}
            onUnicoProjectOperatorsChange={setUnicoProjectOperators}
            onFocusUnicoMatchedAntenna={(antennaId) => {
              const found = derived?.byId.get(antennaId);
              if (!found) return;
              if (cemeteryMode) {
                setCemeteryMode(false);
              }
              relaxSubsidyFiltersForAntenna(found.id);
              const keepNovedades =
                onlyNovedades && antennaMatchesActiveNovedades(found);
              if (onlyNovedades && !keepNovedades) {
                setOnlyNovedades(false);
              }
              const keepYear =
                declarationYearRange !== null &&
                antennaMatchesActiveYearRange(found, keepNovedades);
              const clearedYear = declarationYearRange !== null && !keepYear;
              if (clearedYear) {
                setDeclarationYearRange(null);
              }
              const hasLoadedScope =
                (keepNovedades && novedadesMatchIndex !== null) ||
                (keepYear && yearMatchIndex !== null);
              focusAntennaOnMap(
                found,
                derived?.microIds.has(found.id),
                n78PlusAntennaIds.has(found.id),
                {
                  ignoreDeclarationYearRange: clearedYear,
                  skipBandsCheck: hasLoadedScope,
                },
              );
            }}
            rmrDeclaredById={rmrDeclaredRealAntennasById}
            highlightRmrDeclared={highlightRedesMuyRuralesDeclared}
            onToggleHighlightRmrDeclared={
              toggleHighlightRedesMuyRuralesDeclared
            }
            rmrProjects={rmrDataset?.antenas}
            rmrDeclaredMasks={rmrDeclaredMasks}
            showRmrProjects={showRedesMuyRuralesProjects}
            onToggleShowRmrProjects={toggleShowRedesMuyRuralesProjects}
            showRmrMissingProjects={showRedesMuyRuralesMissingProjects}
            onToggleShowRmrMissingProjects={
              toggleShowRedesMuyRuralesMissingProjects
            }
            rmrProjectOperators={rmrProjectOperators}
            onRmrProjectOperatorsChange={setRmrProjectOperators}
            onFocusRmrMatchedAntenna={(antennaId) => {
              const found = derived?.byId.get(antennaId);
              if (!found) return;
              if (cemeteryMode) {
                setCemeteryMode(false);
              }
              relaxSubsidyFiltersForAntenna(found.id);
              const keepNovedades =
                onlyNovedades && antennaMatchesActiveNovedades(found);
              if (onlyNovedades && !keepNovedades) {
                setOnlyNovedades(false);
              }
              const keepYear =
                declarationYearRange !== null &&
                antennaMatchesActiveYearRange(found, keepNovedades);
              const clearedYear = declarationYearRange !== null && !keepYear;
              if (clearedYear) {
                setDeclarationYearRange(null);
              }
              const hasLoadedScope =
                (keepNovedades && novedadesMatchIndex !== null) ||
                (keepYear && yearMatchIndex !== null);
              focusAntennaOnMap(
                found,
                derived?.microIds.has(found.id),
                n78PlusAntennaIds.has(found.id),
                {
                  ignoreDeclarationYearRange: clearedYear,
                  skipBandsCheck: hasLoadedScope,
                },
              );
            }}
            backhaulDeclaredById={backhaulDeclaredRealAntennasById}
            highlightUnicoBackhaul={highlightUnicoBackhaul}
            onToggleHighlightUnicoBackhaul={toggleHighlightUnicoBackhaul}
            backhaulProjects={backhaulDataset?.antenas}
            backhaulDeclaredProjectIds={backhaulDeclaredProjectIds}
            backhaulMatchedAntennaIdByProjectId={
              backhaulMatchedAntennaIdByProjectId
            }
            backhaulProjectsGeoJson={backhaulProjectsGeoJson}
            showUnicoBackhaulProjects={showUnicoBackhaulProjects}
            onToggleShowUnicoBackhaulProjects={toggleShowUnicoBackhaulProjects}
            showUnicoBackhaulMissingProjects={showUnicoBackhaulMissingProjects}
            onToggleShowUnicoBackhaulMissingProjects={
              toggleShowUnicoBackhaulMissingProjects
            }
            backhaulProjectOperators={backhaulProjectOperators}
            onBackhaulProjectOperatorsChange={setBackhaulProjectOperators}
            onFocusBackhaulMatchedAntenna={handleFocusBackhaulMatchedAntenna}
          />
        )}
      </div>

      <AntennaInfoCard
        antenna={liveSelectedAntenna}
        allAntenas={effectiveDerived?.dataset.antenas}
        colocatedSiteIndex={effectiveDerived?.colocatedSiteIndex}
        antenasUpdatedAt={derived?.dataset.updatedAt}
        novedades={novedadesDataset?.novedades}
        eliminaciones={eliminacionesDataset?.eliminaciones}
        unicoDeclaredById={
          cemeteryMode ? undefined : declaredRealAntennasById
        }
        rmrDeclaredById={
          cemeteryMode ? undefined : rmrDeclaredRealAntennasById
        }
        backhaulDeclaredById={
          cemeteryMode ? undefined : backhaulDeclaredRealAntennasById
        }
        highlightedAntenna={highlightedAntenna}
        isMobileView={isMobileView}
        onClose={handleCloseAntennaCard}
        onTogglePermanentHighlight={togglePermanentHighlight}
      />
    </main>
  );
}
