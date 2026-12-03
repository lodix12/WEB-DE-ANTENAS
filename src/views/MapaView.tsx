import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearch } from '@tanstack/react-router';
import {
  LayoutGrid,
  PanelLeftOpen,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { AntenasMap } from '../components/map/AntenasMap';
import { FilterPanel } from '../components/ui/FilterPanel';
import { StationDetailDrawer } from '../components/ui/StationDetailDrawer';
import {
  getComunidadAutonomaByProvince,
  inferOperatorKeyFromAntennaId,
  matchesAntennaBandsFilter,
  resolveLiveSelectedAntenna,
  useAntenasData,
  useFilteredAntenas,
  useMapFilterFacetCounts,
} from '../hooks/useAntenasData';
import { useNovedadesData } from '../hooks/useNovedadesData';
import { useUnico5gData } from '../hooks/useUnico5gData';
import { useWorkspace } from '../hooks/useWorkspace';
import type { AntennaRecord } from '../types/antena';
import { CODE_HIGHLIGHT_DURATION_MS } from '../types/map';
import {
  buildNovedadesMapMatchIndex,
  collectAvailableNovedadesDates,
  getDefaultNovedadesDateRange,
  type NovedadesDateRange,
} from '../utils/novedadesMapFilter';
import {
  buildSelectedRfBandsMask,
  isCartel5gAntenna,
  matchesRfBandMask,
} from '../utils/rfBands';

export function MapaView() {
  const { derived, isLoading, isError, error, refetch } = useAntenasData();
  const {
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
    sectionsMenuOpen,
    setSectionsMenuOpen,
    isMobileView,
    focusAntennaOnMap,
  } = useWorkspace();

  const unicoEnabled =
    onlyUnicoDeclared ||
    highlightUnicoDeclared ||
    showUnicoProjects ||
    selectedAntenna !== null;

  const {
    dataset: unicoDataset,
    declaredMasks: unicoDeclaredMasks,
    declaredRealAntennasById,
    isLoading: isUnicoLoading,
    isError: isUnicoError,
  } = useUnico5gData({ enabled: unicoEnabled });

  const searchParams = useSearch({ from: '/' });
  const appliedGidRef = useRef<string | null>(null);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [novedadesCalendarOpen, setNovedadesCalendarOpen] = useState(false);
  const effectiveMobilePanelOpen = isMobileView && mobilePanelOpen;

  const novedadesEnabled = onlyNovedades || novedadesCalendarOpen;
  const {
    data: novedadesDataset,
    isLoading: isNovedadesLoading,
    isError: isNovedadesError,
  } = useNovedadesData({ enabled: novedadesEnabled });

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
      ? novedadesMatchIndex.matchedAntennaIds
      : undefined;
  const activeNovedadBandMaskById =
    onlyNovedades && novedadesMatchIndex
      ? novedadesMatchIndex.novedadBandMaskByAntennaId
      : undefined;

  const handleApplyNovedadesDateRange = useCallback(
    (range: NovedadesDateRange | null) => {
      setNovedadesDateRange(range);
      setOnlyNovedades(true);
      setNovedadesCalendarOpen(false);
    },
    [setNovedadesDateRange, setOnlyNovedades],
  );

  const antennaMatchesActiveNovedades = useCallback(
    (antenna: AntennaRecord): boolean => {
      if (!onlyNovedades) return true;
      if (!novedadesMatchIndex) return true;
      if (!novedadesMatchIndex.matchedAntennaIds.has(antenna.id)) {
        return false;
      }
      if (selectedBands.length === 0) return true;
      const selectedMask = buildSelectedRfBandsMask(selectedBands);
      const novMask =
        novedadesMatchIndex.novedadBandMaskByAntennaId.get(antenna.id) ?? 0;
      return matchesRfBandMask(
        novMask,
        selectedMask,
        exclusiveBands,
        excludeBands,
      );
    },
    [
      onlyNovedades,
      novedadesMatchIndex,
      selectedBands,
      exclusiveBands,
      excludeBands,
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
      if (event.key === 'Escape') {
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
      if (
        selectedComunidad &&
        getComunidadAutonomaByProvince(found.prov) !== selectedComunidad
      ) {
        setSelectedComunidad('');
      }
      if (selectedProvince && selectedProvince !== found.prov) {
        setSelectedProvince('');
      }
      if (onlyNovedades && !antennaMatchesActiveNovedades(found)) {
        setOnlyNovedades(false);
      }
      const foundIsCartel5g = isCartel5gAntenna(found);
      if (
        (carteles5gMode === 'hide' && foundIsCartel5g) ||
        (carteles5gMode === 'exclusive' && !foundIsCartel5g)
      ) {
        setCarteles5gMode('show');
      }
      if (
        selectedBands.length > 0 &&
        !matchesAntennaBandsFilter(
          found,
          selectedBands,
          exclusiveBands,
          excludeBands,
        )
      ) {
        clearBands();
        setExclusiveBands(false);
        setExcludeBands(false);
      }
      if (
        onlyUnicoDeclared &&
        unicoDataset &&
        !declaredRealAntennasById.has(found.id)
      ) {
        setOnlyUnicoDeclared(false);
      }
      if (searchQuery.trim().length > 0) {
        setSearchQuery('');
      }
      focusAntennaOnMap(found);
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
    selectedComunidad,
    selectedProvince,
    selectedBands,
    exclusiveBands,
    excludeBands,
    onlyNovedades,
    antennaMatchesActiveNovedades,
    setOnlyNovedades,
    carteles5gMode,
    setCarteles5gMode,
    onlyUnicoDeclared,
    unicoDataset,
    declaredRealAntennasById,
    searchQuery,
    setSelectedComunidad,
    setSelectedProvince,
    clearBands,
    setExclusiveBands,
    setExcludeBands,
    setOnlyUnicoDeclared,
    setSearchQuery,
    focusAntennaOnMap,
    triggerFlyTo,
  ]);

  const baseFilteredAntenas = useFilteredAntenas({
    derived,
    searchQuery,
    selectedComunidad,
    selectedProvince,
    activeOperators,
    selectedBands,
    exclusiveBands,
    excludeBands,
    onlyNovedades,
    novedadesMatchedIds: activeNovedadesMatchedIds,
    novedadBandMaskById: activeNovedadBandMaskById,
    carteles5gMode,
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

  const { filteredAntenas, unicoDeclaredInBaseCount } = useMemo(() => {
    if (!unicoDataset && isUnicoAwaitingData) {
      return {
        filteredAntenas: baseFilteredAntenas,
        unicoDeclaredInBaseCount: 0,
      };
    }

    if (declaredRealAntennasById.size === 0) {
      return {
        filteredAntenas: onlyUnicoDeclared ? [] : baseFilteredAntenas,
        unicoDeclaredInBaseCount: 0,
      };
    }

    let declaredCount = 0;
    if (!onlyUnicoDeclared) {
      for (let i = 0; i < baseFilteredAntenas.length; i++) {
        if (declaredRealAntennasById.has(baseFilteredAntenas[i].id)) {
          declaredCount += 1;
        }
      }
      return {
        filteredAntenas: baseFilteredAntenas,
        unicoDeclaredInBaseCount: declaredCount,
      };
    }

    const onlyDeclared = baseFilteredAntenas.filter((ant) =>
      declaredRealAntennasById.has(ant.id),
    );
    return {
      filteredAntenas: onlyDeclared,
      unicoDeclaredInBaseCount: onlyDeclared.length,
    };
  }, [
    baseFilteredAntenas,
    declaredRealAntennasById,
    isUnicoAwaitingData,
    onlyUnicoDeclared,
    unicoDataset,
  ]);

  const activeUnicoDeclaredIds =
    onlyUnicoDeclared && (unicoDataset || !isUnicoAwaitingData)
      ? declaredRealAntennasById
      : undefined;

  const facetCounts = useMapFilterFacetCounts({
    derived,
    searchQuery,
    selectedComunidad,
    selectedProvince,
    activeOperators,
    selectedBands,
    exclusiveBands,
    excludeBands,
    onlyNovedades,
    novedadesMatchedIds: activeNovedadesMatchedIds,
    novedadBandMaskById: activeNovedadBandMaskById,
    carteles5gMode,
    onlyUnicoDeclared,
    unicoDeclaredIds: activeUnicoDeclaredIds,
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
          selectedComunidad &&
          getComunidadAutonomaByProvince(antenna.prov) !== selectedComunidad
        ) {
          setSelectedComunidad('');
        }
        if (selectedProvince && selectedProvince !== antenna.prov) {
          setSelectedProvince('');
        }
        if (onlyNovedades && !antennaMatchesActiveNovedades(antenna)) {
          setOnlyNovedades(false);
        }
        const antennaIsCartel5g = isCartel5gAntenna(antenna);
        if (
          (carteles5gMode === 'hide' && antennaIsCartel5g) ||
          (carteles5gMode === 'exclusive' && !antennaIsCartel5g)
        ) {
          setCarteles5gMode('show');
        }
        if (
          selectedBands.length > 0 &&
          !matchesAntennaBandsFilter(
            antenna,
            selectedBands,
            exclusiveBands,
            excludeBands,
          )
        ) {
          clearBands();
          setExclusiveBands(false);
          setExcludeBands(false);
        }
        if (
          onlyUnicoDeclared &&
          unicoDataset &&
          !declaredRealAntennasById.has(antenna.id)
        ) {
          setOnlyUnicoDeclared(false);
        }
        if (searchQuery.trim().length > 0) {
          setSearchQuery('');
        }
      }

      highlightAntennaTimed(antenna, matchedCode, CODE_HIGHLIGHT_DURATION_MS);
      triggerFlyTo(antenna.lat, antenna.lon, 16);
    },
    [
      filteredAntenas,
      activeOperators,
      toggleOperator,
      selectedComunidad,
      setSelectedComunidad,
      selectedProvince,
      setSelectedProvince,
      onlyNovedades,
      antennaMatchesActiveNovedades,
      setOnlyNovedades,
      carteles5gMode,
      setCarteles5gMode,
      selectedBands,
      exclusiveBands,
      excludeBands,
      clearBands,
      setExclusiveBands,
      setExcludeBands,
      onlyUnicoDeclared,
      unicoDataset,
      declaredRealAntennasById,
      setOnlyUnicoDeclared,
      searchQuery,
      setSearchQuery,
      highlightAntennaTimed,
      triggerFlyTo,
    ],
  );

  const liveSelectedAntenna = useMemo(
    () => resolveLiveSelectedAntenna(selectedAntenna, derived),
    [selectedAntenna, derived],
  );

  useEffect(() => {
    if (selectedAntenna && derived && !liveSelectedAntenna) {
      setSelectedAntenna(null);
    }
  }, [selectedAntenna, derived, liveSelectedAntenna, setSelectedAntenna]);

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
            setMobilePanelOpen(false);
          }}
          aria-hidden="true"
        />
      )}

      <FilterPanel
        derived={derived}
        filteredAntenas={filteredAntenas}
        facetCounts={facetCounts}
        collapsed={sidebarCollapsed}
        mobileOpen={effectiveMobilePanelOpen}
        isMobileView={isMobileView}
        onCollapseDesktop={() => {
          setNovedadesCalendarOpen(false);
          setSidebarCollapsed(true);
        }}
        onCloseMobile={() => {
          setNovedadesCalendarOpen(false);
          setMobilePanelOpen(false);
        }}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        selectedComunidad={selectedComunidad}
        onComunidadChange={setSelectedComunidad}
        selectedProvince={selectedProvince}
        onProvinceChange={setSelectedProvince}
        selectedBands={selectedBands}
        onToggleBand={toggleBand}
        onClearBands={clearBands}
        exclusiveBands={exclusiveBands}
        onExclusiveBandsChange={setExclusiveBands}
        excludeBands={excludeBands}
        onExcludeBandsChange={setExcludeBands}
        onlyNovedades={onlyNovedades}
        onOnlyNovedadesChange={setOnlyNovedades}
        novedadesDateRange={novedadesDateRange}
        onApplyNovedadesDateRange={handleApplyNovedadesDateRange}
        novedadesCalendarOpen={novedadesCalendarOpen}
        onNovedadesCalendarOpenChange={setNovedadesCalendarOpen}
        availableNovedadesDates={availableNovedadesDates}
        novedadesStatus={novedadesStatus}
        novedadesMatchedIds={activeNovedadesMatchedIds}
        novedadBandMaskById={activeNovedadBandMaskById}
        carteles5gMode={carteles5gMode}
        onlyUnicoDeclared={onlyUnicoDeclared}
        onOnlyUnicoDeclaredChange={setOnlyUnicoDeclared}
        unicoDeclaredCount={unicoDeclaredInBaseCount}
        unicoStatus={unicoStatus}
        highlightUnicoDeclared={highlightUnicoDeclared}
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
            flyToTarget={flyToTarget}
            highlightedAntenna={highlightedAntenna}
            onTogglePermanentHighlight={togglePermanentHighlight}
            onClearHighlightedAntenna={clearHighlightedAntenna}
            bandCodeMasksById={derived?.bandCodeMasksById}
            novedadBandMasksById={activeNovedadBandMaskById}
            colocatedSiteIndex={derived?.colocatedSiteIndex}
            isUnicoDeclaredPending={isUnicoDeclaredPending}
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
            unicoDeclaredById={declaredRealAntennasById}
            highlightUnicoDeclared={highlightUnicoDeclared}
            onToggleHighlightUnicoDeclared={toggleHighlightUnicoDeclared}
            unicoProjects={unicoDataset?.antenas}
            unicoDeclaredMasks={unicoDeclaredMasks}
            showUnicoProjects={showUnicoProjects}
            onToggleShowUnicoProjects={toggleShowUnicoProjects}
            onFocusUnicoMatchedAntenna={(antennaId) => {
              const found = derived?.byId.get(antennaId);
              if (!found) return;
              if (onlyUnicoDeclared && !declaredRealAntennasById.has(found.id)) {
                setOnlyUnicoDeclared(false);
              }
              if (onlyNovedades && !antennaMatchesActiveNovedades(found)) {
                setOnlyNovedades(false);
              }
              focusAntennaOnMap(found);
            }}
          />
        )}
      </div>

      <StationDetailDrawer
        antenna={liveSelectedAntenna}
        allAntenas={derived?.dataset.antenas ?? []}
        unicoDeclaredById={declaredRealAntennasById}
        onClose={() => setSelectedAntenna(null)}
        onSelectAntenna={(ant) => {
          if (onlyUnicoDeclared && !declaredRealAntennasById.has(ant.id)) {
            setOnlyUnicoDeclared(false);
          }
          if (onlyNovedades && !antennaMatchesActiveNovedades(ant)) {
            setOnlyNovedades(false);
          }
          focusAntennaOnMap(ant);
        }}
      />
    </main>
  );
}
