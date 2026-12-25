import { useEffect, useMemo, useState } from 'react';
import { useSearch } from '@tanstack/react-router';
import { AlertTriangle, ChartColumn, ChartLine, RefreshCw } from 'lucide-react';
import { CnmcRankingChart } from '../components/cnmc/CnmcRankingChart';
import { CnmcTimeSeriesChart } from '../components/cnmc/CnmcTimeSeriesChart';
import { formatCnmcDateEs } from '../hooks/useCnmcData';
import {
  buildCnmcProvinciasEvolutionView,
  buildCnmcProvinciasRankingView,
  exportProvinciasEvolutionCsv,
  exportProvinciasRankingCsv,
  formatProvinciasAxisTick,
  formatProvinciasDeltaPct,
  formatProvinciasValue,
  useCnmcProvinciasData,
} from '../hooks/useCnmcProvinciasData';
import {
  CNMC_PROVINCIAS_SERVICE_META,
  CNMC_PROVINCIAS_SERVICE_ORDER,
  formatProvinciasDimensionLabel,
  type CnmcProvinciasChartMode,
  type CnmcProvinciasGroupBy,
  type CnmcProvinciasMeasure,
  type CnmcProvinciasRankScope,
  type CnmcProvinciasServiceKey,
  type CnmcProvinciasTerritoryScope,
  type CnmcProvinciasViewMode,
} from '../types/cnmcProvincias';
import { validateCnmcProvinciasSearch } from '../utils/cnmcSearch';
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

function encodeTerritoryValue(
  scope: CnmcProvinciasTerritoryScope,
  name: string,
): string {
  if (scope === 'spain' || !name) return 'spain:';
  return `${scope}:${name}`;
}

function decodeTerritoryValue(raw: string): {
  scope: CnmcProvinciasTerritoryScope;
  name: string;
} {
  if (raw.startsWith('ccaa:')) {
    return { scope: 'ccaa', name: raw.slice(5) };
  }
  if (raw.startsWith('provincia:')) {
    return { scope: 'provincia', name: raw.slice(10) };
  }
  return { scope: 'spain', name: '' };
}

export function CnmcProvinciasView() {
  const rawSearch = useSearch({ strict: false }) as Record<string, unknown>;
  const initialSearch = useMemo(
    () => validateCnmcProvinciasSearch(rawSearch),
    [rawSearch],
  );

  const [activeService, setActiveService] = useState<CnmcProvinciasServiceKey>(
    () => initialSearch.service ?? 'estaciones_base',
  );
  const [viewMode, setViewMode] = useState<CnmcProvinciasViewMode>(
    () => initialSearch.view ?? 'evolution',
  );
  const [measure, setMeasure] = useState<CnmcProvinciasMeasure>(
    () => initialSearch.measure ?? 'units',
  );
  const [territoryScope, setTerritoryScope] =
    useState<CnmcProvinciasTerritoryScope>(() =>
      initialSearch.scope && initialSearch.territory
        ? initialSearch.scope
        : 'spain',
    );
  const [territoryName, setTerritoryName] = useState<string>(
    () => initialSearch.territory ?? '',
  );
  const [rankScope, setRankScope] = useState<CnmcProvinciasRankScope>(
    () => initialSearch.rankScope ?? 'provincia',
  );
  const [groupBy, setGroupBy] = useState<CnmcProvinciasGroupBy>(
    () => initialSearch.groupBy ?? 'operador',
  );
  const [operatorFilter, setOperatorFilter] = useState<string>(
    () => initialSearch.operator ?? 'all',
  );
  const [techFilter, setTechFilter] = useState<string>(
    () =>
      initialSearch.tech ??
      CNMC_PROVINCIAS_SERVICE_META[initialSearch.service ?? 'estaciones_base']
        .defaultRankingFilter,
  );
  const [requestedYear, setRequestedYear] = useState<number | undefined>(
    () => initialSearch.year,
  );
  const [requestedFromYear, setRequestedFromYear] = useState<
    number | undefined
  >(() => initialSearch.from);
  const [requestedToYear, setRequestedToYear] = useState<number | undefined>(
    () => initialSearch.to,
  );
  const [chartMode, setChartMode] = useState<CnmcProvinciasChartMode>(() =>
    initialSearch.chart === 'bar' ? 'bar' : 'line',
  );
  const [selectedSeriesKeys, setSelectedSeriesKeys] = useState<string[] | null>(
    () => parseSeriesParam(initialSearch.series),
  );
  const [showAllLegend, setShowAllLegend] = useState(false);
  const [showTable, setShowTable] = useState(false);

  const { dataset, isLoading, isFetching, isError, error, forceRefresh } =
    useCnmcProvinciasData();

  useEffect(() => {
    document.title =
      'CNMC · Datos Provinciales · Datos Oficiales API · Redes Moviles España';
    document.documentElement.classList.add('cnmc-no-scrollbar');
    return () => {
      document.documentElement.classList.remove('cnmc-no-scrollbar');
    };
  }, []);

  useEffect(() => {
    const el = document.getElementById(`cnmc-prov-service-tab-${activeService}`);
    const nav = el?.parentElement;
    if (!el || !nav || nav.scrollWidth <= nav.clientWidth) return;
    const left = el.offsetLeft - nav.offsetLeft;
    if (
      left < nav.scrollLeft ||
      left + el.offsetWidth > nav.scrollLeft + nav.clientWidth
    ) {
      nav.scrollTo({ left: Math.max(0, left - 12), behavior: 'smooth' });
    }
  }, [activeService, dataset]);

  const navTotals = useMemo(() => {
    const map = new Map<
      CnmcProvinciasServiceKey,
      { value: number | null; year: number; unit: string; prefix: string }
    >();
    if (!dataset) return map;
    for (const serviceKey of CNMC_PROVINCIAS_SERVICE_ORDER) {
      const def = CNMC_PROVINCIAS_SERVICE_META[serviceKey];
      const v = buildCnmcProvinciasEvolutionView(dataset.records, {
        service: serviceKey,
        territoryScope: 'spain',
      });
      const prefix =
        serviceKey === 'estaciones_base'
          ? '5G SA · '
          : serviceKey === 'accesos_instalados'
            ? 'FTTH · '
            : '';
      map.set(serviceKey, {
        value: v.headline.value,
        year: v.toYear,
        unit: def.unitShort,
        prefix,
      });
    }
    return map;
  }, [dataset]);

  const baseEvolutionView = useMemo(() => {
    if (!dataset) return null;
    return buildCnmcProvinciasEvolutionView(dataset.records, {
      service: activeService,
      measure,
      territoryScope,
      territoryName,
      groupBy,
      operatorFilter,
      techFilter,
      fromYear: requestedFromYear,
      toYear: requestedToYear,
      selectedSeriesKeys: null,
    });
  }, [
    dataset,
    activeService,
    measure,
    territoryScope,
    territoryName,
    groupBy,
    operatorFilter,
    techFilter,
    requestedFromYear,
    requestedToYear,
  ]);

  const effectiveSelectedKeys = useMemo<string[] | null>(() => {
    if (!baseEvolutionView) return null;
    if (selectedSeriesKeys !== null) {
      const valid = selectedSeriesKeys.filter((k) =>
        baseEvolutionView.allSeries.some((s) => s.key === k),
      );
      if (valid.length > 0) return valid;
    }
    if (baseEvolutionView.allSeries.length > DEFAULT_TOP_SERIES) {
      return baseEvolutionView.allSeries
        .slice(0, DEFAULT_TOP_SERIES)
        .map((s) => s.key);
    }
    return null;
  }, [baseEvolutionView, selectedSeriesKeys]);

  const evolutionView = useMemo(() => {
    if (!dataset) return null;
    return buildCnmcProvinciasEvolutionView(dataset.records, {
      service: activeService,
      measure,
      territoryScope,
      territoryName,
      groupBy,
      operatorFilter,
      techFilter,
      fromYear: requestedFromYear,
      toYear: requestedToYear,
      selectedSeriesKeys: effectiveSelectedKeys,
    });
  }, [
    dataset,
    activeService,
    measure,
    territoryScope,
    territoryName,
    groupBy,
    operatorFilter,
    techFilter,
    requestedFromYear,
    requestedToYear,
    effectiveSelectedKeys,
  ]);

  const rankingView = useMemo(() => {
    if (!dataset) return null;
    return buildCnmcProvinciasRankingView(dataset.records, {
      service: activeService,
      rankScope,
      measure,
      year: requestedYear,
      operatorFilter,
      techFilter,
    });
  }, [
    dataset,
    activeService,
    rankScope,
    measure,
    requestedYear,
    operatorFilter,
    techFilter,
  ]);

  const activeKeySet = useMemo(
    () =>
      new Set(
        evolutionView ? evolutionView.visibleSeries.map((s) => s.key) : [],
      ),
    [evolutionView],
  );

  function handleSelectService(nextService: CnmcProvinciasServiceKey) {
    if (nextService === activeService) return;
    setActiveService(nextService);
    setOperatorFilter('all');
    setTechFilter(
      CNMC_PROVINCIAS_SERVICE_META[nextService].defaultRankingFilter,
    );
    setGroupBy('operador');
    setSelectedSeriesKeys(null);
    setShowAllLegend(false);
    if (!CNMC_PROVINCIAS_SERVICE_META[nextService].supportsPenetration) {
      setMeasure('units');
    }
  }

  function handleTerritoryChange(raw: string) {
    const decoded = decodeTerritoryValue(raw);
    setTerritoryScope(decoded.scope);
    setTerritoryName(decoded.name);
    if (decoded.scope !== 'provincia') {
      setMeasure('units');
    }
    setSelectedSeriesKeys(null);
  }

  function handleRankScopeChange(nextScope: CnmcProvinciasRankScope) {
    setRankScope(nextScope);
    if (nextScope !== 'provincia') {
      setMeasure('units');
    }
  }

  function handleJumpToTerritory(targetKey: string) {
    setTerritoryScope(rankScope);
    setTerritoryName(targetKey);
    setViewMode('evolution');
    setShowTable(false);
    setSelectedSeriesKeys(null);
  }

  function handleToggleSeries(seriesKey: string) {
    if (!evolutionView) return;
    const current = evolutionView.visibleSeries.map((s) => s.key);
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
            Cargando Datos Provinciales de la CNMC…
          </p>
        </div>
      </main>
    );
  }

  if ((isError && !dataset) || !dataset || !evolutionView || !rankingView) {
    return (
      <main className="page-container cnmc-page">
        <div className="cnmc-card state-center-box">
          <AlertTriangle
            size={24}
            className="cnmc-error-icon"
            aria-hidden="true"
          />
          <p className="cnmc-state-title">
            No se pudieron cargar los Datos Provinciales de la CNMC
          </p>
          <p className="cnmc-state-sub">
            {error instanceof Error
              ? error.message
              : 'Error al consultar la API oficial y el respaldo estático.'}
          </p>
          <button
            type="button"
            id="cnmc-prov-retry-btn"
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
  const serviceDef = CNMC_PROVINCIAS_SERVICE_META[activeService];
  const isRanking = viewMode === 'ranking';
  const activeHeadline = isRanking
    ? rankingView.headline
    : evolutionView.headline;
  const activeMeasure = isRanking ? rankingView.measure : evolutionView.measure;
  const showPenetrationToggle = isRanking
    ? rankingView.canUsePenetration
    : evolutionView.canUsePenetration;

  const periodLabel =
    metadata.periodo?.replace(' - ', '–') ||
    `${evolutionView.availableYears[0]}–${evolutionView.availableYears[evolutionView.availableYears.length - 1]}`;

  const rankingFilterLabel = (() => {
    const parts: string[] = [];
    if (rankingView.techFilter !== 'all') {
      parts.push(formatProvinciasDimensionLabel(rankingView.techFilter));
    }
    if (rankingView.operatorFilter !== 'all') {
      parts.push(rankingView.operatorFilter);
    }
    return parts.join(' · ');
  })();

  const cardTitle = isRanking
    ? `${serviceDef.label} · ranking por ${rankScope === 'provincia' ? 'provincias' : 'CCAA'}${rankingFilterLabel ? ` · ${rankingFilterLabel}` : ''}`
    : `${serviceDef.label} · ${evolutionView.territoryLabel}${activeMeasure === 'penetration' ? ' · penetración' : ''}`;

  const totalSeries = evolutionView.allSeries.length;
  const legendSeries = showAllLegend
    ? evolutionView.allSeries
    : evolutionView.allSeries.slice(0, DEFAULT_TOP_SERIES);
  const hiddenExtraCount = Math.max(0, totalSeries - DEFAULT_TOP_SERIES);
  const activeExtraCount = evolutionView.allSeries
    .slice(DEFAULT_TOP_SERIES)
    .filter((s) => activeKeySet.has(s.key)).length;
  const isAllSeriesSelected =
    evolutionView.visibleSeries.length === totalSeries;

  const evoTableYearIdxs = [...evolutionView.years.keys()].reverse();
  const showEvoSumColumn =
    evolutionView.isAdditiveAcrossSeries &&
    evolutionView.visibleSeries.length > 1;

  const chartSeries = evolutionView.visibleSeries.map((s) => ({
    key: s.key,
    label: s.label,
    color: s.color,
    values: s.points.map((p) => p.value),
  }));

  const rankingChartItems = rankingView.rows.map((r) => ({
    key: r.key,
    label: r.label,
    value: r.value,
    secondaryLabel: r.ccaaLabel,
  }));

  return (
    <main className="page-container cnmc-page">
      <header className="cnmc-top">
        <h1 className="cnmc-title">CNMC · Datos Provinciales</h1>
        <p className="cnmc-subtitle">
          Telecomunicaciones por provincia y comunidad autónoma · {periodLabel}
        </p>
      </header>

      <div className="cnmc-layout">
        <nav
          className="cnmc-nav"
          aria-label="Servicios de Datos Provinciales CNMC"
        >
          {CNMC_PROVINCIAS_SERVICE_ORDER.map((serviceKey) => {
            const def = CNMC_PROVINCIAS_SERVICE_META[serviceKey];
            const isActive = serviceKey === activeService;
            const navTotal = navTotals.get(serviceKey);
            return (
              <button
                key={serviceKey}
                type="button"
                id={`cnmc-prov-service-tab-${serviceKey}`}
                className={`cnmc-nav-item${isActive ? ' is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => handleSelectService(serviceKey)}
              >
                <span className="cnmc-nav-label">{def.label}</span>
                {navTotal && (
                  <span className="cnmc-nav-sub">
                    {navTotal.prefix}
                    {formatProvinciasValue(
                      navTotal.value,
                      'units',
                      navTotal.unit,
                      true,
                    )}{' '}
                    · {navTotal.year}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <section
          id="cnmc-prov-main-card"
          className="cnmc-card cnmc-main"
          aria-labelledby="cnmc-prov-service-title"
        >
          <div className="cnmc-head">
            <div className="cnmc-head-copy">
              <h2 id="cnmc-prov-service-title" className="cnmc-metric-title">
                {cardTitle}
              </h2>
              <div className="cnmc-headline">
                <span className="cnmc-headline-value">
                  {formatProvinciasValue(
                    activeHeadline.value,
                    activeMeasure,
                    serviceDef.unitShort,
                    activeMeasure === 'penetration',
                  )}
                </span>
                <span className="cnmc-muted">
                  {activeMeasure === 'penetration'
                    ? activeHeadline.label
                    : activeHeadline.label}
                </span>
                {activeHeadline.yoyPct !== null &&
                  activeHeadline.prevYear !== null && (
                    <span className="cnmc-headline-delta">
                      <span
                        className={
                          activeHeadline.yoyPct >= 0 ? 'is-up' : 'is-down'
                        }
                      >
                        {activeHeadline.yoyPct >= 0 ? '▲' : '▼'}{' '}
                        {formatProvinciasDeltaPct(activeHeadline.yoyPct)}
                      </span>{' '}
                      <span className="cnmc-muted">
                        vs {activeHeadline.prevYear}
                      </span>
                    </span>
                  )}
              </div>
            </div>
            <button
              type="button"
              id="cnmc-prov-view-toggle"
              className="cnmc-link-btn"
              onClick={() => setShowTable((prev) => !prev)}
            >
              {showTable ? 'Ver gráfica' : 'Ver tabla'}
            </button>
          </div>

          <div className="cnmc-controls cnmc-controls-wrap">
            <div
              className="cnmc-segmented"
              role="group"
              aria-label="Modo de análisis"
            >
              <button
                type="button"
                id="cnmc-prov-view-evolution"
                aria-pressed={!isRanking}
                onClick={() => setViewMode('evolution')}
              >
                Evolución
              </button>
              <button
                type="button"
                id="cnmc-prov-view-ranking"
                aria-pressed={isRanking}
                onClick={() => setViewMode('ranking')}
              >
                Ranking
              </button>
            </div>

            {!isRanking && !showTable && (
              <div
                className="cnmc-segmented"
                role="group"
                aria-label="Tipo de gráfica"
              >
                {(['line', 'bar'] as const).map((mode) => {
                  const Icon = mode === 'bar' ? ChartColumn : ChartLine;
                  const label = mode === 'bar' ? 'Barras' : 'Líneas';
                  return (
                    <button
                      key={mode}
                      type="button"
                      id={`cnmc-prov-chart-mode-${mode}`}
                      aria-pressed={chartMode === mode}
                      aria-label={label}
                      title={label}
                      onClick={() => setChartMode(mode)}
                    >
                      <span className="cnmc-label-full">{label}</span>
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

            {!isRanking && (
              <select
                id="cnmc-prov-territory"
                className="cnmc-select"
                aria-label="Ámbito territorial"
                value={encodeTerritoryValue(territoryScope, territoryName)}
                onChange={(e) => handleTerritoryChange(e.target.value)}
              >
                <option value="spain:">España (Total)</option>
                <optgroup label="Comunidades Autónomas">
                  {dataset.ccaas.map((ca) => (
                    <option key={ca} value={`ccaa:${ca}`}>
                      {ca}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Provincias">
                  {dataset.provinces.map((p) => (
                    <option key={p} value={`provincia:${p}`}>
                      {p}
                    </option>
                  ))}
                </optgroup>
              </select>
            )}

            {isRanking && (
              <div
                className="cnmc-segmented"
                role="group"
                aria-label="Nivel territorial del ranking"
              >
                <button
                  type="button"
                  id="cnmc-prov-rank-scope-provincia"
                  aria-pressed={rankScope === 'provincia'}
                  onClick={() => handleRankScopeChange('provincia')}
                >
                  Provincias
                </button>
                <button
                  type="button"
                  id="cnmc-prov-rank-scope-ccaa"
                  aria-pressed={rankScope === 'ccaa'}
                  onClick={() => handleRankScopeChange('ccaa')}
                >
                  CCAA
                </button>
              </div>
            )}

            {!isRanking && serviceDef.supportsGroupBy && (
              <div
                className="cnmc-segmented"
                role="group"
                aria-label="Desglose de series"
              >
                <button
                  type="button"
                  id="cnmc-prov-group-operador"
                  aria-pressed={groupBy === 'operador'}
                  onClick={() => {
                    setGroupBy('operador');
                    setSelectedSeriesKeys(null);
                  }}
                >
                  Por operador
                </button>
                <button
                  type="button"
                  id="cnmc-prov-group-tecnologia"
                  aria-pressed={groupBy === 'tecnologia'}
                  onClick={() => {
                    setGroupBy('tecnologia');
                    setSelectedSeriesKeys(null);
                  }}
                >
                  Por tecnología
                </button>
              </div>
            )}

            {isRanking && serviceDef.subDimensionLabel && (
              <select
                id="cnmc-prov-rank-tech"
                className="cnmc-select"
                aria-label={serviceDef.subDimensionLabel}
                value={rankingView.techFilter}
                onChange={(e) => setTechFilter(e.target.value)}
              >
                {!serviceDef.requireSingleSubFilterInRanking && (
                  <option value="all">Todas</option>
                )}
                {rankingView.availableSubDimensions.map((sd) => (
                  <option key={sd} value={sd}>
                    {formatProvinciasDimensionLabel(sd)}
                  </option>
                ))}
              </select>
            )}

            {isRanking && serviceDef.hasOperatorDimension && (
              <select
                id="cnmc-prov-rank-operator"
                className="cnmc-select"
                aria-label="Filtrar por operador"
                value={rankingView.operatorFilter}
                onChange={(e) => setOperatorFilter(e.target.value)}
              >
                <option value="all">Todos los operadores</option>
                {rankingView.availableOperators.map((op) => (
                  <option key={op} value={op}>
                    {op}
                  </option>
                ))}
              </select>
            )}

            {!isRanking &&
              serviceDef.supportsGroupBy &&
              groupBy === 'operador' && (
                <select
                  id="cnmc-prov-evo-tech"
                  className="cnmc-select"
                  aria-label="Tecnología BAF"
                  value={evolutionView.techFilter}
                  onChange={(e) => {
                    setTechFilter(e.target.value);
                    setSelectedSeriesKeys(null);
                  }}
                >
                  <option value="all">Todas las tecnologías</option>
                  {evolutionView.availableSubDimensions.map((sd) => (
                    <option key={sd} value={sd}>
                      {formatProvinciasDimensionLabel(sd)}
                    </option>
                  ))}
                </select>
              )}

            {!isRanking &&
              serviceDef.supportsGroupBy &&
              groupBy === 'tecnologia' && (
                <select
                  id="cnmc-prov-evo-operator"
                  className="cnmc-select"
                  aria-label="Operador"
                  value={evolutionView.operatorFilter}
                  onChange={(e) => {
                    setOperatorFilter(e.target.value);
                    setSelectedSeriesKeys(null);
                  }}
                >
                  <option value="all">Todos los operadores</option>
                  {evolutionView.availableOperators.map((op) => (
                    <option key={op} value={op}>
                      {op}
                    </option>
                  ))}
                </select>
              )}

            {showPenetrationToggle && (
              <div
                className="cnmc-segmented"
                role="group"
                aria-label="Medida"
              >
                <button
                  type="button"
                  id="cnmc-prov-measure-units"
                  aria-pressed={activeMeasure === 'units'}
                  onClick={() => setMeasure('units')}
                >
                  Unidades
                </button>
                <button
                  type="button"
                  id="cnmc-prov-measure-penetration"
                  aria-pressed={activeMeasure === 'penetration'}
                  onClick={() => setMeasure('penetration')}
                >
                  Penetración (%)
                </button>
              </div>
            )}

            <span className="cnmc-spacer" />

            {isRanking ? (
              <div className="cnmc-range">
                <label htmlFor="cnmc-prov-rank-year" className="sr-only">
                  Año del ranking
                </label>
                <select
                  id="cnmc-prov-rank-year"
                  aria-label="Año del ranking"
                  value={rankingView.year}
                  onChange={(e) => setRequestedYear(Number(e.target.value))}
                >
                  {[...rankingView.availableYears].reverse().map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="cnmc-range">
                <select
                  id="cnmc-prov-year-from"
                  aria-label="Desde el año"
                  value={evolutionView.fromYear}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setRequestedFromYear(next);
                    if (next > evolutionView.toYear) setRequestedToYear(next);
                  }}
                >
                  {evolutionView.availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <span aria-hidden="true">–</span>
                <select
                  id="cnmc-prov-year-to"
                  aria-label="Hasta el año"
                  value={evolutionView.toYear}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setRequestedToYear(next);
                    if (next < evolutionView.fromYear) setRequestedFromYear(next);
                  }}
                >
                  {evolutionView.availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {!isRanking ? (
            showTable ? (
              <div className="cnmc-table-block">
                <div className="cnmc-table-scroll">
                  <table className="cnmc-table">
                    <thead>
                      <tr>
                        <th scope="col">Año</th>
                        {evolutionView.visibleSeries.map((s) => (
                          <th key={s.key} scope="col">
                            <span
                              className="cnmc-dot"
                              style={{ backgroundColor: s.color }}
                              aria-hidden="true"
                            />
                            {s.label}
                          </th>
                        ))}
                        {showEvoSumColumn && <th scope="col">Suma</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {evoTableYearIdxs.map((idx) => {
                        let sum: number | null = null;
                        if (showEvoSumColumn) {
                          for (const s of evolutionView.visibleSeries) {
                            const v = s.points[idx]?.value;
                            if (v !== null && v !== undefined) {
                              sum = (sum ?? 0) + v;
                            }
                          }
                        }
                        return (
                          <tr key={evolutionView.years[idx]}>
                            <td>{evolutionView.years[idx]}</td>
                            {evolutionView.visibleSeries.map((s) => (
                              <td key={s.key}>
                                {formatProvinciasValue(
                                  s.points[idx]?.value ?? null,
                                  activeMeasure,
                                  serviceDef.unitShort,
                                  activeMeasure === 'penetration',
                                )}
                              </td>
                            ))}
                            {showEvoSumColumn && (
                              <td className="is-sum">
                                {formatProvinciasValue(
                                  sum,
                                  activeMeasure,
                                  serviceDef.unitShort,
                                  activeMeasure === 'penetration',
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="cnmc-table-note">
                  {activeMeasure === 'penetration'
                    ? 'Tasa de penetración oficial publicada por la CNMC (%).'
                    : `Valores en ${serviceDef.unitLabel.toLowerCase()}.`}
                  {!evolutionView.isAdditiveAcrossSeries &&
                    ' No se muestra suma porque las tecnologías pueden solaparse en un mismo emplazamiento o inmueble.'}
                </p>
              </div>
            ) : (
              <div className="cnmc-chart">
                <CnmcTimeSeriesChart
                  svgId="cnmc-prov-chart-svg"
                  ariaLabel={`Gráfica de ${serviceDef.label} en ${evolutionView.territoryLabel} entre ${evolutionView.fromYear} y ${evolutionView.toYear}.`}
                  periods={evolutionView.years.map(String)}
                  series={chartSeries}
                  chartMode={chartMode}
                  barLayout={
                    evolutionView.isAdditiveAcrossSeries ? 'stacked' : 'grouped'
                  }
                  showSumInTooltip={evolutionView.isAdditiveAcrossSeries}
                  formatAxisTick={(val) =>
                    formatProvinciasAxisTick(val, activeMeasure)
                  }
                  formatTooltipValue={(val) =>
                    formatProvinciasValue(
                      val,
                      activeMeasure,
                      serviceDef.unitShort,
                      true,
                    )
                  }
                />
              </div>
            )
          ) : showTable ? (
            <div className="cnmc-table-block">
              <div className="cnmc-table-scroll">
                <table className="cnmc-table">
                  <thead>
                    <tr>
                      <th scope="col">
                        {rankScope === 'provincia' ? 'Provincia' : 'CCAA'}
                      </th>
                      <th scope="col">#</th>
                      <th scope="col">
                        {activeMeasure === 'penetration'
                          ? 'Penetración (%)'
                          : serviceDef.unitLabel}
                      </th>
                      {activeMeasure === 'units' && <th scope="col">Cuota</th>}
                      <th scope="col">Var. anual</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rankingView.rows.map((row, idx) => (
                      <tr key={row.key}>
                        <td>
                          <button
                            type="button"
                            className="cnmc-link-btn"
                            onClick={() => handleJumpToTerritory(row.key)}
                          >
                            {row.label}
                          </button>
                        </td>
                        <td>{idx + 1}</td>
                        <td>
                          {formatProvinciasValue(
                            row.value,
                            activeMeasure,
                            serviceDef.unitShort,
                            activeMeasure === 'penetration',
                          )}
                        </td>
                        {activeMeasure === 'units' && (
                          <td>
                            {row.sharePct !== null
                              ? `${row.sharePct.toFixed(1).replace('.', ',')}%`
                              : '—'}
                          </td>
                        )}
                        <td>
                          {row.yoyPct !== null ? (
                            <span
                              className={
                                row.yoyPct >= 0
                                  ? 'cnmc-delta-up'
                                  : 'cnmc-delta-down'
                              }
                            >
                              {row.yoyPct >= 0 ? '+' : '−'}
                              {formatProvinciasDeltaPct(row.yoyPct)}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="cnmc-table-note">
                Pulsa cualquier{' '}
                {rankScope === 'provincia' ? 'provincia' : 'CCAA'} para ver su
                evolución anual.
              </p>
            </div>
          ) : (
            <CnmcRankingChart
              items={rankingChartItems}
              scopeLabel={rankScope === 'provincia' ? 'Provincia' : 'CCAA'}
              formatValue={(val) =>
                formatProvinciasValue(
                  val,
                  activeMeasure,
                  serviceDef.unitShort,
                  true,
                )
              }
              barColor={rankingView.barColor}
              onSelectTerritory={handleJumpToTerritory}
            />
          )}

          {!isRanking && (
            <>
              <div className="cnmc-legend-head">
                <span>
                  Series · valor en {evolutionView.toYear}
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
                        {formatProvinciasValue(
                          s.endValue,
                          activeMeasure,
                          serviceDef.unitShort,
                          true,
                        )}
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
                      id="cnmc-prov-legend-more"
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
                      id="cnmc-prov-series-select-all"
                      className="cnmc-link-btn"
                      onClick={() => {
                        setSelectedSeriesKeys(
                          evolutionView.allSeries.map((s) => s.key),
                        );
                        setShowAllLegend(true);
                      }}
                    >
                      Activar todas
                    </button>
                  ) : (
                    hiddenExtraCount > 0 && (
                      <button
                        type="button"
                        id="cnmc-prov-series-select-top"
                        className="cnmc-link-btn"
                        onClick={() =>
                          setSelectedSeriesKeys(
                            evolutionView.allSeries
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
            </>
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
                    id="cnmc-prov-fallback-note"
                    className="cnmc-fallback-note"
                    title={dataset.liveError || undefined}
                  >
                    {dataset.source === 'cache'
                      ? 'Copia en caché'
                      : 'Copia de respaldo'}
                  </span>{' '}
                  <button
                    type="button"
                    id="cnmc-prov-retry-live-btn"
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
              id="cnmc-prov-export-csv"
              className="cnmc-link-btn"
              onClick={() =>
                isRanking
                  ? exportProvinciasRankingCsv(rankingView)
                  : exportProvinciasEvolutionCsv(evolutionView)
              }
            >
              Descargar CSV
            </button>
          </footer>
        </section>
      </div>
    </main>
  );
}
