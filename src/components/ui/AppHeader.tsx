import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from '@tanstack/react-router';
import {
  BarChart3,
  Download,
  LayoutGrid,
  Map as MapIcon,
  Monitor,
  Moon,
  RadioTower,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { useAntenasData } from '../../hooks/useAntenasData';
import { CNMC_ANNUAL_QUERY_KEY } from '../../hooks/useCnmcData';
import {
  computeLatestScanEliminacionesCounts,
  useEliminacionesData,
} from '../../hooks/useEliminacionesData';
import {
  computeLatestScanNovedadesCounts,
  useNovedadesData,
} from '../../hooks/useNovedadesData';
import { usePwaInstall } from '../../hooks/usePwaInstall';
import { formatUnicoInt, useUnico5gData } from '../../hooks/useUnico5gData';
import { useWorkspace } from '../../hooks/useWorkspace';
import type { CnmcDatasetPayload } from '../../types/cnmc';
import { readCnmcCachedPeriodSummary } from '../../utils/cnmcApi';
import {
  formatDateTimeEs,
  formatRelativeDateEs,
} from '../../utils/export';

export function AppHeader() {
  const queryClient = useQueryClient();
  const { derived, isLoading } = useAntenasData();
  const { data: novedadesData } = useNovedadesData();
  const { data: eliminacionesData } = useEliminacionesData();
  const { dataset: unicoDataset } = useUnico5gData();
  const {
    theme,
    toggleTheme,
    isMobileView,
    toggleViewMode,
    sectionsMenuOpen,
    setSectionsMenuOpen,
  } = useWorkspace();
  const { isStandalone, canPromptInstall, installPlatform, promptInstall } =
    usePwaInstall();
  const [showInstallHelp, setShowInstallHelp] = useState(false);

  const pathname = useLocation({ select: (loc) => loc.pathname });
  const isMapRoute = pathname === '/' || pathname === '';

  const handleInstallClick = async () => {
    const outcome = await promptInstall();
    if (outcome === 'manual') {
      setShowInstallHelp((prev) => !prev);
    } else if (outcome === 'accepted') {
      setShowInstallHelp(false);
    }
  };

  useEffect(() => {
    if (!sectionsMenuOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSectionsMenuOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [sectionsMenuOpen, setSectionsMenuOpen]);

  const totalFormatted = derived
    ? derived.dataset.total.toLocaleString('es-ES')
    : null;
  const latestNovedadesCounts = computeLatestScanNovedadesCounts(novedadesData);
  const novedadesCount = latestNovedadesCounts.total;
  const latestEliminacionesCounts =
    computeLatestScanEliminacionesCounts(eliminacionesData);
  const eliminacionesCount = latestEliminacionesCounts.total;
  const unicoCount = unicoDataset?.total ?? 0;
  const cachedCnmcQuery = queryClient.getQueryData<CnmcDatasetPayload>(
    CNMC_ANNUAL_QUERY_KEY,
  );
  const cnmcCachedSummary = cachedCnmcQuery
    ? null
    : readCnmcCachedPeriodSummary();
  const cnmcLatestYear = cachedCnmcQuery
    ? cachedCnmcQuery.records.reduce(
        (acc, rec) => (rec.anno > acc ? rec.anno : acc),
        0,
      )
    : (cnmcCachedSummary?.maxYear ?? 0);
  const cnmcBadgeLabel = cnmcLatestYear > 0 ? String(cnmcLatestYear) : 'API';
  const relativeDate = derived
    ? formatRelativeDateEs(derived.dataset.updatedAt)
    : '';
  const exactDate = derived
    ? formatDateTimeEs(derived.dataset.updatedAt)
    : '';

  return (
    <>
      {!isMapRoute && (
        <button
          type="button"
          id="page-open-sections-btn"
          className="btn btn-secondary btn-sm page-floating-sections-btn"
          onClick={() => setSectionsMenuOpen(true)}
          aria-expanded={sectionsMenuOpen}
          aria-controls="sections-drawer"
        >
          <LayoutGrid size={14} aria-hidden="true" />
          <span>Secciones</span>
        </button>
      )}

      {sectionsMenuOpen && (
        <div
          className="sections-backdrop"
          onClick={() => setSectionsMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        id="sections-drawer"
        className={`sections-drawer ${sectionsMenuOpen ? 'is-open' : ''}`}
        aria-label="Menú de secciones y apariencia"
        aria-hidden={!sectionsMenuOpen}
      >
        <div className="sidebar-header">
          <div className="sidebar-header-stats">
            <span className="sidebar-header-title">Secciones</span>
            <span className="sidebar-header-sub">
              Navegación y apariencia · Redes Moviles España
            </span>
          </div>
        </div>

        <div className="sidebar-scroll">
          <section className="panel-section">
            <div className="field-label">
              <span>Navegación principal</span>
            </div>

            <nav className="sections-nav-list" aria-label="Navegación principal">
              <Link
                to="/"
                activeOptions={{ exact: true }}
                id="nav-tab-mapa"
                className="sections-nav-item"
                onClick={() => setSectionsMenuOpen(false)}
              >
                <span className="sections-nav-icon" aria-hidden="true">
                  <MapIcon size={17} />
                </span>
                <span className="sections-nav-copy">
                  <span className="sections-nav-title">Mapa Interactivo</span>
                  <span className="sections-nav-sub">
                    Cartografía de estaciones, bandas y filtros
                  </span>
                </span>
              </Link>

              <Link
                to="/novedades"
                id="nav-tab-novedades"
                className="sections-nav-item"
                onClick={() => setSectionsMenuOpen(false)}
              >
                <span className="sections-nav-icon" aria-hidden="true">
                  <Sparkles size={17} />
                </span>
                <span className="sections-nav-copy">
                  <span className="sections-nav-title-row">
                    <span className="sections-nav-title">Novedades</span>
                    {novedadesCount > 0 && (
                      <span
                        className="nav-tab-badge mono"
                        title={`${novedadesCount.toLocaleString('es-ES')} novedades respecto al escaneo anterior`}
                      >
                        {novedadesCount.toLocaleString('es-ES')}
                      </span>
                    )}
                  </span>
                  <span className="sections-nav-sub">
                    Altas diarias de antenas y nuevas frecuencias
                  </span>
                </span>
              </Link>

              <Link
                to="/eliminaciones"
                id="nav-tab-eliminaciones"
                className="sections-nav-item"
                onClick={() => setSectionsMenuOpen(false)}
              >
                <span className="sections-nav-icon" aria-hidden="true">
                  <Trash2 size={17} />
                </span>
                <span className="sections-nav-copy">
                  <span className="sections-nav-title-row">
                    <span className="sections-nav-title">Eliminaciones</span>
                    {eliminacionesCount > 0 && (
                      <span
                        className="nav-tab-badge is-eliminaciones mono"
                        title={`${eliminacionesCount.toLocaleString('es-ES')} eliminaciones detectadas en el último escaneo`}
                      >
                        {eliminacionesCount.toLocaleString('es-ES')}
                      </span>
                    )}
                  </span>
                  <span className="sections-nav-sub">
                    Bajas de antenas y frecuencias retiradas en MINETUR
                  </span>
                </span>
              </Link>

              <Link
                to="/unico-5g"
                id="nav-tab-unico-5g"
                className="sections-nav-item"
                onClick={() => setSectionsMenuOpen(false)}
              >
                <span className="sections-nav-icon" aria-hidden="true">
                  <RadioTower size={17} />
                </span>
                <span className="sections-nav-copy">
                  <span className="sections-nav-title-row">
                    <span className="sections-nav-title">UNICO 5G</span>
                    {unicoCount > 0 && (
                      <span
                        className="nav-tab-badge mono"
                        title={`${formatUnicoInt(unicoCount)} antenas subvencionadas en Fase 1 y Fase 2`}
                      >
                        {formatUnicoInt(unicoCount)}
                      </span>
                    )}
                  </span>
                  <span className="sections-nav-sub">
                    Antenas subvencionadas · Fase 1 y Fase 2
                  </span>
                </span>
              </Link>

              <Link
                to="/cnmc"
                id="nav-tab-cnmc"
                className="sections-nav-item"
                onClick={() => setSectionsMenuOpen(false)}
              >
                <span className="sections-nav-icon" aria-hidden="true">
                  <BarChart3 size={17} />
                </span>
                <span className="sections-nav-copy">
                  <span className="sections-nav-title-row">
                    <span className="sections-nav-title">CNMC</span>
                    <span
                      className="nav-tab-badge mono"
                      title={
                        cnmcLatestYear > 0
                          ? `Datos anuales CNMC hasta ${cnmcLatestYear}`
                          : 'Datos anuales CNMC en directo desde la API CKAN'
                      }
                    >
                      {cnmcBadgeLabel}
                    </span>
                  </span>
                  <span className="sections-nav-sub">
                    Telecomunicaciones anual · API oficial en directo
                  </span>
                </span>
              </Link>
            </nav>
          </section>

          <section className="panel-section">
            <div className="field-label">
              <span>Apariencia</span>
            </div>

            <div className="sections-appearance-row">
              <button
                type="button"
                id="theme-toggle-btn"
                role="switch"
                aria-checked={theme === 'dark'}
                aria-label={
                  theme === 'dark'
                    ? 'Cambiar a modo claro'
                    : 'Cambiar a modo oscuro'
                }
                title={
                  theme === 'dark'
                    ? 'Modo oscuro activo · Pulsa para cambiar a modo claro'
                    : 'Modo claro activo · Pulsa para cambiar a modo oscuro'
                }
                className={`sections-theme-toggle sections-appearance-toggle${theme === 'dark' ? ' is-active' : ''}`}
                onClick={toggleTheme}
              >
                <span className="sections-appearance-head">
                  <span className="sections-nav-icon" aria-hidden="true">
                    {theme === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
                  </span>
                  <span
                    className={`sections-switch-pill ${theme === 'dark' ? 'is-on' : ''}`}
                    aria-hidden="true"
                  >
                    <span className="sections-switch-thumb" />
                  </span>
                </span>
                <span className="sections-nav-copy">
                  <span className="sections-nav-title">Modo oscuro</span>
                  <span className="sections-nav-sub">
                    {theme === 'dark' ? 'Oscuro activo' : 'Modo claro'}
                  </span>
                </span>
              </button>

              <button
                type="button"
                id="view-mode-toggle-btn"
                role="switch"
                aria-checked={isMobileView}
                aria-label={
                  isMobileView
                    ? 'Cambiar a versión de ordenador de sobremesa'
                    : 'Cambiar a versión móvil'
                }
                title={
                  isMobileView
                    ? 'Versión móvil activa · Pulsa para cambiar a ordenador de sobremesa'
                    : 'Ordenador de sobremesa activo · Pulsa para cambiar a versión móvil'
                }
                className={`sections-theme-toggle sections-appearance-toggle${isMobileView ? ' is-active' : ''}`}
                onClick={toggleViewMode}
              >
                <span className="sections-appearance-head">
                  <span className="sections-nav-icon" aria-hidden="true">
                    {isMobileView ? (
                      <Smartphone size={16} />
                    ) : (
                      <Monitor size={16} />
                    )}
                  </span>
                  <span
                    className={`sections-switch-pill ${isMobileView ? 'is-on' : ''}`}
                    aria-hidden="true"
                  >
                    <span className="sections-switch-thumb" />
                  </span>
                </span>
                <span className="sections-nav-copy">
                  <span className="sections-nav-title">Versión móvil</span>
                  <span className="sections-nav-sub">
                    {isMobileView ? 'Móvil activo' : 'Modo sobremesa'}
                  </span>
                </span>
              </button>
            </div>
          </section>

          {!isStandalone && (
            <section className="panel-section">
              <div className="field-label">
                <span>Aplicación móvil</span>
              </div>

              <button
                type="button"
                id="pwa-install-btn"
                className="sections-theme-toggle sections-pwa-install-btn"
                aria-expanded={canPromptInstall ? undefined : showInstallHelp}
                onClick={() => void handleInstallClick()}
              >
                <span className="sections-theme-left">
                  <span className="sections-nav-icon" aria-hidden="true">
                    {canPromptInstall ? (
                      <Download size={17} />
                    ) : (
                      <Smartphone size={17} />
                    )}
                  </span>
                  <span className="sections-nav-copy">
                    <span className="sections-nav-title">
                      Instalar aplicación
                    </span>
                    <span className="sections-nav-sub">
                      {canPromptInstall
                        ? 'Acceso directo en Android a pantalla completa'
                        : 'Abrir como app sin barra de navegación'}
                    </span>
                  </span>
                </span>
                <span className="sections-pwa-pill" aria-hidden="true">
                  App
                </span>
              </button>

              {showInstallHelp && (
                <p id="pwa-install-help" className="sections-pwa-help-note">
                  {installPlatform === 'ios'
                    ? 'En Safari pulsa el icono Compartir y selecciona «Añadir a pantalla de inicio» para abrir Redes Moviles España a pantalla completa sin barra de navegación.'
                    : 'En Android (Chrome, Brave o Edge), toca el menú ⋮ del navegador y pulsa «Instalar aplicación» o «Añadir a pantalla de inicio» para instalarla sin barra de navegación.'}
                </p>
              )}
            </section>
          )}

          <section className="panel-section">
            <div className="field-label">
              <span>Estado del censo oficial</span>
            </div>

            <div
              className="dataset-live-badge sections-dataset-badge"
              title={
                exactDate
                  ? `Última sincronización oficial: ${exactDate}`
                  : 'Cargando censo oficial de estaciones...'
              }
            >
              <span className="dataset-live-dot" aria-hidden="true" />
              {isLoading || !totalFormatted ? (
                <span className="dataset-live-date">Sincronizando censo…</span>
              ) : (
                <div className="sections-dataset-copy">
                  <span className="dataset-live-count">
                    {totalFormatted}{' '}
                    {derived?.dataset.total === 1
                      ? 'estación registrada'
                      : 'estaciones registradas'}
                  </span>
                  {relativeDate && (
                    <span className="dataset-live-date">
                      {relativeDate}
                      {exactDate ? ` · ${exactDate}` : ''}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="sections-close-row">
              <button
                type="button"
                id="sections-drawer-close-btn"
                className="filter-close-btn"
                aria-label="Cerrar menú de secciones"
                title="Cerrar menú de secciones"
                onClick={() => setSectionsMenuOpen(false)}
              >
                <X size={16} strokeWidth={2.25} aria-hidden="true" />
              </button>
            </div>
          </section>
        </div>
      </aside>
    </>
  );
}
