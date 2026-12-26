import { useEffect, useState } from 'react';
import { Link, useLocation } from '@tanstack/react-router';
import {
  BarChart3,
  Download,
  Landmark,
  LayoutGrid,
  Map as MapIcon,
  MapPin,
  Monitor,
  Moon,
  Radio,
  RadioTower,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  TreeDeciduous,
  X,
} from 'lucide-react';
import { EuFlagIcon, FiberBackhaulIcon, PrtrIcon } from '../map/MapLayerIcons';
import {
  resolveActiveScanLatestCount,
  useDatasetMeta,
  usePassiveQueryData,
} from '../../hooks/useDatasetMeta';
import { usePwaInstall } from '../../hooks/usePwaInstall';
import { useWorkspace } from '../../hooks/useWorkspace';
import type {
  AntenasDataset,
  EliminacionesDataset,
  NovedadesDataset,
  ScanStatusPayload,
} from '../../types/antena';
import type { RedesMuyRuralesDataset } from '../../types/redesMuyRurales5g';
import type { UnicoDataset } from '../../types/unico5g';
import type { UnicoBackhaulDataset } from '../../types/unicoBackhaul';
import {
  formatDateTimeEs,
  formatEsInt,
  formatRelativeDateEs,
} from '../../utils/formatters';

const ANTENAS_DATASET_QUERY_KEY = ['antenas-dataset'] as const;
const NOVEDADES_DATASET_QUERY_KEY = ['novedades-dataset'] as const;
const ELIMINACIONES_DATASET_QUERY_KEY = ['eliminaciones-dataset'] as const;
const UNICO_5G_DATASET_QUERY_KEY = ['unico-5g-dataset'] as const;
const RMR_5G_DATASET_QUERY_KEY = ['redes-muy-rurales-5g-dataset'] as const;
const UNICO_BACKHAUL_DATASET_QUERY_KEY = ['unico-backhaul'] as const;
const SCAN_STATUS_QUERY_KEY = ['scan-status'] as const;

export function AppHeader() {
  const { data: datasetMeta } = useDatasetMeta();
  const cachedAntenas = usePassiveQueryData<AntenasDataset>(
    ANTENAS_DATASET_QUERY_KEY,
  );
  const cachedNovedades = usePassiveQueryData<NovedadesDataset>(
    NOVEDADES_DATASET_QUERY_KEY,
  );
  const cachedEliminaciones = usePassiveQueryData<EliminacionesDataset>(
    ELIMINACIONES_DATASET_QUERY_KEY,
  );
  const cachedUnico = usePassiveQueryData<UnicoDataset>(
    UNICO_5G_DATASET_QUERY_KEY,
  );
  const cachedRmr = usePassiveQueryData<RedesMuyRuralesDataset>(
    RMR_5G_DATASET_QUERY_KEY,
  );
  const cachedBackhaul = usePassiveQueryData<UnicoBackhaulDataset>(
    UNICO_BACKHAUL_DATASET_QUERY_KEY,
  );
  const cachedScanStatus = usePassiveQueryData<ScanStatusPayload | null>(
    SCAN_STATUS_QUERY_KEY,
  );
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
  const [subsidiesSubmenuOpen, setSubsidiesSubmenuOpen] = useState(false);
  const [cnmcSubmenuOpen, setCnmcSubmenuOpen] = useState(false);
  const [prevSectionsMenuOpen, setPrevSectionsMenuOpen] =
    useState(sectionsMenuOpen);

  if (sectionsMenuOpen !== prevSectionsMenuOpen) {
    setPrevSectionsMenuOpen(sectionsMenuOpen);
    if (!sectionsMenuOpen) {
      setSubsidiesSubmenuOpen(false);
      setCnmcSubmenuOpen(false);
    }
  }

  const pathname = useLocation({ select: (loc) => loc.pathname });
  const isMapRoute = pathname === '/' || pathname === '';
  const isSubsidiesRoute =
    pathname === '/unico-5g' ||
    pathname === '/5g-redes-muy-rurales' ||
    pathname === '/unico-backhaul';
  const isCnmcRoute = pathname === '/cnmc' || pathname.startsWith('/cnmc/');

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

  const antenasTotal =
    cachedAntenas?.total ?? datasetMeta?.antenas.total ?? null;
  const antenasUpdatedAt =
    cachedAntenas?.updatedAt ?? datasetMeta?.antenas.updatedAt ?? '';
  const totalFormatted =
    antenasTotal !== null ? antenasTotal.toLocaleString('es-ES') : null;
  const novedadesCount = resolveActiveScanLatestCount(
    cachedNovedades,
    datasetMeta?.novedades.latestScanCount,
    'novedades',
    cachedScanStatus,
  );
  const eliminacionesCount = resolveActiveScanLatestCount(
    cachedEliminaciones,
    datasetMeta?.eliminaciones.latestScanCount,
    'eliminaciones',
    cachedScanStatus,
  );
  const unicoCount = cachedUnico?.total ?? datasetMeta?.unico5g.total ?? 0;
  const rmrCount =
    cachedRmr?.total ?? datasetMeta?.redesMuyRurales5g?.total ?? 0;
  const backhaulCount =
    cachedBackhaul?.total ?? datasetMeta?.unicoBackhaul?.total ?? 0;
  const relativeDate = antenasUpdatedAt
    ? formatRelativeDateEs(antenasUpdatedAt)
    : '';
  const exactDate = antenasUpdatedAt ? formatDateTimeEs(antenasUpdatedAt) : '';
  const noChangesCheckedDate = (() => {
    if (
      !antenasUpdatedAt ||
      !cachedScanStatus ||
      cachedScanStatus.state !== 'completed' ||
      cachedScanStatus.noChanges !== true
    ) {
      return '';
    }
    const checkedRaw = cachedScanStatus.checkedAt ?? cachedScanStatus.updatedAt;
    if (!checkedRaw) return '';
    const checkedMs = Date.parse(checkedRaw);
    const antenasMs = Date.parse(antenasUpdatedAt);
    if (!Number.isFinite(checkedMs) || !Number.isFinite(antenasMs)) {
      return '';
    }
    if (checkedMs <= antenasMs) return '';
    return formatDateTimeEs(checkedRaw);
  })();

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
                  <MapIcon size={22} />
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
                  <Sparkles size={22} />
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
                  <Trash2 size={22} />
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

              <div className="sections-subsidies-group">
                <button
                  type="button"
                  id="nav-tab-grandes-subvenciones"
                  className={`sections-nav-item sections-nav-accordion-trigger${isSubsidiesRoute ? ' active' : ''}${subsidiesSubmenuOpen ? ' is-expanded' : ''}`}
                  aria-expanded={subsidiesSubmenuOpen}
                  aria-controls="nav-grandes-subvenciones-submenu"
                  onClick={() => setSubsidiesSubmenuOpen((prev) => !prev)}
                >
                  <span className="sections-nav-icon" aria-hidden="true">
                    <RadioTower size={22} />
                  </span>
                  <span className="sections-nav-copy">
                    <span className="sections-nav-title-row">
                      <span className="sections-nav-title-with-icon">
                        <EuFlagIcon className="sections-nav-eu-flag" />
                        <PrtrIcon className="sections-nav-prtr-icon" />
                        <span className="sections-nav-title">
                          Grandes Subvenciones
                        </span>
                        <EuFlagIcon className="sections-nav-eu-flag" />
                        <PrtrIcon className="sections-nav-prtr-icon" />
                      </span>
                    </span>
                  </span>
                </button>

                {subsidiesSubmenuOpen && (
                  <div
                    id="nav-grandes-subvenciones-submenu"
                    className="sections-subsidies-submenu"
                    role="group"
                    aria-label="Grandes Subvenciones"
                  >
                    <Link
                      to="/unico-5g"
                      id="nav-tab-unico-5g"
                      className="sections-nav-item sections-subsidies-subitem"
                      onClick={() => {
                        setSubsidiesSubmenuOpen(false);
                        setSectionsMenuOpen(false);
                      }}
                    >
                      <span className="sections-nav-icon" aria-hidden="true">
                        <RadioTower size={17} />
                      </span>
                      <span className="sections-nav-copy">
                        <span className="sections-nav-title-row">
                          <span className="sections-nav-title-with-icon">
                            <span className="sections-nav-title">UNICO 5G</span>
                            <EuFlagIcon className="sections-nav-eu-flag" />
                          </span>
                          {unicoCount > 0 && (
                            <span
                              className="nav-tab-badge mono"
                              title={`${formatEsInt(unicoCount)} antenas subvencionadas en Fase 1 y Fase 2`}
                            >
                              {formatEsInt(unicoCount)}
                            </span>
                          )}
                        </span>
                        <span className="sections-nav-sub">
                          Antenas subvencionadas · Fase 1 y Fase 2
                        </span>
                      </span>
                    </Link>

                    <Link
                      to="/5g-redes-muy-rurales"
                      id="nav-tab-redes-muy-rurales"
                      className="sections-nav-item sections-subsidies-subitem"
                      onClick={() => {
                        setSubsidiesSubmenuOpen(false);
                        setSectionsMenuOpen(false);
                      }}
                    >
                      <span className="sections-nav-icon" aria-hidden="true">
                        <TreeDeciduous size={17} />
                      </span>
                      <span className="sections-nav-copy">
                        <span className="sections-nav-title-row">
                          <span className="sections-nav-title-with-icon">
                            <span className="sections-nav-title">
                              5G Redes Muy Rurales
                            </span>
                            <PrtrIcon className="sections-nav-prtr-icon" />
                          </span>
                          {rmrCount > 0 && (
                            <span
                              className="nav-tab-badge mono"
                              title={`${formatEsInt(rmrCount)} antenas subvencionadas en 5G Redes Muy Rurales`}
                            >
                              {formatEsInt(rmrCount)}
                            </span>
                          )}
                        </span>
                        <span className="sections-nav-sub">
                          Antenas subvencionadas · Convocatoria definitiva
                        </span>
                      </span>
                    </Link>

                    <Link
                      to="/unico-backhaul"
                      id="nav-tab-unico-backhaul"
                      className="sections-nav-item sections-subsidies-subitem"
                      onClick={() => {
                        setSubsidiesSubmenuOpen(false);
                        setSectionsMenuOpen(false);
                      }}
                    >
                      <span className="sections-nav-icon" aria-hidden="true">
                        <FiberBackhaulIcon size={17} />
                      </span>
                      <span className="sections-nav-copy">
                        <span className="sections-nav-title-row">
                          <span className="sections-nav-title">
                            Unico Backhaul
                          </span>
                          {backhaulCount > 0 && (
                            <span
                              className="nav-tab-badge mono"
                              title={`${formatEsInt(backhaulCount)} emplazamientos de fibra subvencionados en la Convocatoria 2022`}
                            >
                              {formatEsInt(backhaulCount)}
                            </span>
                          )}
                        </span>
                        <span className="sections-nav-sub">
                          Emplazamientos de fibra · Convocatoria 2022
                        </span>
                      </span>
                    </Link>
                  </div>
                )}
              </div>

              <div className="sections-cnmc-group">
                <button
                  type="button"
                  id="nav-tab-cnmc"
                  className={`sections-nav-item sections-nav-accordion-trigger${isCnmcRoute ? ' active' : ''}${cnmcSubmenuOpen ? ' is-expanded' : ''}`}
                  aria-expanded={cnmcSubmenuOpen}
                  aria-controls="nav-cnmc-submenu"
                  onClick={() => setCnmcSubmenuOpen((prev) => !prev)}
                >
                  <span className="sections-nav-icon" aria-hidden="true">
                    <BarChart3 size={22} />
                  </span>
                  <span className="sections-nav-copy">
                    <span className="sections-nav-title-row">
                      <span className="sections-nav-title">CNMC</span>
                      <span className="sections-cnmc-title-end">
                        <span
                          className="nav-tab-badge mono"
                          title="Datos oficiales CNMC en directo desde la API CKAN"
                        >
                          API
                        </span>
                      </span>
                    </span>
                    <span className="sections-nav-sub">
                      Finanzas, 5G y datos provinciales · API
                    </span>
                  </span>
                </button>

                {cnmcSubmenuOpen && (
                  <div
                    id="nav-cnmc-submenu"
                    className="sections-cnmc-submenu"
                    role="group"
                    aria-label="Secciones de la CNMC"
                  >
                    <Link
                      to="/cnmc"
                      activeOptions={{ exact: true }}
                      id="nav-tab-cnmc-finanzas"
                      className="sections-nav-item sections-cnmc-subitem"
                      onClick={() => {
                        setCnmcSubmenuOpen(false);
                        setSectionsMenuOpen(false);
                      }}
                    >
                      <span className="sections-nav-icon" aria-hidden="true">
                        <Landmark size={17} />
                      </span>
                      <span className="sections-nav-copy">
                        <span className="sections-nav-title">Finanzas</span>
                        <span className="sections-nav-sub">
                          Ingresos, inversiones, gastos y empleo
                        </span>
                      </span>
                    </Link>

                    <Link
                      to="/cnmc/infraestructuras-5g"
                      id="nav-tab-cnmc-infra5g"
                      className="sections-nav-item sections-cnmc-subitem"
                      onClick={() => {
                        setCnmcSubmenuOpen(false);
                        setSectionsMenuOpen(false);
                      }}
                    >
                      <span className="sections-nav-icon" aria-hidden="true">
                        <Radio size={17} />
                      </span>
                      <span className="sections-nav-copy">
                        <span className="sections-nav-title">
                          Infraestructuras 5G
                        </span>
                        <span className="sections-nav-sub">
                          Estaciones base, nodos 5G, líneas y tráfico
                        </span>
                      </span>
                    </Link>

                    <Link
                      to="/cnmc/datos-provinciales"
                      id="nav-tab-cnmc-provincias"
                      className="sections-nav-item sections-cnmc-subitem"
                      onClick={() => {
                        setCnmcSubmenuOpen(false);
                        setSectionsMenuOpen(false);
                      }}
                    >
                      <span className="sections-nav-icon" aria-hidden="true">
                        <MapPin size={17} />
                      </span>
                      <span className="sections-nav-copy">
                        <span className="sections-nav-title">
                          Datos Provinciales
                        </span>
                        <span className="sections-nav-sub">
                          Evolución y ranking por provincias y CCAA
                        </span>
                      </span>
                    </Link>
                  </div>
                )}
              </div>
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
              {!totalFormatted ? (
                <span className="dataset-live-date">Sincronizando censo…</span>
              ) : (
                <div className="sections-dataset-copy">
                  <span className="dataset-live-count">
                    {totalFormatted}{' '}
                    {antenasTotal === 1
                      ? 'estación registrada'
                      : 'estaciones registradas'}
                  </span>
                  {relativeDate && (
                    <span className="dataset-live-date">
                      {relativeDate}
                      {exactDate ? ` · ${exactDate}` : ''}
                    </span>
                  )}
                  {noChangesCheckedDate && (
                    <span className="dataset-live-date dataset-live-checked">
                      Sin cambios · Comprobado {noChangesCheckedDate}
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
                <X size={24} strokeWidth={2.25} aria-hidden="true" />
              </button>

              <div className="sections-version-footer">
                <span className="sections-version-badge">
                  <span className="sections-version-text">Versión 1.3.2</span>
                </span>
              </div>
            </div>

            <p className="sections-map-attribution">
              <a
                href="https://openfreemap.org/"
                target="_blank"
                rel="noopener noreferrer"
              >
                OpenFreeMap
              </a>
              {' · '}
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noopener noreferrer"
              >
                © OpenStreetMap
              </a>
              {' · '}
              <a
                href="https://www.google.com/maps"
                target="_blank"
                rel="noopener noreferrer"
              >
                © Google
              </a>
            </p>
          </section>
        </div>
      </aside>
    </>
  );
}
