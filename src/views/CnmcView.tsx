import { useEffect, useMemo, useState } from 'react';
import { useSearch } from '@tanstack/react-router';
import { AlertTriangle, ChartColumn, ChartLine, RefreshCw } from 'lucide-react';
import { CnmcAnnualChart } from '../components/cnmc/CnmcAnnualChart';
import {
  buildCnmcSeriesView,
  exportCnmcCsv,
  formatCnmcDateEs,
  formatCnmcSharePct,
  formatCnmcValueCompact,
  getMetricAvailableYears,
  useCnmcData,
  validateCnmcSearch,
} from '../hooks/useCnmcData';
import {
  CNMC_CHART_MODE_OPTIONS,
  CNMC_MARKET_OPTIONS,
  CNMC_METRIC_META,
  CNMC_METRIC_ORDER,
  type CnmcMarketFilter,
  type CnmcMetricKey,
  type CnmcVisibleChartMode,
} from '../types/cnmc';
import '../styles/cnmc.css';

/** Series visibles por defecto (las de mayor valor en el último año del rango). */
const DEFAULT_TOP_SERIES = 5;

function parseSeriesSearchParam(raw: string | undefined): string[] | null {
  if (!raw) return null;
  const tokens = raw
    .split('|')
    .map((t) => t.trim())
    .filter(Boolean);
  return tokens.length > 0 ? tokens : null;
}

export function CnmcView() {
  const rawSearch = useSearch({ strict: false }) as Record<string, unknown>;
  const initialSearch = useMemo(
    () => validateCnmcSearch(rawSearch),
    [rawSearch],
  );

  const [activeMetric, setActiveMetric] = useState<CnmcMetricKey>(
    () => initialSearch.metric ?? 'ingresos_por_operador',
  );
  const [activeMarket, setActiveMarket] = useState<CnmcMarketFilter>(
    () => initialSearch.market ?? 'all',
  );
  // 'area' e 'indexed' (URLs antiguas) se muestran como líneas
  const [chartMode, setChartMode] = useState<CnmcVisibleChartMode>(() =>
    initialSearch.chart === 'bar' ? 'bar' : 'line',
  );
  const [requestedFromYear, setRequestedFromYear] = useState<
    number | undefined
  >(() => initialSearch.from);
  const [requestedToYear, setRequestedToYear] = useState<number | undefined>(
    () => initialSearch.to,
  );
  const [selectedSeriesKeys, setSelectedSeriesKeys] = useState<string[] | null>(
    () => parseSeriesSearchParam(initialSearch.series),
  );
  const [showAllLegend, setShowAllLegend] = useState(false);
  const [showTable, setShowTable] = useState(false);

  const { dataset, isLoading, isFetching, isError, error, forceRefresh } =
    useCnmcData();

  useEffect(() => {
    document.title =
      'CNMC · Telecomunicaciones Anual · Datos Oficiales API · Redes Moviles España';
    document.documentElement.classList.add('cnmc-no-scrollbar');
    return () => {
      document.documentElement.classList.remove('cnmc-no-scrollbar');
    };
  }, []);

  // En móvil la navegación es una tira horizontal: mantener visible la métrica activa
  useEffect(() => {
    const el = document.getElementById(`cnmc-metric-tab-${activeMetric}`);
    const nav = el?.parentElement;
    if (!el || !nav || nav.scrollWidth <= nav.clientWidth) return;
    const left = el.offsetLeft - nav.offsetLeft;
    if (left < nav.scrollLeft || left + el.offsetWidth > nav.scrollLeft + nav.clientWidth) {
      nav.scrollTo({ left: Math.max(0, left - 12), behavior: 'smooth' });
    }
  }, [activeMetric, dataset]);

  // Total del último año de cada métrica para la navegación lateral
  const navTotals = useMemo(() => {
    const totals = new Map<CnmcMetricKey, { value: number | null; year: number }>();
    if (!dataset) return totals;
    for (const metricKey of CNMC_METRIC_ORDER) {
      const v = buildCnmcSeriesView(dataset.records, {
        metric: metricKey,
        market: 'all',
      });
      const last = v.totalPoints[v.totalPoints.length - 1];
      totals.set(metricKey, { value: last?.value ?? null, year: v.toYear });
    }
    return totals;
  }, [dataset]);

  // Vista sin filtrar series para conocer todas las disponibles y su orden
  const baseView = useMemo(() => {
    if (!dataset) return null;
    return buildCnmcSeriesView(dataset.records, {
      metric: activeMetric,
      market: activeMarket,
      fromYear: requestedFromYear,
      toYear: requestedToYear,
      selectedSeriesKeys: null,
    });
  }, [dataset, activeMetric, activeMarket, requestedFromYear, requestedToYear]);

  // Selección efectiva: la del usuario si es válida; si no, el top 5
  const effectiveSelectedKeys = useMemo<string[] | null>(() => {
    if (!baseView) return null;
    if (selectedSeriesKeys !== null) {
      const valid = selectedSeriesKeys.filter((k) =>
        baseView.allSeries.some((s) => s.key === k),
      );
      if (valid.length > 0) return valid;
    }
    if (baseView.allSeries.length > DEFAULT_TOP_SERIES) {
      return baseView.allSeries
        .slice(0, DEFAULT_TOP_SERIES)
        .map((s) => s.key);
    }
    return null;
  }, [baseView, selectedSeriesKeys]);

  const view = useMemo(() => {
    if (!dataset) return null;
    return buildCnmcSeriesView(dataset.records, {
      metric: activeMetric,
      market: activeMarket,
      fromYear: requestedFromYear,
      toYear: requestedToYear,
      selectedSeriesKeys: effectiveSelectedKeys,
    });
  }, [
    dataset,
    activeMetric,
    activeMarket,
    requestedFromYear,
    requestedToYear,
    effectiveSelectedKeys,
  ]);

  const activeKeySet = useMemo(
    () => new Set(view ? view.visibleSeries.map((s) => s.key) : []),
    [view],
  );

  function handleSelectMetric(nextMetric: CnmcMetricKey) {
    if (nextMetric === activeMetric) return;
    setActiveMetric(nextMetric);
    setSelectedSeriesKeys(null);
    setShowAllLegend(false);
    if (!CNMC_METRIC_META[nextMetric].supportsMarket) {
      setActiveMarket('all');
    }
    if (dataset) {
      const nextYears = getMetricAvailableYears(
        dataset.records,
        nextMetric,
        CNMC_METRIC_META[nextMetric].supportsMarket ? activeMarket : 'all',
      );
      if (nextYears.length > 0) {
        const minY = nextYears[0];
        const maxY = nextYears[nextYears.length - 1];
        if (requestedFromYear !== undefined && requestedFromYear < minY) {
          setRequestedFromYear(minY);
        }
        if (requestedToYear !== undefined && requestedToYear > maxY) {
          setRequestedToYear(maxY);
        }
      }
    }
  }

  function handleSelectMarket(nextMarket: CnmcMarketFilter) {
    if (nextMarket === activeMarket) return;
    setActiveMarket(nextMarket);
    setSelectedSeriesKeys(null);
    setShowAllLegend(false);
  }

  function handleChangeFrom(nextFrom: number) {
    if (!view) return;
    setRequestedFromYear(nextFrom);
    if (nextFrom > view.toYear) setRequestedToYear(nextFrom);
  }

  function handleChangeTo(nextTo: number) {
    if (!view) return;
    setRequestedToYear(nextTo);
    if (nextTo < view.fromYear) setRequestedFromYear(nextTo);
  }

  function handleToggleSeries(seriesKey: string) {
    if (!view) return;
    const current = view.visibleSeries.map((s) => s.key);
    if (current.includes(seriesKey)) {
      // Siempre debe quedar al menos una serie visible
      if (current.length <= 1) return;
      setSelectedSeriesKeys(current.filter((k) => k !== seriesKey));
    } else {
      setSelectedSeriesKeys([...current, seriesKey]);
    }
  }

  function handleSelectAllSeries() {
    if (!view) return;
    setSelectedSeriesKeys(view.allSeries.map((s) => s.key));
    setShowAllLegend(true);
  }

  function handleSelectTopSeries() {
    if (!view) return;
    setSelectedSeriesKeys(
      view.allSeries.slice(0, DEFAULT_TOP_SERIES).map((s) => s.key),
    );
  }

  if (isLoading && !dataset) {
    return (
      <main className="page-container cnmc-page">
        <div className="cnmc-card state-center-box">
          <div className="spinner-ring" aria-hidden="true" />
          <p className="cnmc-state-title">Cargando datos de la CNMC…</p>
        </div>
      </main>
    );
  }

  if ((isError && !dataset) || !dataset || !view) {
    return (
      <main className="page-container cnmc-page">
        <div className="cnmc-card state-center-box">
          <AlertTriangle size={24} className="cnmc-error-icon" aria-hidden="true" />
          <p className="cnmc-state-title">
            No se pudieron cargar los datos de la CNMC
          </p>
          <p className="cnmc-state-sub">
            {error instanceof Error
              ? error.message
              : 'Error al consultar la API oficial y el respaldo estático.'}
          </p>
          <button
            type="button"
            id="cnmc-retry-btn"
            className="btn btn-primary btn-sm"
            onClick={() => void forceRefresh()}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Reintentar</span>
          </button>
        </div>
      </main>
    );
  }

  const { metadata } = dataset;
  const metric = view.metric;
  const lastTotalPoint = view.totalPoints[view.totalPoints.length - 1] ?? null;
  const headlineTotal = lastTotalPoint?.value ?? null;
  const headlineYoy = lastTotalPoint?.yoyPct ?? null;
  const isMoney = metric.unitShort === 'M€';
  const marketLabel =
    metric.supportsMarket && view.market !== 'all'
      ? CNMC_MARKET_OPTIONS.find((o) => o.id === view.market)?.label
      : null;

  const totalSeries = view.allSeries.length;
  const legendSeries = showAllLegend
    ? view.allSeries
    : view.allSeries.slice(0, DEFAULT_TOP_SERIES);
  const hiddenExtraCount = Math.max(0, totalSeries - DEFAULT_TOP_SERIES);
  const activeExtraCount = view.allSeries
    .slice(DEFAULT_TOP_SERIES)
    .filter((s) => activeKeySet.has(s.key)).length;
  const isAllSeriesSelected = view.visibleSeries.length === totalSeries;
  const tableYears = [...view.years.keys()].reverse();
  const showSumColumn = view.visibleSeries.length > 1;
  const periodLabel =
    metadata.periodo?.replace(' - ', '–') ||
    `${view.availableYears[0]}–${view.availableYears[view.availableYears.length - 1]}`;

  return (
    <main className="page-container cnmc-page">
      <header className="cnmc-top">
        <h1 className="cnmc-title">Datos del sector · CNMC</h1>
        <p className="cnmc-subtitle">
          Telecomunicaciones en España · datos anuales {periodLabel}
        </p>
      </header>

      <div className="cnmc-layout">
        {/* Navegación de métricas */}
        <nav className="cnmc-nav" aria-label="Métricas de la CNMC">
          {CNMC_METRIC_ORDER.map((metricKey) => {
            const def = CNMC_METRIC_META[metricKey];
            const isActive = metricKey === activeMetric;
            const navTotal = navTotals.get(metricKey);
            return (
              <button
                key={metricKey}
                type="button"
                id={`cnmc-metric-tab-${metricKey}`}
                className={`cnmc-nav-item${isActive ? ' is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => handleSelectMetric(metricKey)}
              >
                <span className="cnmc-nav-label">{def.label}</span>
                {navTotal && (
                  <span className="cnmc-nav-sub">
                    {formatCnmcValueCompact(navTotal.value, metricKey, false)}{' '}
                    {def.unitShort === 'M€' ? 'M€' : def.unitLabel.toLowerCase()} ·{' '}
                    {navTotal.year}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <section
          id="cnmc-main-card"
          className="cnmc-card cnmc-main"
          aria-labelledby="cnmc-metric-title"
        >
          {/* Cabecera mínima */}
          <div className="cnmc-head">
            <div className="cnmc-head-copy">
              <h2 id="cnmc-metric-title" className="cnmc-metric-title">
                {metric.label}
                {marketLabel ? ` · ${marketLabel.toLowerCase()}` : ''}
              </h2>
              <div className="cnmc-headline">
                <span className="cnmc-headline-value">
                  {formatCnmcValueCompact(headlineTotal, metric.key, isMoney)}
                </span>
                <span className="cnmc-muted">
                  {isMoney ? '' : `${metric.unitLabel.toLowerCase()} `}en{' '}
                  {view.toYear}
                </span>
                {headlineYoy !== null && view.kpis.prevYear !== null && (
                  <span className="cnmc-headline-delta">
                    <span className={headlineYoy >= 0 ? 'is-up' : 'is-down'}>
                      {headlineYoy >= 0 ? '▲' : '▼'}{' '}
                      {formatCnmcSharePct(Math.abs(headlineYoy))}
                    </span>{' '}
                    <span className="cnmc-muted">vs {view.kpis.prevYear}</span>
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              id="cnmc-view-toggle"
              className="cnmc-link-btn"
              onClick={() => setShowTable((prev) => !prev)}
            >
              {showTable ? 'Ver gráfica' : 'Ver tabla'}
            </button>
          </div>

          {/* Una sola fila de controles */}
          <div className="cnmc-controls">
            {!showTable && (
              <div
                className="cnmc-segmented"
                role="group"
                aria-label="Tipo de gráfica"
              >
                {CNMC_CHART_MODE_OPTIONS.map((opt) => {
                  const isActive = chartMode === opt.id;
                  const Icon = opt.id === 'bar' ? ChartColumn : ChartLine;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      id={`cnmc-chart-mode-${opt.id}`}
                      aria-pressed={isActive}
                      aria-label={opt.label}
                      title={opt.label}
                      onClick={() => setChartMode(opt.id)}
                    >
                      <span className="cnmc-label-full">{opt.label}</span>
                      <Icon
                        size={16}
                        className="cnmc-label-icon"
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            )}

            {metric.supportsMarket && (
              <div
                className="cnmc-segmented"
                role="group"
                aria-label="Tipo de mercado"
              >
                {CNMC_MARKET_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    id={`cnmc-market-${opt.id}`}
                    aria-pressed={activeMarket === opt.id}
                    onClick={() => handleSelectMarket(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <span className="cnmc-spacer" />

            <div className="cnmc-range">
              <select
                id="cnmc-year-from"
                aria-label="Desde el año"
                value={view.fromYear}
                onChange={(e) => handleChangeFrom(Number(e.target.value))}
              >
                {view.availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
              <span aria-hidden="true">–</span>
              <select
                id="cnmc-year-to"
                aria-label="Hasta el año"
                value={view.toYear}
                onChange={(e) => handleChangeTo(Number(e.target.value))}
              >
                {view.availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Gráfica o tabla */}
          {showTable ? (
            <div className="cnmc-table-block">
              <div className="cnmc-table-scroll">
                <table className="cnmc-table">
                  <thead>
                    <tr>
                      <th scope="col">Año</th>
                      {view.visibleSeries.map((s) => (
                        <th key={s.key} scope="col">
                          <span
                            className="cnmc-dot"
                            style={{ backgroundColor: s.color }}
                            aria-hidden="true"
                          />
                          {s.label}
                        </th>
                      ))}
                      {showSumColumn && <th scope="col">Suma</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {tableYears.map((idx) => {
                      let sum: number | null = null;
                      for (const s of view.visibleSeries) {
                        const v = s.points[idx]?.value;
                        if (v !== null && v !== undefined) sum = (sum ?? 0) + v;
                      }
                      return (
                        <tr key={view.years[idx]}>
                          <td>{view.years[idx]}</td>
                          {view.visibleSeries.map((s) => (
                            <td key={s.key}>
                              {formatCnmcValueCompact(
                                s.points[idx]?.value ?? null,
                                metric.key,
                                false,
                              )}
                            </td>
                          ))}
                          {showSumColumn && (
                            <td className="is-sum">
                              {formatCnmcValueCompact(sum, metric.key, false)}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="cnmc-table-note">
                Valores en{' '}
                {isMoney ? metric.unitLabel : metric.unitLabel.toLowerCase()}. Las
                columnas siguen las series
                activas.
              </p>
            </div>
          ) : (
            <div className="cnmc-chart">
              <CnmcAnnualChart view={view} chartMode={chartMode} />
            </div>
          )}

          {/* La leyenda es el selector de series */}
          <div className="cnmc-legend-head">
            <span>
              {metric.dimensionLabel} · valor en {view.toYear}
            </span>
            <span className="cnmc-legend-hint">
              Pulsa una serie para mostrarla u ocultarla
            </span>
          </div>
          <div
            className="cnmc-legend"
            role="group"
            aria-label={`Series de ${metric.dimensionLabel.toLowerCase()}`}
          >
            {legendSeries.map((s) => {
              const isOn = activeKeySet.has(s.key);
              return (
                <button
                  key={s.key}
                  type="button"
                  className={`cnmc-legend-item${isOn ? '' : ' is-off'}`}
                  aria-pressed={isOn}
                  title={s.label}
                  onClick={() => handleToggleSeries(s.key)}
                >
                  <span
                    className="cnmc-legend-swatch"
                    style={{ ['--swatch' as string]: s.color }}
                    aria-hidden="true"
                  />
                  <span className="cnmc-legend-name">{s.label}</span>
                  <span className="cnmc-legend-val">
                    {formatCnmcValueCompact(s.endValue, metric.key)}
                  </span>
                </button>
              );
            })}
          </div>
          {(hiddenExtraCount > 0 || !isAllSeriesSelected) && (
            <div className="cnmc-legend-actions">
              {hiddenExtraCount > 0 && (
                <button
                  type="button"
                  id="cnmc-legend-more"
                  className="cnmc-link-btn"
                  onClick={() => setShowAllLegend((prev) => !prev)}
                >
                  {showAllLegend
                    ? 'Mostrar menos'
                    : `+${hiddenExtraCount} más${activeExtraCount > 0 ? ` (${activeExtraCount} activas)` : ''}`}
                </button>
              )}
              {!isAllSeriesSelected ? (
                <button
                  type="button"
                  id="cnmc-series-select-all"
                  className="cnmc-link-btn"
                  onClick={handleSelectAllSeries}
                >
                  Activar todas
                </button>
              ) : (
                hiddenExtraCount > 0 && (
                  <button
                    type="button"
                    id="cnmc-series-select-top"
                    className="cnmc-link-btn"
                    onClick={handleSelectTopSeries}
                  >
                    Solo top {DEFAULT_TOP_SERIES}
                  </button>
                )
              )}
            </div>
          )}

          {/* Pie: fuente, estado y descarga */}
          <footer className="cnmc-foot">
            <span>
              Fuente:{' '}
              <a href={metadata.portalUrl} target="_blank" rel="noopener noreferrer">
                CNMC
              </a>
              {metadata.datasetTitle ? ` · ${metadata.datasetTitle}` : ''} ·
              Actualizado{' '}
              {formatCnmcDateEs(metadata.modified || metadata.metadataModified)}
              {dataset.source !== 'live' && (
                <>
                  {' · '}
                  <span
                    id="cnmc-fallback-note"
                    className="cnmc-fallback-note"
                    title={dataset.liveError || undefined}
                  >
                    {dataset.source === 'cache'
                      ? 'Copia en caché'
                      : 'Copia de respaldo'}
                  </span>{' '}
                  <button
                    type="button"
                    id="cnmc-retry-live-btn"
                    className="cnmc-link-btn"
                    disabled={isFetching}
                    onClick={() => void forceRefresh()}
                  >
                    {isFetching ? 'Reintentando…' : 'Reintentar'}
                  </button>
                </>
              )}
            </span>
            <button
              type="button"
              id="cnmc-export-csv"
              className="cnmc-link-btn"
              onClick={() => exportCnmcCsv(view)}
            >
              Descargar CSV
            </button>
          </footer>
        </section>
      </div>
    </main>
  );
}
