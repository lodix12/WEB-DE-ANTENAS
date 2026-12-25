import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CNMC_PROVINCIAS_NA_KEY,
  CNMC_PROVINCIAS_SERVICE_META,
  formatProvinciasDimensionLabel,
  resolveCnmcProvinciasColor,
  type CnmcProvinciasDatasetPayload,
  type CnmcProvinciasEvolutionSeries,
  type CnmcProvinciasEvolutionViewModel,
  type CnmcProvinciasGroupBy,
  type CnmcProvinciasMeasure,
  type CnmcProvinciasRankScope,
  type CnmcProvinciasRankingRow,
  type CnmcProvinciasRankingViewModel,
  type CnmcProvinciasRecord,
  type CnmcProvinciasServiceKey,
  type CnmcProvinciasTerritoryScope,
} from '../types/cnmcProvincias';
import {
  escapeCnmcCsvCell,
  triggerCnmcBlobDownload,
} from '../utils/cnmcCkanCore';
import { fetchCnmcProvinciasDataset } from '../utils/cnmcProvinciasApi';

export const CNMC_PROVINCIAS_QUERY_KEY = ['cnmc-datos-provinciales'] as const;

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

const ESTACIONES_ORDER: readonly string[] = [
  'Estaciones base 5G SA',
  'Estaciones base 5G NSA',
  'Estaciones base 5G NSA DSS',
  'Estaciones base 5G',
  'Estaciones base LTE',
  'Estaciones base UMTS',
  'Estaciones base GSM/GPRS',
  'Estaciones base GSM',
  'Estaciones base GPRS',
];

function getServiceSubDimensions(
  records: readonly CnmcProvinciasRecord[],
  rawServicio: string,
  serviceKey: CnmcProvinciasServiceKey,
): string[] {
  const set = new Set<string>();
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    if (
      r.servicio === rawServicio &&
      r.subDimension !== CNMC_PROVINCIAS_NA_KEY
    ) {
      set.add(r.subDimension);
    }
  }
  const list = Array.from(set);
  if (serviceKey === 'estaciones_base') {
    return list.sort((a, b) => {
      const ia = ESTACIONES_ORDER.indexOf(a);
      const ib = ESTACIONES_ORDER.indexOf(b);
      if (ia !== -1 || ib !== -1) {
        if (ia === -1) return 1;
        if (ib === -1) return -1;
        return ia - ib;
      }
      return a.localeCompare(b, 'es');
    });
  }
  return list.sort((a, b) => a.localeCompare(b, 'es'));
}

function getServiceOperators(
  records: readonly CnmcProvinciasRecord[],
  rawServicio: string,
): string[] {
  const set = new Set<string>();
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    if (r.servicio === rawServicio && r.operador !== CNMC_PROVINCIAS_NA_KEY) {
      set.add(r.operador);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
}

function clampYears(
  requestedFrom: number | undefined,
  requestedTo: number | undefined,
  availableYears: readonly number[],
): { fromYear: number; toYear: number } {
  if (availableYears.length === 0) {
    return { fromYear: 2025, toYear: 2025 };
  }
  const minY = availableYears[0];
  const maxY = availableYears[availableYears.length - 1];
  let fromYear =
    requestedFrom !== undefined
      ? Math.min(maxY, Math.max(minY, requestedFrom))
      : minY;
  let toYear =
    requestedTo !== undefined
      ? Math.min(maxY, Math.max(minY, requestedTo))
      : maxY;
  if (fromYear > toYear) {
    const tmp = fromYear;
    fromYear = toYear;
    toYear = tmp;
  }
  return { fromYear, toYear };
}

function readRecordMetric(
  rec: CnmcProvinciasRecord,
  measure: CnmcProvinciasMeasure,
): number | null {
  return measure === 'penetration' ? rec.penetracion : rec.value;
}

function matchesTerritory(
  rec: CnmcProvinciasRecord,
  scope: CnmcProvinciasTerritoryScope,
  name: string,
): boolean {
  if (scope === 'spain') return true;
  if (scope === 'ccaa') return rec.ccaa === name;
  return rec.provincia === name;
}

export interface BuildProvinciasEvolutionOptions {
  service: CnmcProvinciasServiceKey;
  measure?: CnmcProvinciasMeasure;
  territoryScope?: CnmcProvinciasTerritoryScope;
  territoryName?: string;
  groupBy?: CnmcProvinciasGroupBy;
  operatorFilter?: string;
  techFilter?: string;
  fromYear?: number;
  toYear?: number;
  selectedSeriesKeys?: readonly string[] | null;
}

export function buildCnmcProvinciasEvolutionView(
  records: readonly CnmcProvinciasRecord[],
  options: BuildProvinciasEvolutionOptions,
): CnmcProvinciasEvolutionViewModel {
  const serviceDef = CNMC_PROVINCIAS_SERVICE_META[options.service];
  const territoryScope: CnmcProvinciasTerritoryScope =
    options.territoryScope && options.territoryName
      ? options.territoryScope
      : 'spain';
  const territoryName =
    territoryScope === 'spain' ? '' : (options.territoryName ?? '');
  const territoryLabel =
    territoryScope === 'spain' ? 'España' : territoryName || 'España';

  // Regla estricta: Penetración (%) únicamente a nivel Provincia (valor oficial literal CNMC)
  const canUsePenetration =
    serviceDef.supportsPenetration && territoryScope === 'provincia';
  const measure: CnmcProvinciasMeasure =
    canUsePenetration && options.measure === 'penetration'
      ? 'penetration'
      : 'units';

  const groupBy: CnmcProvinciasGroupBy = serviceDef.supportsGroupBy
    ? (options.groupBy ?? 'operador')
    : serviceDef.hasOperatorDimension
      ? 'operador'
      : 'tecnologia';

  const availableOperators = serviceDef.hasOperatorDimension
    ? getServiceOperators(records, serviceDef.rawServicio)
    : [];
  const availableSubDimensions = serviceDef.subDimensionLabel
    ? getServiceSubDimensions(records, serviceDef.rawServicio, serviceDef.key)
    : [];

  const operatorFilter =
    serviceDef.supportsGroupBy &&
    groupBy === 'tecnologia' &&
    options.operatorFilter &&
    options.operatorFilter !== 'all' &&
    availableOperators.includes(options.operatorFilter)
      ? options.operatorFilter
      : 'all';

  const techFilter =
    serviceDef.supportsGroupBy &&
    groupBy === 'operador' &&
    options.techFilter &&
    options.techFilter !== 'all' &&
    availableSubDimensions.includes(options.techFilter)
      ? options.techFilter
      : 'all';

  const yearsSet = new Set<number>();
  const seriesByYear = new Map<string, Map<number, number>>();

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    if (rec.servicio !== serviceDef.rawServicio) continue;
    if (!matchesTerritory(rec, territoryScope, territoryName)) continue;

    if (
      serviceDef.supportsGroupBy &&
      groupBy === 'operador' &&
      techFilter !== 'all' &&
      rec.subDimension !== techFilter
    ) {
      continue;
    }
    if (
      serviceDef.supportsGroupBy &&
      groupBy === 'tecnologia' &&
      operatorFilter !== 'all' &&
      rec.operador !== operatorFilter
    ) {
      continue;
    }

    const val = readRecordMetric(rec, measure);
    if (val === null) continue;

    let seriesKey: string;
    if (serviceDef.key === 'servicios_audiovisuales') {
      seriesKey = 'Abonados TV de pago';
    } else if (serviceDef.hasOperatorDimension && groupBy === 'operador') {
      if (rec.operador === CNMC_PROVINCIAS_NA_KEY) continue;
      seriesKey = rec.operador;
    } else {
      if (rec.subDimension === CNMC_PROVINCIAS_NA_KEY) continue;
      seriesKey = rec.subDimension;
    }

    yearsSet.add(rec.anno);
    let ym = seriesByYear.get(seriesKey);
    if (!ym) {
      ym = new Map<number, number>();
      seriesByYear.set(seriesKey, ym);
    }
    ym.set(rec.anno, (ym.get(rec.anno) ?? 0) + val);
  }

  const availableYears = Array.from(yearsSet).sort((a, b) => a - b);
  const { fromYear, toYear } = clampYears(
    options.fromYear,
    options.toYear,
    availableYears,
  );
  const years = availableYears.filter((y) => y >= fromYear && y <= toYear);

  const orderedKeys = Array.from(seriesByYear.keys())
    .filter((key) => {
      const ym = seriesByYear.get(key)!;
      return years.some((y) => ym.has(y));
    })
    .sort((a, b) => {
      const mapA = seriesByYear.get(a)!;
      const mapB = seriesByYear.get(b)!;
      const endA = mapA.get(toYear) ?? -1;
      const endB = mapB.get(toYear) ?? -1;
      if (endA !== endB) return endB - endA;
      let maxA = 0;
      let maxB = 0;
      for (const y of years) {
        const va = mapA.get(y);
        if (va !== undefined && va > maxA) maxA = va;
        const vb = mapB.get(y);
        if (vb !== undefined && vb > maxB) maxB = vb;
      }
      if (maxA !== maxB) return maxB - maxA;
      return a.localeCompare(b, 'es');
    });

  const isAdditiveAcrossSeries = serviceDef.additiveAcrossSeries;

  const totalsByYear = new Map<number, number>();
  if (isAdditiveAcrossSeries) {
    for (let i = 0; i < availableYears.length; i++) {
      const y = availableYears[i];
      let sum = 0;
      let hasAny = false;
      for (let s = 0; s < orderedKeys.length; s++) {
        const v = seriesByYear.get(orderedKeys[s])?.get(y);
        if (v !== undefined) {
          sum += v;
          hasAny = true;
        }
      }
      if (hasAny) totalsByYear.set(y, sum);
    }
  }

  let colorIdx = 0;
  const allSeries: CnmcProvinciasEvolutionSeries[] = orderedKeys.map((key) => {
    const color = resolveCnmcProvinciasColor(key, colorIdx);
    colorIdx += 1;
    const ym = seriesByYear.get(key)!;
    let maxValue = 0;
    const points = years.map((y) => {
      const raw = ym.get(y);
      const value = raw !== undefined ? raw : null;
      if (value !== null && value > maxValue) maxValue = value;
      return { year: y, value };
    });
    return {
      key,
      label: formatProvinciasDimensionLabel(key),
      color,
      points,
      endValue: ym.get(toYear) ?? null,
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

  const totalPoints = years.map((y) => ({
    year: y,
    value: isAdditiveAcrossSeries ? (totalsByYear.get(y) ?? null) : null,
  }));

  const prevYear =
    availableYears.findLast((y) => y < toYear) ?? null;

  let headlineValue: number | null = null;
  let headlinePrev: number | null = null;
  let headlineLabel = `en ${toYear}`;

  if (isAdditiveAcrossSeries) {
    headlineValue = totalsByYear.get(toYear) ?? null;
    headlinePrev =
      prevYear !== null ? (totalsByYear.get(prevYear) ?? null) : null;
  } else {
    const primaryKey =
      (serviceDef.key === 'estaciones_base' &&
      seriesByYear.get('Estaciones base 5G SA')?.has(toYear)
        ? 'Estaciones base 5G SA'
        : null) ??
      (serviceDef.key === 'accesos_instalados' &&
      seriesByYear.get('Accesos instalados FTTH y FTTN')?.has(toYear)
        ? 'Accesos instalados FTTH y FTTN'
        : null) ??
      orderedKeys.find((k) => seriesByYear.get(k)?.has(toYear)) ??
      orderedKeys[0];
    if (primaryKey) {
      const ym = seriesByYear.get(primaryKey)!;
      headlineValue = ym.get(toYear) ?? null;
      headlinePrev = prevYear !== null ? (ym.get(prevYear) ?? null) : null;
      headlineLabel = `${formatProvinciasDimensionLabel(primaryKey)} · ${toYear}`;
    }
  }

  const yoyPct =
    headlineValue !== null && headlinePrev !== null && headlinePrev !== 0
      ? ((headlineValue - headlinePrev) / Math.abs(headlinePrev)) * 100
      : null;

  return {
    service: serviceDef,
    measure,
    canUsePenetration,
    territoryScope,
    territoryName,
    territoryLabel,
    groupBy,
    operatorFilter,
    techFilter,
    availableYears,
    availableOperators,
    availableSubDimensions,
    years,
    fromYear,
    toYear,
    isAdditiveAcrossSeries,
    allSeries,
    visibleSeries,
    totalPoints,
    headline: {
      value: headlineValue,
      label: headlineLabel,
      prevYear: yoyPct !== null ? prevYear : null,
      yoyPct,
    },
  };
}

export interface BuildProvinciasRankingOptions {
  service: CnmcProvinciasServiceKey;
  rankScope: CnmcProvinciasRankScope;
  measure?: CnmcProvinciasMeasure;
  year?: number;
  operatorFilter?: string;
  techFilter?: string;
}

export function buildCnmcProvinciasRankingView(
  records: readonly CnmcProvinciasRecord[],
  options: BuildProvinciasRankingOptions,
): CnmcProvinciasRankingViewModel {
  const serviceDef = CNMC_PROVINCIAS_SERVICE_META[options.service];
  const rankScope = options.rankScope;

  // Regla estricta: Penetración (%) únicamente a nivel Provincia
  const canUsePenetration =
    serviceDef.supportsPenetration && rankScope === 'provincia';
  const measure: CnmcProvinciasMeasure =
    canUsePenetration && options.measure === 'penetration'
      ? 'penetration'
      : 'units';

  const availableOperators = serviceDef.hasOperatorDimension
    ? getServiceOperators(records, serviceDef.rawServicio)
    : [];
  const availableSubDimensions = serviceDef.subDimensionLabel
    ? getServiceSubDimensions(records, serviceDef.rawServicio, serviceDef.key)
    : [];

  let techFilter = 'all';
  if (serviceDef.subDimensionLabel) {
    if (
      options.techFilter &&
      (options.techFilter === 'all'
        ? !serviceDef.requireSingleSubFilterInRanking
        : availableSubDimensions.includes(options.techFilter))
    ) {
      techFilter = options.techFilter;
    } else if (
      serviceDef.defaultRankingFilter !== 'all' &&
      availableSubDimensions.includes(serviceDef.defaultRankingFilter)
    ) {
      techFilter = serviceDef.defaultRankingFilter;
    } else if (
      serviceDef.requireSingleSubFilterInRanking &&
      availableSubDimensions.length > 0
    ) {
      techFilter = availableSubDimensions[0];
    }
  }

  const operatorFilter =
    serviceDef.hasOperatorDimension &&
    options.operatorFilter &&
    options.operatorFilter !== 'all' &&
    availableOperators.includes(options.operatorFilter)
      ? options.operatorFilter
      : 'all';

  // Filtrar registros del servicio y filtros seleccionados para conocer años disponibles
  const matchedRecords: CnmcProvinciasRecord[] = [];
  const yearsSet = new Set<number>();

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    if (rec.servicio !== serviceDef.rawServicio) continue;
    if (techFilter !== 'all' && rec.subDimension !== techFilter) continue;
    if (operatorFilter !== 'all' && rec.operador !== operatorFilter) continue;
    const val = readRecordMetric(rec, measure);
    if (val === null) continue;
    matchedRecords.push(rec);
    yearsSet.add(rec.anno);
  }

  const availableYears = Array.from(yearsSet).sort((a, b) => a - b);
  const maxYear = availableYears[availableYears.length - 1] ?? 2025;
  const year =
    options.year !== undefined && availableYears.includes(options.year)
      ? options.year
      : maxYear;
  const prevYear = availableYears.findLast((y) => y < year) ?? null;

  const currMap = new Map<string, number>();
  const prevMap = new Map<string, number>();
  const provToCcaa = new Map<string, string>();

  for (let i = 0; i < matchedRecords.length; i++) {
    const rec = matchedRecords[i];
    if (rec.anno !== year && rec.anno !== prevYear) continue;
    const val = readRecordMetric(rec, measure);
    if (val === null) continue;
    const key = rankScope === 'provincia' ? rec.provincia : rec.ccaa;
    if (rankScope === 'provincia') provToCcaa.set(rec.provincia, rec.ccaa);

    if (rec.anno === year) {
      currMap.set(key, (currMap.get(key) ?? 0) + val);
    } else if (prevYear !== null && rec.anno === prevYear) {
      prevMap.set(key, (prevMap.get(key) ?? 0) + val);
    }
  }

  let totalValue: number | null = null;
  let prevTotalValue: number | null = null;
  if (measure === 'units' && currMap.size > 0) {
    let sum = 0;
    currMap.forEach((v) => {
      sum += v;
    });
    totalValue = sum;

    if (prevMap.size > 0) {
      let pSum = 0;
      prevMap.forEach((v) => {
        pSum += v;
      });
      prevTotalValue = pSum;
    }
  }

  const rows: CnmcProvinciasRankingRow[] = Array.from(currMap.entries())
    .map(([key, value]) => {
      const prevValue = prevMap.has(key) ? (prevMap.get(key) ?? null) : null;
      const yoyPct =
        prevValue !== null && prevValue !== 0
          ? ((value - prevValue) / Math.abs(prevValue)) * 100
          : null;
      const sharePct =
        totalValue !== null && totalValue > 0
          ? (value / totalValue) * 100
          : null;
      return {
        key,
        label: key,
        ccaaLabel: rankScope === 'provincia' ? provToCcaa.get(key) : undefined,
        value,
        prevValue,
        yoyPct,
        sharePct,
      };
    })
    .sort((a, b) => {
      if (b.value !== a.value) return b.value - a.value;
      return a.label.localeCompare(b.label, 'es');
    });

  const leader = rows[0] ?? null;
  const headlineValue =
    measure === 'units' ? totalValue : (leader?.value ?? null);
  const headlineLabel =
    measure === 'units'
      ? `${serviceDef.unitShort} en España · ${year}`
      : leader
        ? `máximo en ${leader.label} · ${year}`
        : `en ${year}`;
  const headlineYoy =
    measure === 'units' &&
    totalValue !== null &&
    prevTotalValue !== null &&
    prevTotalValue !== 0
      ? ((totalValue - prevTotalValue) / Math.abs(prevTotalValue)) * 100
      : measure === 'penetration' && leader
        ? leader.yoyPct
        : null;

  const barColor =
    techFilter !== 'all'
      ? resolveCnmcProvinciasColor(techFilter, 0)
      : operatorFilter !== 'all'
        ? resolveCnmcProvinciasColor(operatorFilter, 0)
        : serviceDef.key === 'servicios_audiovisuales'
          ? resolveCnmcProvinciasColor('Abonados TV de pago', 0)
          : '#7C3AED';

  return {
    service: serviceDef,
    measure,
    canUsePenetration,
    rankScope,
    year,
    availableYears,
    availableOperators,
    availableSubDimensions,
    operatorFilter,
    techFilter,
    rows,
    totalValue,
    headline: {
      value: headlineValue,
      label: headlineLabel,
      prevYear: headlineYoy !== null ? prevYear : null,
      yoyPct: headlineYoy,
    },
    barColor,
  };
}

export function formatProvinciasValue(
  value: number | null,
  measure: CnmcProvinciasMeasure,
  unitShort = '',
  withUnit = true,
): string {
  if (value === null || !Number.isFinite(value)) return '—';
  if (measure === 'penetration') {
    const formatted = ES_DEC1_FORMAT.format(value);
    return withUnit ? `${formatted}%` : formatted;
  }
  const formatted = ES_INT_FORMAT.format(Math.round(value));
  return withUnit && unitShort ? `${formatted} ${unitShort}` : formatted;
}

export function formatProvinciasAxisTick(
  value: number,
  measure: CnmcProvinciasMeasure,
): string {
  if (!Number.isFinite(value) || Math.abs(value) < 1e-9) return '0';
  if (measure === 'penetration') {
    return `${ES_INT_FORMAT.format(Math.round(value))}%`;
  }
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    const mVal = value / 1_000_000;
    return Math.abs(mVal - Math.round(mVal)) < 0.05
      ? `${ES_INT_FORMAT.format(Math.round(mVal))} M`
      : `${ES_DEC1_FORMAT.format(mVal)} M`;
  }
  if (abs >= 10_000) {
    return `${ES_INT_FORMAT.format(Math.round(value / 1_000))} k`;
  }
  return ES_INT_FORMAT.format(Math.round(value));
}

export function formatProvinciasDeltaPct(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '—';
  return `${ES_DEC2_FORMAT.format(Math.abs(pct))}%`;
}

export function buildProvinciasEvolutionCsvContent(
  view: CnmcProvinciasEvolutionViewModel,
): string {
  const unit = view.measure === 'penetration' ? '%' : view.service.unitShort;
  const header = [
    'Año',
    ...view.visibleSeries.map((s) => `${s.label} (${unit})`),
    ...(view.isAdditiveAcrossSeries ? [`Total (${unit})`] : []),
  ];
  const lines: string[] = [header.map(escapeCnmcCsvCell).join(';')];
  for (let i = 0; i < view.years.length; i++) {
    const row: Array<string | number> = [view.years[i]];
    for (let s = 0; s < view.visibleSeries.length; s++) {
      const v = view.visibleSeries[s].points[i]?.value;
      row.push(v === null || v === undefined ? '' : Number(v.toFixed(2)));
    }
    if (view.isAdditiveAcrossSeries) {
      const tot = view.totalPoints[i]?.value;
      row.push(tot === null || tot === undefined ? '' : Number(tot.toFixed(2)));
    }
    lines.push(row.map(escapeCnmcCsvCell).join(';'));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

export function buildProvinciasRankingCsvContent(
  view: CnmcProvinciasRankingViewModel,
): string {
  const unit = view.measure === 'penetration' ? '%' : view.service.unitShort;
  const scopeLabel =
    view.rankScope === 'provincia' ? 'Provincia' : 'Comunidad Autónoma';
  const header = [
    'Posición',
    scopeLabel,
    ...(view.rankScope === 'provincia' ? ['CCAA'] : []),
    `Valor (${unit})`,
    ...(view.measure === 'units' ? ['Cuota (%)'] : []),
    'Var. anual (%)',
  ];
  const lines: string[] = [header.map(escapeCnmcCsvCell).join(';')];
  for (let i = 0; i < view.rows.length; i++) {
    const r = view.rows[i];
    const row: Array<string | number> = [i + 1, r.label];
    if (view.rankScope === 'provincia') {
      row.push(r.ccaaLabel ?? '');
    }
    row.push(Number(r.value.toFixed(2)));
    if (view.measure === 'units') {
      row.push(r.sharePct !== null ? Number(r.sharePct.toFixed(2)) : '');
    }
    row.push(r.yoyPct !== null ? Number(r.yoyPct.toFixed(2)) : '');
    lines.push(row.map(escapeCnmcCsvCell).join(';'));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

export function exportProvinciasEvolutionCsv(
  view: CnmcProvinciasEvolutionViewModel,
): void {
  const csv = buildProvinciasEvolutionCsvContent(view);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const slug = view.territoryLabel
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  triggerCnmcBlobDownload(
    blob,
    `cnmc-provincial-${view.service.key}-${slug}-${view.fromYear}-${view.toYear}.csv`,
  );
}

export function exportProvinciasRankingCsv(
  view: CnmcProvinciasRankingViewModel,
): void {
  const csv = buildProvinciasRankingCsvContent(view);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerCnmcBlobDownload(
    blob,
    `cnmc-ranking-${view.service.key}-${view.rankScope}-${view.year}.csv`,
  );
}

export function useCnmcProvinciasData() {
  const queryClient = useQueryClient();

  const query = useQuery<CnmcProvinciasDatasetPayload>({
    queryKey: CNMC_PROVINCIAS_QUERY_KEY,
    queryFn: ({ signal }) => fetchCnmcProvinciasDataset({ signal }),
    staleTime: 30 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    retry: 1,
    refetchOnWindowFocus: false,
  });

  const forceRefresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: CNMC_PROVINCIAS_QUERY_KEY });
    return query.refetch();
  }, [queryClient, query]);

  return {
    ...query,
    dataset: query.data ?? null,
    forceRefresh,
  };
}
