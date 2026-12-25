import { useEffect, useMemo, useState } from 'react';
import { useSearch } from '@tanstack/react-router';
import { AlertTriangle, ChartColumn, ChartLine, RefreshCw } from 'lucide-react';
import { CnmcTimeSeriesChart } from '../components/cnmc/CnmcTimeSeriesChart';
import {
  buildCnmcInfra5gView,
  exportCnmcInfra5gCsv,
  formatInfra5gAxisTick,
  formatInfra5gDeltaPct,
  formatInfra5gValueCompact,
  useCnmcInfra5gData,
} from '../hooks/useCnmcInfra5gData';
import { formatCnmcDateEs } from '../hooks/useCnmcData';
import {
  CNMC_INFRA5G_CHART_MODE_OPTIONS,
  CNMC_INFRA5G_CONTRACT_OPTIONS,
  CNMC_INFRA5G_METRIC_META,
  CNMC_INFRA5G_METRIC_ORDER,
  type CnmcInfra5gChartMode,
  type CnmcInfra5gContractFilter,
  type CnmcInfra5gGroupBy,
  type CnmcInfra5gMetricKey,
} from '../types/cnmcInfra5g';
import { validateCnmcInfra5gSearch } from '../utils/cnmcSearch';
import '../styles/cnmc.css';

const DEFAULT_TOP_SERIES = 5;

function parseSeriesParam(raw: string | undefined): string[] | null {
  if (!raw) return null;
  const tokens = raw
    .split('|')
    .map((t) => t.trim())
    .filter(Boolean);
  return tokens.length > 0 ? tokens : null;
}

function techShortLabel(tech: string): string {
  if (tech === 'all') return 'Total';
  if (tech === 'Resto tecnologías') return 'Resto';
  return tech;
}

export function CnmcInfra5gView() {
  const rawSearch = useSearch({ strict: false }) as Record<string, unknown>;
  const initialSearch = useMemo(
    () => validateCnmcInfra5gSearch(rawSearch),
    [rawSearch],
  );

  const [activeMetric, setActiveMetric] = useState<CnmcInfra5gMetricKey>(
    () => initialSearch.metric ?? 'estaciones_base',
  );
  const [groupBy, setGroupBy] = useState<CnmcInfra5gGroupBy>(
    () => initialSearch.groupBy ?? 'operador',
  );
  const [techFilter, setTechFilter] = useState<string>(
    () =>
      initialSearch.tech ??
      CNMC_INFRA5G_METRIC_META[initialSearch.metric ?? 'estaciones_base']
        .defaultTechFilter,
  );
  const [freqFilter, setFreqFilter] = useState<string>(
    () => initialSearch.freq ?? 'all',
  );
  const [contractFilter, setContractFilter] =
    useState<CnmcInfra5gContractFilter>(() => initialSearch.contract ?? 'all');
  const [operatorFilter, setOperatorFilter] = useState<string>(
    () => initialSearch.operator ?? 'all',
  );
  const [chartMode, setChartMode] = useState<CnmcInfra5gChartMode>(() =>
    initialSearch.chart === 'bar' ? 'bar' : 'line',
  );
  const [requestedFrom, setRequestedFrom] = useState<string | undefined>(
    () => initialSearch.from,
  );
  const [requestedTo, setRequestedTo] = useState<string | undefined>(
    () => initialSearch.to,
  );
  const [selectedSeriesKeys, setSelectedSeriesKeys] = useState<string[] | null>(
    () => parseSeriesParam(initialSearch.series),
  );
  const [showAllLegend, setShowAllLegend] = useState(false);
  const [showTable, setShowTable] = useState(false);

  const { dataset, isLoading, isFetching, isError, error, forceRefresh } =
    useCnmcInfra5gData();

  useEffect(() => {
    document.title =
      'CNMC · Infraestructuras 5G · Datos Oficiales API · Redes Moviles España';
    document.documentElement.classList.add('cnmc-no-scrollbar');
    return () => {
      document.documentElement.classList.remove('cnmc-no-scrollbar');
    };
  }, []);

  // Mantener visible la métrica activa en móvil
  useEffect(() => {
    const el = document.getElementById(`cnmc-infra5g-metric-tab-${activeMetric}`);
    const nav = el?.parentElement;
    if (!el || !nav || nav.scrollWidth <= nav.clientWidth) return;
    const left = el.offsetLeft - nav.offsetLeft;
    if (
      left < nav.scrollLeft ||
      left + el.offsetWidth > nav.scrollLeft + nav.clientWidth
    ) {
      nav.scrollTo({ left: Math.max(0, left - 12), behavior: 'smooth' });
    }
  }, [activeMetric, dataset]);

  const navTotals = useMemo(() => {
    const map = new Map<
      CnmcInfra5gMetricKey,
      { value: number | null; quarter: string; suffix: string }
    >();
    if (!dataset) return map;
    for (const metricKey of CNMC_INFRA5G_METRIC_ORDER) {
      const def = CNMC_INFRA5G_METRIC_META[metricKey];
      const v = buildCnmcInfra5gView(dataset.records, {
        metric: metricKey,
        groupBy: 'operador',
        techFilter: def.defaultTechFilter,
        freqFilter: 'all',
        contractFilter: 'all',
      });
      const suffix =
        metricKey === 'estaciones_base' || metricKey === 'lineas_o_accesos'
          ? ' 5G'
          : '';
      map.set(metricKey, {
        value: v.headline.value,
        quarter: v.toQuarter,
        suffix,
      });
    }
    return map;
  }, [dataset]);

  const baseView = useMemo(() => {
    if (!dataset) return null;
    return buildCnmcInfra5gView(dataset.records, {
      metric: activeMetric,
      groupBy,
      techFilter,
      freqFilter,
      contractFilter,
      operatorFilter,
      fromQuarter: requestedFrom,
      toQuarter: requestedTo,
      selectedSeriesKeys: null,
    });
  }, [
    dataset,
    activeMetric,
    groupBy,
    techFilter,
    freqFilter,
    contractFilter,
    operatorFilter,
    requestedFrom,
    requestedTo,
  ]);

  const effectiveSelectedKeys = useMemo<string[] | null>(() => {
    if (!baseView) return null;
    if (selectedSeriesKeys !== null) {
      const valid = selectedSeriesKeys.filter((k) =>
        baseView.allSeries.some((s) => s.key === k),
      );
      if (valid.length > 0) return valid;
    }
    if (baseView.allSeries.length > DEFAULT_TOP_SERIES) {
      return baseView.allSeries.slice(0, DEFAULT_TOP_SERIES).map((s) => s.key);
    }
    return null;
  }, [baseView, selectedSeriesKeys]);

  const view = useMemo(() => {
    if (!dataset) return null;
    return buildCnmcInfra5gView(dataset.records, {
      metric: activeMetric,
      groupBy,
      techFilter,
      freqFilter,
      contractFilter,
      operatorFilter,
      fromQuarter: requestedFrom,
      toQuarter: requestedTo,
      selectedSeriesKeys: effectiveSelectedKeys,
    });
  }, [
    dataset,
    activeMetric,
    groupBy,
    techFilter,
    freqFilter,
    contractFilter,
    operatorFilter,
    requestedFrom,
    requestedTo,
    effectiveSelectedKeys,
  ]);

  const activeKeySet = useMemo(
    () => new Set(view ? view.visibleSeries.map((s) => s.key) : []),
    [view],
  );

  function handleSelectMetric(nextMetric: CnmcInfra5gMetricKey) {
    if (nextMetric === activeMetric) return;
    setActiveMetric(nextMetric);
    setTechFilter(CNMC_INFRA5G_METRIC_META[nextMetric].defaultTechFilter);
    setFreqFilter('all');
    setContractFilter('all');
    setOperatorFilter('all');
    setSelectedSeriesKeys(null);
    setShowAllLegend(false);
  }

  function handleChangeGroupBy(next: CnmcInfra5gGroupBy) {
    if (next === groupBy) return;
    setGroupBy(next);
    setSelectedSeriesKeys(null);
    setShowAllLegend(false);
  }

  function handleToggleSeries(seriesKey: string) {
    if (!view) return;
    const current = view.visibleSeries.map((s) => s.key);
    if (current.includes(seriesKey)) {
      if (current.length <= 1) return;
      setSelectedSeriesKeys(current.filter((k) => k !== seriesKey));
    } else {
      setSelectedSeriesKeys([...current, seriesKey]);
    }
  }

  if (isLoading && !dataset) {
    return (
      <main className="page-container cnmc-page">
        <div className="cnmc-card state-center-box">
          <div className="spinner-ring" aria-hidden="true" />
          <p className="cnmc-state-title">
            Cargando indicadores de Infraestructuras 5G…
          </p>
        </div>
      </main>
    );
  }

  if ((isError && !dataset) || !dataset || !view) {
    return (
      <main className="page-container cnmc-page">
        <div className="cnmc-card state-center-box">
          <AlertTriangle
            size={24}
            className="cnmc-error-icon"
            aria-hidden="true"
          />
          <p className="cnmc-state-title">
            No se pudieron cargar los datos de Infraestructuras 5G
          </p>
          <p className="cnmc-state-sub">
            {error instanceof Error
              ? error.message
              : 'Error al consultar la API oficial y el respaldo estático.'}
          </p>
          <button
            type="button"
            id="cnmc-infra5g-retry-btn"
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
  const periodLabel =
    metadata.periodo?.replace(' - ', '–') ||
    `${view.availableQuarters[0]}–${view.availableQuarters[view.availableQuarters.length - 1]}`;

  const totalSeries = view.allSeries.length;
  const legendSeries = showAllLegend
    ? view.allSeries
    : view.allSeries.slice(0, DEFAULT_TOP_SERIES);
  const hiddenExtraCount = Math.max(0, totalSeries - DEFAULT_TOP_SERIES);
  const activeExtraCount = view.allSeries
    .slice(DEFAULT_TOP_SERIES)
    .filter((s) => activeKeySet.has(s.key)).length;
  const isAllSeriesSelected = view.visibleSeries.length === totalSeries;

  const tableQuarterIndexes = [...view.quarters.keys()].reverse();
  const showSumColumn =
    view.isAdditiveAcrossSeries && view.visibleSeries.length > 1;

  const chartSeries = view.visibleSeries.map((s) => ({
    key: s.key,
    label: s.label,
    color: s.color,
    values: s.points.map((p) => p.value),
  }));

  const contextTitleSuffix =
    view.groupBy === 'operador'
      ? metric.key === 'nodos_radio'
        ? view.freqFilter !== 'all'
          ? ` · ${view.freqFilter}`
          : ' · todas las bandas'
        : view.techFilter !== 'all'
          ? ` · ${view.techFilter}`
          : ''
      : view.operatorFilter !== 'all'
        ? ` · ${view.operatorFilter}`
        : ` · por ${metric.dimensionName.toLowerCase()}`;

  return (
    <main className="page-container cnmc-page">
      <header className="cnmc-top">
        <h1 className="cnmc-title">CNMC · Infraestructuras 5G</h1>
        <p className="cnmc-subtitle">
          Indicadores trimestrales de red móvil · {periodLabel}
        </p>
      </header>

      <div className="cnmc-layout">
        <nav
          className="cnmc-nav"
          aria-label="Indicadores de Infraestructuras 5G"
        >
          {CNMC_INFRA5G_METRIC_ORDER.map((metricKey) => {
            const def = CNMC_INFRA5G_METRIC_META[metricKey];
            const isActive = metricKey === activeMetric;
            const navTotal = navTotals.get(metricKey);
            return (
              <button
                key={metricKey}
                type="button"
                id={`cnmc-infra5g-metric-tab-${metricKey}`}
                className={`cnmc-nav-item${isActive ? ' is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => handleSelectMetric(metricKey)}
              >
                <span className="cnmc-nav-label">{def.label}</span>
                {navTotal && (
                  <span className="cnmc-nav-sub">
                    {formatInfra5gValueCompact(navTotal.value, metricKey, true)}
                    {navTotal.suffix} · {navTotal.quarter}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <section
          id="cnmc-infra5g-main-card"
          className="cnmc-card cnmc-main"
          aria-labelledby="cnmc-infra5g-metric-title"
        >
          <div className="cnmc-head">
            <div className="cnmc-head-copy">
              <h2 id="cnmc-infra5g-metric-title" className="cnmc-metric-title">
                {metric.label}
                {contextTitleSuffix}
                {metric.supportsContract && view.contractFilter !== 'all'
                  ? ` · ${view.contractFilter.toLowerCase()}`
                  : ''}
              </h2>
              <div className="cnmc-headline">
                <span className="cnmc-headline-value">
                  {formatInfra5gValueCompact(view.headline.value, metric.key, false)}
                </span>
                <span className="cnmc-muted">
                  {metric.unitShort} {view.headline.label}
                </span>
                {view.headline.comparePct !== null &&
                  view.headline.compareQuarter && (
                    <span className="cnmc-headline-delta">
                      <span
                        className={
                          view.headline.comparePct >= 0 ? 'is-up' : 'is-down'
                        }
                      >
                        {view.headline.comparePct >= 0 ? '▲' : '▼'}{' '}
                        {formatInfra5gDeltaPct(view.headline.comparePct)}
                      </span>{' '}
                      <span className="cnmc-muted">
                        vs {view.headline.compareQuarter}
                      </span>
                    </span>
                  )}
              </div>
            </div>
            <button
              type="button"
              id="cnmc-infra5g-view-toggle"
              className="cnmc-link-btn"
              onClick={() => setShowTable((prev) => !prev)}
            >
              {showTable ? 'Ver gráfica' : 'Ver tabla'}
            </button>
          </div>

          <div className="cnmc-controls cnmc-controls-wrap">
            {!showTable && (
              <div
                className="cnmc-segmented"
                role="group"
                aria-label="Tipo de gráfica"
              >
                {CNMC_INFRA5G_CHART_MODE_OPTIONS.map((opt) => {
                  const isActive = chartMode === opt.id;
                  const Icon = opt.id === 'bar' ? ChartColumn : ChartLine;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      id={`cnmc-infra5g-chart-mode-${opt.id}`}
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

            <div
              className="cnmc-segmented"
              role="group"
              aria-label="Agrupación de series"
            >
              <button
                type="button"
                id="cnmc-infra5g-group-operador"
                aria-pressed={view.groupBy === 'operador'}
                onClick={() => handleChangeGroupBy('operador')}
              >
                Por operador
              </button>
              <button
                type="button"
                id="cnmc-infra5g-group-dimension"
                aria-pressed={view.groupBy === 'dimension'}
                onClick={() => handleChangeGroupBy('dimension')}
              >
                Por {metric.dimensionName.toLowerCase()}
              </button>
            </div>

            {view.groupBy === 'operador' && metric.key !== 'nodos_radio' && (
              <div
                className="cnmc-segmented"
                role="group"
                aria-label="Tecnología de acceso"
              >
                {metric.availableTechFilters.map((tech) => (
                  <button
                    key={tech}
                    type="button"
                    id={`cnmc-infra5g-tech-${tech.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase()}`}
                    aria-pressed={view.techFilter === tech}
                    onClick={() => {
                      setTechFilter(tech);
                      setSelectedSeriesKeys(null);
                    }}
                  >
                    {techShortLabel(tech)}
                  </button>
                ))}
              </div>
            )}

            {view.groupBy === 'operador' && metric.key === 'nodos_radio' && (
              <select
                id="cnmc-infra5g-freq-filter"
                className="cnmc-select"
                aria-label="Banda de frecuencia 5G"
                value={view.freqFilter}
                onChange={(e) => {
                  setFreqFilter(e.target.value);
                  setSelectedSeriesKeys(null);
                }}
              >
                <option value="all">Todas las bandas</option>
                {view.availableFrequencies.map((freq) => (
                  <option key={freq} value={freq}>
                    {freq}
                  </option>
                ))}
              </select>
            )}

            {view.groupBy === 'dimension' && (
              <select
                id="cnmc-infra5g-operator-filter"
                className="cnmc-select"
                aria-label="Filtrar por operador"
                value={view.operatorFilter}
                onChange={(e) => {
                  setOperatorFilter(e.target.value);
                  setSelectedSeriesKeys(null);
                }}
              >
                <option value="all">Todos los operadores</option>
                {view.availableOperators.map((op) => (
                  <option key={op} value={op}>
                    {op}
                  </option>
                ))}
              </select>
            )}

            {metric.supportsContract && (
              <div
                className="cnmc-segmented"
                role="group"
                aria-label="Tipo de contrato"
              >
                {CNMC_INFRA5G_CONTRACT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    id={`cnmc-infra5g-contract-${opt.id.toLowerCase()}`}
                    aria-pressed={view.contractFilter === opt.id}
                    onClick={() => {
                      setContractFilter(opt.id);
                      setSelectedSeriesKeys(null);
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <span className="cnmc-spacer" />

            <div className="cnmc-range">
              <select
                id="cnmc-infra5g-from"
                aria-label="Desde el trimestre"
                value={view.fromQuarter}
                onChange={(e) => {
                  const next = e.target.value;
                  setRequestedFrom(next);
                  if (next > view.toQuarter) setRequestedTo(next);
                }}
              >
                {view.availableQuarters.map((q) => (
                  <option key={q} value={q}>
                    {q}
                  </option>
                ))}
              </select>
              <span aria-hidden="true">–</span>
              <select
                id="cnmc-infra5g-to"
                aria-label="Hasta el trimestre"
                value={view.toQuarter}
                onChange={(e) => {
                  const next = e.target.value;
                  setRequestedTo(next);
                  if (next < view.fromQuarter) setRequestedFrom(next);
                }}
              >
                {view.availableQuarters.map((q) => (
                  <option key={q} value={q}>
                    {q}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {showTable ? (
            <div className="cnmc-table-block">
              <div className="cnmc-table-scroll">
                <table className="cnmc-table">
                  <thead>
                    <tr>
                      <th scope="col">Trimestre</th>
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
                    {tableQuarterIndexes.map((idx) => {
                      let sum: number | null = null;
                      if (showSumColumn) {
                        for (const s of view.visibleSeries) {
                          const v = s.points[idx]?.value;
                          if (v !== null && v !== undefined) {
                            sum = (sum ?? 0) + v;
                          }
                        }
                      }
                      return (
                        <tr key={view.quarters[idx]}>
                          <td>{view.quarters[idx]}</td>
                          {view.visibleSeries.map((s) => (
                            <td key={s.key}>
                              {formatInfra5gValueCompact(
                                s.points[idx]?.value ?? null,
                                metric.key,
                                false,
                              )}
                            </td>
                          ))}
                          {showSumColumn && (
                            <td className="is-sum">
                              {formatInfra5gValueCompact(sum, metric.key, false)}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="cnmc-table-note">
                Valores en {metric.unitLabel.toLowerCase()}.
                {!view.isAdditiveAcrossSeries &&
                  ' No se muestra suma porque una misma estación o línea puede contarse en varias tecnologías.'}
              </p>
            </div>
          ) : (
            <div className="cnmc-chart">
              <CnmcTimeSeriesChart
                svgId="cnmc-infra5g-chart-svg"
                ariaLabel={`Gráfica de ${metric.label} entre ${view.fromQuarter} y ${view.toQuarter}. Usa las flechas izquierda y derecha para recorrer los trimestres.`}
                periods={view.quarters}
                series={chartSeries}
                chartMode={chartMode}
                barLayout={view.isAdditiveAcrossSeries ? 'stacked' : 'grouped'}
                showSumInTooltip={view.isAdditiveAcrossSeries}
                formatAxisTick={(val) => formatInfra5gAxisTick(val, metric.key)}
                formatTooltipValue={(val) =>
                  formatInfra5gValueCompact(val, metric.key, true)
                }
              />
            </div>
          )}

          <div className="cnmc-legend-head">
            <span>
              {view.groupBy === 'operador' ? 'Operador' : metric.dimensionName} ·
              valor en {view.toQuarter}
            </span>
            <span className="cnmc-legend-hint">
              Pulsa una serie para mostrarla u ocultarla
            </span>
          </div>
          <div
            className="cnmc-legend"
            role="group"
            aria-label="Series de la gráfica"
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
                    {formatInfra5gValueCompact(s.endValue, metric.key, true)}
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
                  id="cnmc-infra5g-legend-more"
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
                  id="cnmc-infra5g-series-select-all"
                  className="cnmc-link-btn"
                  onClick={() => {
                    setSelectedSeriesKeys(view.allSeries.map((s) => s.key));
                    setShowAllLegend(true);
                  }}
                >
                  Activar todas
                </button>
              ) : (
                hiddenExtraCount > 0 && (
                  <button
                    type="button"
                    id="cnmc-infra5g-series-select-top"
                    className="cnmc-link-btn"
                    onClick={() =>
                      setSelectedSeriesKeys(
                        view.allSeries
                          .slice(0, DEFAULT_TOP_SERIES)
                          .map((s) => s.key),
                      )
                    }
                  >
                    Solo top {DEFAULT_TOP_SERIES}
                  </button>
                )
              )}
            </div>
          )}

          <footer className="cnmc-foot">
            <span>
              Fuente:{' '}
              <a
                href={metadata.portalUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                CNMC
              </a>
              {metadata.datasetTitle ? ` · ${metadata.datasetTitle}` : ''} ·
              Actualizado{' '}
              {formatCnmcDateEs(metadata.modified || metadata.metadataModified)}
              {dataset.source !== 'live' && (
                <>
                  {' · '}
                  <span
                    id="cnmc-infra5g-fallback-note"
                    className="cnmc-fallback-note"
                    title={dataset.liveError || undefined}
                  >
                    {dataset.source === 'cache'
                      ? 'Copia en caché'
                      : 'Copia de respaldo'}
                  </span>{' '}
                  <button
                    type="button"
                    id="cnmc-infra5g-retry-live-btn"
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
              id="cnmc-infra5g-export-csv"
              className="cnmc-link-btn"
              onClick={() => exportCnmcInfra5gCsv(view)}
            >
              Descargar CSV
            </button>
          </footer>
        </section>
      </div>
    </main>
  );
}
