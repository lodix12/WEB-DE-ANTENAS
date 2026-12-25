export type CnmcInfra5gMetricKey =
  | 'estaciones_base'
  | 'nodos_radio'
  | 'lineas_o_accesos'
  | 'trafico_de_datos';

export type CnmcInfra5gGroupBy = 'operador' | 'dimension';

export type CnmcInfra5gContractFilter = 'all' | 'Pospago' | 'Prepago';

export type CnmcInfra5gChartMode = 'line' | 'bar';

export type CnmcInfra5gDataSource = 'live' | 'cache' | 'fallback';

export const CNMC_INFRA5G_NA_KEY = 'N/A';

export const CNMC_INFRA5G_METRIC_ORDER: readonly CnmcInfra5gMetricKey[] = [
  'estaciones_base',
  'nodos_radio',
  'lineas_o_accesos',
  'trafico_de_datos',
] as const;

export const CNMC_INFRA5G_DEFAULT_TECH_ORDER: readonly string[] = [
  '5G',
  '4G/4,5G',
  'Resto tecnologías',
] as const;

export const CNMC_INFRA5G_FREQ_ORDER: readonly string[] = [
  '700 MHz',
  '1800 MHz',
  '2100 MHz',
  '2,6 GHz',
  '3,5 GHz',
] as const;

export interface CnmcInfra5gMetricDefinition {
  key: CnmcInfra5gMetricKey;
  label: string;
  shortLabel: string;
  description: string;
  unitLabel: string;
  unitShort: string;
  decimals: number;
  additiveAcrossDimension: boolean;
  supportsContract: boolean;
  dimensionField: 'tecnologia' | 'frecuencia';
  dimensionName: string;
  defaultTechFilter: string;
  availableTechFilters: readonly string[];
}

export const CNMC_INFRA5G_METRIC_META: Record<
  CnmcInfra5gMetricKey,
  CnmcInfra5gMetricDefinition
> = {
  estaciones_base: {
    key: 'estaciones_base',
    label: 'Estaciones Base',
    shortLabel: 'Est. Base',
    description:
      'Estaciones base móviles desplegadas por operador y tecnología (trimestral).',
    unitLabel: 'Estaciones base',
    unitShort: 'est.',
    decimals: 0,
    additiveAcrossDimension: false,
    supportsContract: false,
    dimensionField: 'tecnologia',
    dimensionName: 'Tecnología',
    defaultTechFilter: '5G',
    availableTechFilters: ['5G', '4G/4,5G', 'Resto tecnologías'],
  },
  nodos_radio: {
    key: 'nodos_radio',
    label: 'Nodos Radio 5G',
    shortLabel: 'Nodos 5G',
    description:
      'Nodos radio 5G activos por operador y banda de frecuencia (trimestral).',
    unitLabel: 'Nodos radio',
    unitShort: 'nodos',
    decimals: 0,
    additiveAcrossDimension: true,
    supportsContract: false,
    dimensionField: 'frecuencia',
    dimensionName: 'Frecuencia',
    defaultTechFilter: '5G',
    availableTechFilters: ['5G'],
  },
  lineas_o_accesos: {
    key: 'lineas_o_accesos',
    label: 'Líneas banda ancha móvil',
    shortLabel: 'Líneas',
    description:
      'Líneas móviles con acceso de datos en los últimos 90 días por tecnología y contrato.',
    unitLabel: 'Líneas',
    unitShort: 'lín.',
    decimals: 0,
    additiveAcrossDimension: false,
    supportsContract: true,
    dimensionField: 'tecnologia',
    dimensionName: 'Tecnología',
    defaultTechFilter: '5G',
    availableTechFilters: ['5G', '4G/4,5G'],
  },
  trafico_de_datos: {
    key: 'trafico_de_datos',
    label: 'Tráfico de datos',
    shortLabel: 'Tráfico',
    description:
      'Tráfico nacional de datos móviles en terabytes (TB) por operador y tecnología.',
    unitLabel: 'Terabytes (TB)',
    unitShort: 'TB',
    decimals: 1,
    additiveAcrossDimension: true,
    supportsContract: false,
    dimensionField: 'tecnologia',
    dimensionName: 'Tecnología',
    defaultTechFilter: 'all',
    availableTechFilters: ['all', '5G', '4G/4,5G', 'Resto tecnologías'],
  },
};

export const CNMC_INFRA5G_CONTRACT_OPTIONS: ReadonlyArray<{
  id: CnmcInfra5gContractFilter;
  label: string;
}> = [
  { id: 'all', label: 'Total' },
  { id: 'Pospago', label: 'Pospago' },
  { id: 'Prepago', label: 'Prepago' },
] as const;

export const CNMC_INFRA5G_CHART_MODE_OPTIONS: ReadonlyArray<{
  id: CnmcInfra5gChartMode;
  label: string;
}> = [
  { id: 'line', label: 'Líneas' },
  { id: 'bar', label: 'Barras' },
] as const;

export interface CnmcInfra5gRawRecord {
  _id?: number;
  trimestre?: string | null;
  servicio?: string | null;
  concepto?: string | null;
  operador?: string | null;
  tipo_de_trafico?: string | null;
  tipo_de_contrato?: string | null;
  tecnologia_de_acceso?: string | null;
  frecuencia?: string | null;
  lineas_o_accesos?: number | string | null;
  estaciones_base?: number | string | null;
  trafico_de_datos?: number | string | null;
  nodos_radio?: number | string | null;
}

export interface CnmcInfra5gCompactRecord {
  t: string;
  s?: string;
  c?: string;
  o?: string;
  tt?: string;
  tc?: string;
  ta?: string;
  f?: string;
  lineas_o_accesos?: number;
  estaciones_base?: number;
  trafico_de_datos?: number;
  nodos_radio?: number;
}

export interface CnmcInfra5gRecord {
  trimestre: string;
  servicio: string;
  concepto: string;
  operador: string;
  tipoDeTrafico: string;
  tipoDeContrato: string;
  tecnologia: string;
  frecuencia: string;
  lineas_o_accesos: number | null;
  estaciones_base: number | null;
  trafico_de_datos: number | null;
  nodos_radio: number | null;
}

export interface CnmcInfra5gCatalogMetadata {
  datasetName: string;
  datasetTitle: string;
  version: string;
  resourceId: string;
  resourceUrl: string;
  periodo: string;
  modified: string;
  issued: string;
  metadataModified: string;
  novedad: string;
  frecuencia: string;
  licenseTitle: string;
  licenseUrl: string;
  portalUrl: string;
  step1Url: string;
  step2Url: string;
}

export interface CnmcInfra5gFallbackFilePayload {
  schemaVersion: number;
  fetchedAt: string;
  metadata: CnmcInfra5gCatalogMetadata;
  totalRecords: number;
  records: CnmcInfra5gCompactRecord[];
}

export interface CnmcInfra5gDatasetPayload {
  schemaVersion: number;
  fetchedAt: string;
  metadata: CnmcInfra5gCatalogMetadata;
  totalRecords: number;
  records: CnmcInfra5gRecord[];
  source: CnmcInfra5gDataSource;
  liveError?: string;
}

export interface CnmcInfra5gRouteSearch {
  metric?: CnmcInfra5gMetricKey;
  groupBy?: CnmcInfra5gGroupBy;
  tech?: string;
  freq?: string;
  contract?: CnmcInfra5gContractFilter;
  operator?: string;
  from?: string;
  to?: string;
  chart?: CnmcInfra5gChartMode;
  series?: string;
}

export interface CnmcInfra5gPoint {
  quarter: string;
  value: number | null;
  yoyPct: number | null;
  sharePct: number | null;
}

export interface CnmcInfra5gSeries {
  key: string;
  label: string;
  color: string;
  points: CnmcInfra5gPoint[];
  endValue: number | null;
  maxValue: number;
}

export interface CnmcInfra5gViewModel {
  metric: CnmcInfra5gMetricDefinition;
  groupBy: CnmcInfra5gGroupBy;
  techFilter: string;
  freqFilter: string;
  contractFilter: CnmcInfra5gContractFilter;
  operatorFilter: string;
  availableQuarters: string[];
  availableOperators: string[];
  availableFrequencies: string[];
  quarters: string[];
  fromQuarter: string;
  toQuarter: string;
  isAdditiveAcrossSeries: boolean;
  allSeries: CnmcInfra5gSeries[];
  visibleSeries: CnmcInfra5gSeries[];
  totalPoints: Array<{ quarter: string; value: number | null }>;
  headline: {
    value: number | null;
    label: string;
    compareQuarter: string | null;
    comparePct: number | null;
  };
}

const KNOWN_INFRA5G_COLORS: Readonly<Record<string, string>> = {
  Movistar: '#0066CC',
  'Orange España': '#EA580C',
  MASORANGE: '#F97316',
  Orange: '#EA580C',
  'Grupo MASMOVIL': '#D97706',
  Vodafone: '#DC2626',
  DIGI: '#7C3AED',
  'Resto Operadores': '#64748B',
  '5G': '#7C3AED',
  '4G/4,5G': '#0284C7',
  'Resto tecnologías': '#64748B',
  '700 MHz': '#0D9488',
  '1800 MHz': '#2563EB',
  '2100 MHz': '#D97706',
  '2,6 GHz': '#DC2626',
  '3,5 GHz': '#7C3AED',
  [CNMC_INFRA5G_NA_KEY]: '#475569',
};

const FALLBACK_INFRA5G_PALETTE: readonly string[] = [
  '#0284C7',
  '#0D9488',
  '#EA580C',
  '#DC2626',
  '#2563EB',
  '#D97706',
  '#059669',
  '#4F46E5',
] as const;

export function resolveCnmcInfra5gColor(
  key: string,
  fallbackIndex = 0,
): string {
  const known = KNOWN_INFRA5G_COLORS[key];
  if (known) return known;
  return FALLBACK_INFRA5G_PALETTE[
    Math.abs(fallbackIndex) % FALLBACK_INFRA5G_PALETTE.length
  ];
}
