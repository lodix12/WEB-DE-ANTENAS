import type {
  CnmcChartMode,
  CnmcMarketFilter,
  CnmcMetricKey,
  CnmcRouteSearch,
} from '../types/cnmc';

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
