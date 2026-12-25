import type {
  CnmcChartMode,
  CnmcMarketFilter,
  CnmcMetricKey,
  CnmcRouteSearch,
} from '../types/cnmc';
import type {
  CnmcInfra5gChartMode,
  CnmcInfra5gContractFilter,
  CnmcInfra5gGroupBy,
  CnmcInfra5gMetricKey,
  CnmcInfra5gRouteSearch,
} from '../types/cnmcInfra5g';
import type {
  CnmcProvinciasChartMode,
  CnmcProvinciasGroupBy,
  CnmcProvinciasMeasure,
  CnmcProvinciasRankScope,
  CnmcProvinciasRouteSearch,
  CnmcProvinciasServiceKey,
  CnmcProvinciasTerritoryScope,
  CnmcProvinciasViewMode,
} from '../types/cnmcProvincias';

const VALID_METRICS = new Set<string>([
  'ingresos_por_operador',
  'ingresos',
  'inversiones_por_operador',
  'gastos_por_operador',
  'empleados_por_operador',
  'paquetes',
]);

const VALID_MARKETS = new Set<string>(['all', 'minorista', 'mayorista']);

const VALID_CHART_MODES = new Set<string>(['line', 'area', 'bar', 'indexed']);

const VALID_INFRA5G_METRICS = new Set<string>([
  'estaciones_base',
  'nodos_radio',
  'lineas_o_accesos',
  'trafico_de_datos',
]);

const VALID_INFRA5G_GROUPS = new Set<string>(['operador', 'dimension']);

const VALID_INFRA5G_CONTRACTS = new Set<string>(['all', 'Pospago', 'Prepago']);

const VALID_SIMPLE_CHARTS = new Set<string>(['line', 'bar']);

const VALID_PROVINCIAS_SERVICES = new Set<string>([
  'estaciones_base',
  'telefonia_movil',
  'banda_ancha_fija',
  'accesos_instalados',
  'telefonia_fija',
  'servicios_audiovisuales',
  'banda_ancha_mayorista',
]);

const VALID_PROVINCIAS_VIEWS = new Set<string>(['evolution', 'ranking']);
const VALID_PROVINCIAS_MEASURES = new Set<string>(['units', 'penetration']);
const VALID_PROVINCIAS_SCOPES = new Set<string>(['spain', 'ccaa', 'provincia']);
const VALID_PROVINCIAS_RANK_SCOPES = new Set<string>(['provincia', 'ccaa']);
const VALID_PROVINCIAS_GROUPS = new Set<string>(['operador', 'tecnologia']);

function parseYearParam(raw: unknown): number | undefined {
  if (
    typeof raw === 'number' &&
    Number.isInteger(raw) &&
    raw >= 1990 &&
    raw <= 2100
  ) {
    return raw;
  }
  if (typeof raw === 'string' && /^\d{4}$/.test(raw.trim())) {
    const parsed = Number.parseInt(raw.trim(), 10);
    if (parsed >= 1990 && parsed <= 2100) {
      return parsed;
    }
  }
  return undefined;
}

function parseQuarterParam(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toUpperCase();
  return /^\d{4}T[1-4]$/.test(cleaned) ? cleaned : undefined;
}

export function validateCnmcSearch(
  search: Record<string, unknown>,
): CnmcRouteSearch {
  const result: CnmcRouteSearch = {};

  if (typeof search.metric === 'string' && VALID_METRICS.has(search.metric)) {
    result.metric = search.metric as CnmcMetricKey;
  }

  const from = parseYearParam(search.from);
  if (from !== undefined) {
    result.from = from;
  }

  const to = parseYearParam(search.to);
  if (to !== undefined) {
    result.to = to;
  }

  if (typeof search.market === 'string' && VALID_MARKETS.has(search.market)) {
    result.market = search.market as CnmcMarketFilter;
  }

  if (typeof search.chart === 'string' && VALID_CHART_MODES.has(search.chart)) {
    result.chart = search.chart as CnmcChartMode;
  }

  if (typeof search.series === 'string' && search.series.trim().length > 0) {
    result.series = search.series.trim();
  }

  if (search.total === '0' || search.total === '1') {
    result.total = search.total;
  }

  return result;
}

export function validateCnmcInfra5gSearch(
  search: Record<string, unknown>,
): CnmcInfra5gRouteSearch {
  const result: CnmcInfra5gRouteSearch = {};

  if (
    typeof search.metric === 'string' &&
    VALID_INFRA5G_METRICS.has(search.metric)
  ) {
    result.metric = search.metric as CnmcInfra5gMetricKey;
  }

  if (
    typeof search.groupBy === 'string' &&
    VALID_INFRA5G_GROUPS.has(search.groupBy)
  ) {
    result.groupBy = search.groupBy as CnmcInfra5gGroupBy;
  }

  if (typeof search.tech === 'string' && search.tech.trim().length > 0) {
    result.tech = search.tech.trim();
  }

  if (typeof search.freq === 'string' && search.freq.trim().length > 0) {
    result.freq = search.freq.trim();
  }

  if (
    typeof search.contract === 'string' &&
    VALID_INFRA5G_CONTRACTS.has(search.contract)
  ) {
    result.contract = search.contract as CnmcInfra5gContractFilter;
  }

  if (
    typeof search.operator === 'string' &&
    search.operator.trim().length > 0
  ) {
    result.operator = search.operator.trim();
  }

  const from = parseQuarterParam(search.from);
  if (from !== undefined) result.from = from;

  const to = parseQuarterParam(search.to);
  if (to !== undefined) result.to = to;

  if (
    typeof search.chart === 'string' &&
    VALID_SIMPLE_CHARTS.has(search.chart)
  ) {
    result.chart = search.chart as CnmcInfra5gChartMode;
  }

  if (typeof search.series === 'string' && search.series.trim().length > 0) {
    result.series = search.series.trim();
  }

  return result;
}

export function validateCnmcProvinciasSearch(
  search: Record<string, unknown>,
): CnmcProvinciasRouteSearch {
  const result: CnmcProvinciasRouteSearch = {};

  if (
    typeof search.service === 'string' &&
    VALID_PROVINCIAS_SERVICES.has(search.service)
  ) {
    result.service = search.service as CnmcProvinciasServiceKey;
  }

  if (
    typeof search.view === 'string' &&
    VALID_PROVINCIAS_VIEWS.has(search.view)
  ) {
    result.view = search.view as CnmcProvinciasViewMode;
  }

  if (
    typeof search.measure === 'string' &&
    VALID_PROVINCIAS_MEASURES.has(search.measure)
  ) {
    result.measure = search.measure as CnmcProvinciasMeasure;
  }

  if (
    typeof search.scope === 'string' &&
    VALID_PROVINCIAS_SCOPES.has(search.scope)
  ) {
    result.scope = search.scope as CnmcProvinciasTerritoryScope;
  }

  if (
    typeof search.territory === 'string' &&
    search.territory.trim().length > 0
  ) {
    result.territory = search.territory.trim();
  }

  if (
    typeof search.rankScope === 'string' &&
    VALID_PROVINCIAS_RANK_SCOPES.has(search.rankScope)
  ) {
    result.rankScope = search.rankScope as CnmcProvinciasRankScope;
  }

  if (
    typeof search.groupBy === 'string' &&
    VALID_PROVINCIAS_GROUPS.has(search.groupBy)
  ) {
    result.groupBy = search.groupBy as CnmcProvinciasGroupBy;
  }

  if (
    typeof search.operator === 'string' &&
    search.operator.trim().length > 0
  ) {
    result.operator = search.operator.trim();
  }

  if (typeof search.tech === 'string' && search.tech.trim().length > 0) {
    result.tech = search.tech.trim();
  }

  const year = parseYearParam(search.year);
  if (year !== undefined) result.year = year;

  const from = parseYearParam(search.from);
  if (from !== undefined) result.from = from;

  const to = parseYearParam(search.to);
  if (to !== undefined) result.to = to;

  if (
    typeof search.chart === 'string' &&
    VALID_SIMPLE_CHARTS.has(search.chart)
  ) {
    result.chart = search.chart as CnmcProvinciasChartMode;
  }

  if (typeof search.series === 'string' && search.series.trim().length > 0) {
    result.series = search.series.trim();
  }

  return result;
}
