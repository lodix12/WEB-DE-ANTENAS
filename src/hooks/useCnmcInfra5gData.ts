import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CNMC_INFRA5G_DEFAULT_TECH_ORDER,
  CNMC_INFRA5G_FREQ_ORDER,
  CNMC_INFRA5G_METRIC_META,
  CNMC_INFRA5G_NA_KEY,
  resolveCnmcInfra5gColor,
  type CnmcInfra5gContractFilter,
  type CnmcInfra5gDatasetPayload,
  type CnmcInfra5gGroupBy,
  type CnmcInfra5gMetricKey,
  type CnmcInfra5gPoint,
  type CnmcInfra5gRecord,
  type CnmcInfra5gSeries,
  type CnmcInfra5gViewModel,
} from '../types/cnmcInfra5g';
import {
  escapeCnmcCsvCell,
  triggerCnmcBlobDownload,
} from '../utils/cnmcCkanCore';
import {
  fetchCnmcInfra5gDataset,
  parseQuarterSortKey,
} from '../utils/cnmcInfra5gApi';

export const CNMC_INFRA5G_QUERY_KEY = ['cnmc-infraestructuras-5g'] as const;

const ES_INT_FORMAT = new Intl.NumberFormat('es-ES', {
  useGrouping: 'always',
  maximumFractionDigits: 0,
});

const ES_DEC1_FORMAT = new Intl.NumberFormat('es-ES', {
  useGrouping: 'always',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const ES_DEC2_FORMAT = new Intl.NumberFormat('es-ES', {
  useGrouping: 'always',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function compareQuarters(a: string, b: string): number {
  const ka = parseQuarterSortKey(a) ?? 0;
  const kb = parseQuarterSortKey(b) ?? 0;
  return ka - kb;
}

export function previousYearQuarter(quarter: string): string | null {
  const match = /^(\d{4})T([1-4])$/.exec(quarter.trim().toUpperCase());
  if (!match) return null;
  const year = Number.parseInt(match[1], 10);
  const q = match[2];
  return `${year - 1}T${q}`;
}

export function getInfra5gAvailableQuarters(
  records: readonly CnmcInfra5gRecord[],
  metric: CnmcInfra5gMetricKey,
): string[] {
  const set = new Set<string>();
  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    if (rec[metric] !== null) {
      set.add(rec.trimestre);
    }
  }
  return Array.from(set).sort(compareQuarters);
}

export function getInfra5gAvailableOperators(
  records: readonly CnmcInfra5gRecord[],
  metric: CnmcInfra5gMetricKey,
): string[] {
  const set = new Set<string>();
  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    if (rec[metric] !== null && rec.operador !== CNMC_INFRA5G_NA_KEY) {
      set.add(rec.operador);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
}

export function getInfra5gAvailableFrequencies(
  records: readonly CnmcInfra5gRecord[],
): string[] {
  const set = new Set<string>();
  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    if (
      rec.nodos_radio !== null &&
      rec.frecuencia !== CNMC_INFRA5G_NA_KEY
    ) {
      set.add(rec.frecuencia);
    }
  }
  const orderIndex = new Map<string, number>();
  CNMC_INFRA5G_FREQ_ORDER.forEach((f, idx) => orderIndex.set(f, idx));
  return Array.from(set).sort((a, b) => {
    const ia = orderIndex.get(a) ?? 999;
    const ib = orderIndex.get(b) ?? 999;
    if (ia !== ib) return ia - ib;
    return a.localeCompare(b, 'es');
  });
}

export function clampQuarterRange(
  requestedFrom: string | undefined,
  requestedTo: string | undefined,
  availableQuarters: readonly string[],
): { fromQuarter: string; toQuarter: string } {
  if (availableQuarters.length === 0) {
    return { fromQuarter: '', toQuarter: '' };
  }
  const minQ = availableQuarters[0];
  const maxQ = availableQuarters[availableQuarters.length - 1];
  const minKey = parseQuarterSortKey(minQ) ?? 0;
  const maxKey = parseQuarterSortKey(maxQ) ?? 0;

  let fromQuarter = minQ;
  if (requestedFrom) {
    const fk = parseQuarterSortKey(requestedFrom);
    if (fk !== null) {
      if (fk <= minKey) fromQuarter = minQ;
      else if (fk >= maxKey) fromQuarter = maxQ;
      else {
        fromQuarter =
          availableQuarters.find((q) => (parseQuarterSortKey(q) ?? 0) >= fk) ??
          minQ;
      }
    }
  }

  let toQuarter = maxQ;
  if (requestedTo) {
    const tk = parseQuarterSortKey(requestedTo);
    if (tk !== null) {
      if (tk <= minKey) toQuarter = minQ;
      else if (tk >= maxKey) toQuarter = maxQ;
      else {
        toQuarter =
          availableQuarters.findLast(
            (q) => (parseQuarterSortKey(q) ?? 0) <= tk,
          ) ?? maxQ;
      }
    }
  }

  if (compareQuarters(fromQuarter, toQuarter) > 0) {
    return { fromQuarter: toQuarter, toQuarter: fromQuarter };
  }
  return { fromQuarter, toQuarter };
}

export interface BuildCnmcInfra5gViewOptions {
  metric: CnmcInfra5gMetricKey;
  groupBy: CnmcInfra5gGroupBy;
  techFilter?: string;
  freqFilter?: string;
  contractFilter?: CnmcInfra5gContractFilter;
  operatorFilter?: string;
  fromQuarter?: string;
  toQuarter?: string;
  selectedSeriesKeys?: readonly string[] | null;
}

export function buildCnmcInfra5gView(
  records: readonly CnmcInfra5gRecord[],
  options: BuildCnmcInfra5gViewOptions,
): CnmcInfra5gViewModel {
  const metricDef = CNMC_INFRA5G_METRIC_META[options.metric];
  const availableQuarters = getInfra5gAvailableQuarters(records, options.metric);
  const availableOperators = getInfra5gAvailableOperators(
    records,
    options.metric,
  );
  const availableFrequencies = getInfra5gAvailableFrequencies(records);

  const { fromQuarter, toQuarter } = clampQuarterRange(
    options.fromQuarter,
    options.toQuarter,
    availableQuarters,
  );

  const fromKey = parseQuarterSortKey(fromQuarter) ?? 0;
  const toKey = parseQuarterSortKey(toQuarter) ?? 0;
  const quarters = availableQuarters.filter((q) => {
    const k = parseQuarterSortKey(q) ?? 0;
    return k >= fromKey && k <= toKey;
  });

  // Resolver filtros efectivos respetando las reglas de no-solapamiento
  const effectiveTech =
    options.metric === 'nodos_radio'
      ? '5G'
      : options.techFilter &&
          metricDef.availableTechFilters.includes(options.techFilter)
        ? options.techFilter
        : metricDef.defaultTechFilter;

  const effectiveFreq =
    options.metric === 'nodos_radio' &&
    options.freqFilter &&
    (options.freqFilter === 'all' ||
      availableFrequencies.includes(options.freqFilter))
      ? options.freqFilter
      : 'all';

  const effectiveContract: CnmcInfra5gContractFilter =
    metricDef.supportsContract && options.contractFilter
      ? options.contractFilter
      : 'all';

  const effectiveOperator =
    options.groupBy === 'dimension' &&
    options.operatorFilter &&
    (options.operatorFilter === 'all' ||
      availableOperators.includes(options.operatorFilter))
      ? options.operatorFilter
      : 'all';

  // Regla de aditividad:
  // - Por operador (para una tecnología discreta o métrica aditiva): SÍ se puede sumar el sector.
  // - Por dimensión en estaciones_base o lineas_o_accesos (4G vs 5G): NO se puede sumar (solapan).
  const isAdditiveAcrossSeries =
    options.groupBy === 'operador' || metricDef.additiveAcrossDimension;

  // Para evitar sumar 4G+5G cuando un usuario selecciona todos los operadores en modo dimensión,
  // recolectamos las series por (seriesKey, quarter)
  const seriesByQuarter = new Map<string, Map<string, number>>();
  const quarterSetForCalc = new Set<string>(availableQuarters);

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const val = rec[options.metric];
    if (val === null) continue;
    if (!quarterSetForCalc.has(rec.trimestre)) continue;

    if (
      metricDef.supportsContract &&
      effectiveContract !== 'all' &&
      rec.tipoDeContrato !== effectiveContract
    ) {
      continue;
    }

    if (options.groupBy === 'operador') {
      if (options.metric === 'nodos_radio') {
        if (effectiveFreq !== 'all' && rec.frecuencia !== effectiveFreq) {
          continue;
        }
      } else if (effectiveTech !== 'all' && rec.tecnologia !== effectiveTech) {
        continue;
      }
    } else {
      if (effectiveOperator !== 'all' && rec.operador !== effectiveOperator) {
        continue;
      }
    }

    const seriesKey =
      options.groupBy === 'operador'
        ? rec.operador
        : metricDef.dimensionField === 'frecuencia'
          ? rec.frecuencia
          : rec.tecnologia;

    if (seriesKey === CNMC_INFRA5G_NA_KEY) continue;

    let qMap = seriesByQuarter.get(seriesKey);
    if (!qMap) {
      qMap = new Map<string, number>();
      seriesByQuarter.set(seriesKey, qMap);
    }
    qMap.set(rec.trimestre, (qMap.get(rec.trimestre) ?? 0) + val);
  }

  const orderedKeys = Array.from(seriesByQuarter.keys())
    .filter((key) => {
      const qm = seriesByQuarter.get(key)!;
      return quarters.some((q) => qm.has(q));
    })
    .sort((a, b) => {
      if (options.groupBy === 'dimension') {
        const orderList =
          metricDef.dimensionField === 'frecuencia'
            ? CNMC_INFRA5G_FREQ_ORDER
            : CNMC_INFRA5G_DEFAULT_TECH_ORDER;
        const ia = orderList.indexOf(a);
        const ib = orderList.indexOf(b);
        if (ia !== -1 || ib !== -1) {
          if (ia === -1) return 1;
          if (ib === -1) return -1;
          return ia - ib;
        }
      }
      const mapA = seriesByQuarter.get(a)!;
      const mapB = seriesByQuarter.get(b)!;
      const endA = mapA.get(toQuarter) ?? -1;
      const endB = mapB.get(toQuarter) ?? -1;
      if (endA !== endB) return endB - endA;

      let maxA = 0;
      let maxB = 0;
      for (const q of quarters) {
        const va = mapA.get(q);
        if (va !== undefined && va > maxA) maxA = va;
        const vb = mapB.get(q);
        if (vb !== undefined && vb > maxB) maxB = vb;
      }
      if (maxA !== maxB) return maxB - maxA;
      return a.localeCompare(b, 'es');
    });

  // Totales por trimestre (solo significativos cuando isAdditiveAcrossSeries === true)
  const totalsByQuarter = new Map<string, number>();
  if (isAdditiveAcrossSeries) {
    for (let i = 0; i < availableQuarters.length; i++) {
      const q = availableQuarters[i];
      let sum = 0;
      let hasAny = false;
      for (let s = 0; s < orderedKeys.length; s++) {
        const val = seriesByQuarter.get(orderedKeys[s])?.get(q);
        if (val !== undefined) {
          sum += val;
          hasAny = true;
        }
      }
      if (hasAny) {
        totalsByQuarter.set(q, sum);
      }
    }
  }

  // Referencia de comparación interanual (mismo trimestre año anterior), con fallback al trimestre previo
  const toIdx = availableQuarters.indexOf(toQuarter);
  const yearAgoQ = previousYearQuarter(toQuarter);
  const hasYearAgo = yearAgoQ !== null && availableQuarters.includes(yearAgoQ);
  const fallbackPrevQ = toIdx > 0 ? availableQuarters[toIdx - 1] : null;
  const compareQuarter = hasYearAgo ? yearAgoQ : fallbackPrevQ;

  let fallbackColorIdx = 0;
  const allSeries: CnmcInfra5gSeries[] = orderedKeys.map((key) => {
    const color = resolveCnmcInfra5gColor(key, fallbackColorIdx);
    fallbackColorIdx += 1;
    const qMap = seriesByQuarter.get(key)!;

    let maxValue = 0;
    const points: CnmcInfra5gPoint[] = quarters.map((q) => {
      const rawVal = qMap.get(q);
      const value = rawVal !== undefined ? rawVal : null;
      if (value !== null && value > maxValue) {
        maxValue = value;
      }

      const yoyQ = previousYearQuarter(q);
      const prevVal = yoyQ !== null ? (qMap.get(yoyQ) ?? null) : null;
      const yoyPct =
        value !== null && prevVal !== null && prevVal !== 0
          ? ((value - prevVal) / Math.abs(prevVal)) * 100
          : null;

      const qTotal = isAdditiveAcrossSeries
        ? (totalsByQuarter.get(q) ?? null)
        : null;
      const sharePct =
        value !== null && qTotal !== null && qTotal > 0
          ? (value / qTotal) * 100
          : null;

      return { quarter: q, value, yoyPct, sharePct };
    });

    const endValue = qMap.get(toQuarter) ?? null;
    return {
      key,
      label: key,
      color,
      points,
      endValue,
      maxValue,
    };
  });

  const requestedSet =
    options.selectedSeriesKeys && options.selectedSeriesKeys.length > 0
      ? new Set(options.selectedSeriesKeys)
      : null;
  const filteredVisible = requestedSet
    ? allSeries.filter((s) => requestedSet.has(s.key))
    : allSeries;
  const visibleSeries =
    filteredVisible.length > 0 ? filteredVisible : allSeries;

  const totalPoints = quarters.map((q) => ({
    quarter: q,
    value: isAdditiveAcrossSeries ? (totalsByQuarter.get(q) ?? null) : null,
  }));

  // Titular y variación interanual:
  // Si no es aditiva (comparación por tecnología en estaciones_base o líneas),
  // mostrar explícitamente el valor de 5G (nunca la suma 4G + 5G).
  let headlineValue: number | null = null;
  let headlinePrev: number | null = null;
  let headlineLabel = `en ${toQuarter}`;

  if (isAdditiveAcrossSeries) {
    headlineValue = totalsByQuarter.get(toQuarter) ?? null;
    headlinePrev =
      compareQuarter !== null
        ? (totalsByQuarter.get(compareQuarter) ?? null)
        : null;
  } else {
    const fiveGSeries =
      seriesByQuarter.get('5G') ??
      (orderedKeys.length > 0 ? seriesByQuarter.get(orderedKeys[0]) : undefined);
    const fiveGName = seriesByQuarter.has('5G') ? '5G' : orderedKeys[0] ?? '';
    headlineValue = fiveGSeries?.get(toQuarter) ?? null;
    headlinePrev =
      compareQuarter !== null
        ? (fiveGSeries?.get(compareQuarter) ?? null)
        : null;
    headlineLabel = fiveGName ? `en ${fiveGName} · ${toQuarter}` : `en ${toQuarter}`;
  }

  const comparePct =
    headlineValue !== null && headlinePrev !== null && headlinePrev !== 0
      ? ((headlineValue - headlinePrev) / Math.abs(headlinePrev)) * 100
      : null;

  return {
    metric: metricDef,
    groupBy: options.groupBy,
    techFilter: effectiveTech,
    freqFilter: effectiveFreq,
    contractFilter: effectiveContract,
    operatorFilter: effectiveOperator,
    availableQuarters,
    availableOperators,
    availableFrequencies,
    quarters,
    fromQuarter,
    toQuarter,
    isAdditiveAcrossSeries,
    allSeries,
    visibleSeries,
    totalPoints,
    headline: {
      value: headlineValue,
      label: headlineLabel,
      compareQuarter: comparePct !== null ? compareQuarter : null,
      comparePct,
    },
  };
}

export function formatInfra5gValueCompact(
  value: number | null,
  metricKey: CnmcInfra5gMetricKey,
  withUnit = true,
): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const def = CNMC_INFRA5G_METRIC_META[metricKey];
  const formatted =
    def.decimals > 0 && Math.abs(value) < 1000
      ? ES_DEC1_FORMAT.format(value)
      : ES_INT_FORMAT.format(Math.round(value));
  return withUnit ? `${formatted} ${def.unitShort}` : formatted;
}

export function formatInfra5gAxisTick(
  value: number,
  metricKey: CnmcInfra5gMetricKey,
): string {
  if (!Number.isFinite(value) || Math.abs(value) < 1e-9) return '0';
  const abs = Math.abs(value);
  const def = CNMC_INFRA5G_METRIC_META[metricKey];
  if (abs >= 1_000_000) {
    const mVal = value / 1_000_000;
    return Math.abs(mVal - Math.round(mVal)) < 0.05
      ? `${ES_INT_FORMAT.format(Math.round(mVal))} M`
      : `${ES_DEC1_FORMAT.format(mVal)} M`;
  }
  if (abs >= 10_000) {
    return `${ES_INT_FORMAT.format(Math.round(value / 1_000))} k`;
  }
  if (def.decimals > 0 && abs < 100) {
    return ES_DEC1_FORMAT.format(value);
  }
  return ES_INT_FORMAT.format(Math.round(value));
}

export function formatInfra5gDeltaPct(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '—';
  return `${ES_DEC2_FORMAT.format(Math.abs(pct))}%`;
}

export function buildCnmcInfra5gCsvContent(view: CnmcInfra5gViewModel): string {
  const header = [
    'Trimestre',
    ...view.visibleSeries.map((s) => `${s.label} (${view.metric.unitShort})`),
    ...(view.isAdditiveAcrossSeries
      ? [`Total (${view.metric.unitShort})`]
      : []),
  ];

  const lines: string[] = [header.map(escapeCnmcCsvCell).join(';')];
  for (let i = 0; i < view.quarters.length; i++) {
    const q = view.quarters[i];
    const row: Array<string | number> = [q];
    for (let s = 0; s < view.visibleSeries.length; s++) {
      const val = view.visibleSeries[s].points[i]?.value;
      row.push(val === null || val === undefined ? '' : val);
    }
    if (view.isAdditiveAcrossSeries) {
      const tot = view.totalPoints[i]?.value;
      row.push(tot === null || tot === undefined ? '' : tot);
    }
    lines.push(row.map(escapeCnmcCsvCell).join(';'));
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export function exportCnmcInfra5gCsv(view: CnmcInfra5gViewModel): void {
  const csv = buildCnmcInfra5gCsvContent(view);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerCnmcBlobDownload(
    blob,
    `cnmc-infraestructuras-5g-${view.metric.key}-${view.fromQuarter}-${view.toQuarter}.csv`,
  );
}

export function useCnmcInfra5gData() {
  const queryClient = useQueryClient();

  const query = useQuery<CnmcInfra5gDatasetPayload>({
    queryKey: CNMC_INFRA5G_QUERY_KEY,
    queryFn: ({ signal }) => fetchCnmcInfra5gDataset({ signal }),
    staleTime: 30 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    retry: 1,
    refetchOnWindowFocus: false,
  });

  const forceRefresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: CNMC_INFRA5G_QUERY_KEY });
    return query.refetch();
  }, [queryClient, query]);

  return {
    ...query,
    dataset: query.data ?? null,
    forceRefresh,
  };
}
