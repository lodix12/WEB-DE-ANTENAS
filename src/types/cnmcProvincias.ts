export type CnmcProvinciasServiceKey =
  | 'estaciones_base'
  | 'telefonia_movil'
  | 'banda_ancha_fija'
  | 'accesos_instalados'
  | 'telefonia_fija'
  | 'servicios_audiovisuales'
  | 'banda_ancha_mayorista';

export type CnmcProvinciasViewMode = 'evolution' | 'ranking';
export type CnmcProvinciasMeasure = 'units' | 'penetration';
export type CnmcProvinciasTerritoryScope = 'spain' | 'ccaa' | 'provincia';
export type CnmcProvinciasRankScope = 'provincia' | 'ccaa';
export type CnmcProvinciasGroupBy = 'operador' | 'tecnologia';
export type CnmcProvinciasChartMode = 'line' | 'bar';
export type CnmcProvinciasDataSource = 'live' | 'cache' | 'fallback';

export const CNMC_PROVINCIAS_NA_KEY = 'N/A';

export const CNMC_PROVINCIAS_SERVICE_ORDER: readonly CnmcProvinciasServiceKey[] =
  [
    'estaciones_base',
    'telefonia_movil',
    'banda_ancha_fija',
    'accesos_instalados',
    'telefonia_fija',
    'servicios_audiovisuales',
    'banda_ancha_mayorista',
  ] as const;

export interface CnmcProvinciasServiceDefinition {
  key: CnmcProvinciasServiceKey;
  rawServicio: string;
  label: string;
  shortLabel: string;
  unitLabel: string;
  unitShort: string;
  supportsPenetration: boolean;
  supportsGroupBy: boolean;
  additiveAcrossSeries: boolean;
  hasOperatorDimension: boolean;
  subDimensionLabel: string | null;
  defaultRankingFilter: string;
  requireSingleSubFilterInRanking: boolean;
}

export const CNMC_PROVINCIAS_SERVICE_META: Record<
  CnmcProvinciasServiceKey,
  CnmcProvinciasServiceDefinition
> = {
  estaciones_base: {
    key: 'estaciones_base',
    rawServicio: 'Estaciones Base',
    label: 'Estaciones Base',
    shortLabel: 'Est. Base',
    unitLabel: 'Estaciones base',
    unitShort: 'est.',
    supportsPenetration: false,
    supportsGroupBy: false,
    additiveAcrossSeries: false,
    hasOperatorDimension: false,
    subDimensionLabel: 'Tipo de estación base',
    defaultRankingFilter: 'Estaciones base 5G SA',
    requireSingleSubFilterInRanking: true,
  },
  telefonia_movil: {
    key: 'telefonia_movil',
    rawServicio: 'Telefonía móvil',
    label: 'Telefonía móvil',
    shortLabel: 'Móvil',
    unitLabel: 'Líneas pospago',
    unitShort: 'lín.',
    supportsPenetration: true,
    supportsGroupBy: false,
    additiveAcrossSeries: true,
    hasOperatorDimension: true,
    subDimensionLabel: null,
    defaultRankingFilter: 'all',
    requireSingleSubFilterInRanking: false,
  },
  banda_ancha_fija: {
    key: 'banda_ancha_fija',
    rawServicio: 'Banda ancha fija',
    label: 'Banda ancha fija',
    shortLabel: 'BA fija',
    unitLabel: 'Líneas',
    unitShort: 'lín.',
    supportsPenetration: true,
    supportsGroupBy: true,
    additiveAcrossSeries: true,
    hasOperatorDimension: true,
    subDimensionLabel: 'Tecnología BAF',
    defaultRankingFilter: 'all',
    requireSingleSubFilterInRanking: false,
  },
  accesos_instalados: {
    key: 'accesos_instalados',
    rawServicio: 'Accesos instalados',
    label: 'Accesos instalados',
    shortLabel: 'Accesos',
    unitLabel: 'Accesos instalados',
    unitShort: 'acc.',
    supportsPenetration: false,
    supportsGroupBy: false,
    additiveAcrossSeries: false,
    hasOperatorDimension: false,
    subDimensionLabel: 'Tecnología de acceso',
    defaultRankingFilter: 'Accesos instalados FTTH y FTTN',
    requireSingleSubFilterInRanking: true,
  },
  telefonia_fija: {
    key: 'telefonia_fija',
    rawServicio: 'Telefonía fija',
    label: 'Telefonía fija',
    shortLabel: 'Fija',
    unitLabel: 'Líneas',
    unitShort: 'lín.',
    supportsPenetration: true,
    supportsGroupBy: false,
    additiveAcrossSeries: true,
    hasOperatorDimension: true,
    subDimensionLabel: null,
    defaultRankingFilter: 'all',
    requireSingleSubFilterInRanking: false,
  },
  servicios_audiovisuales: {
    key: 'servicios_audiovisuales',
    rawServicio: 'Servicios audiovisuales',
    label: 'TV de pago',
    shortLabel: 'TV pago',
    unitLabel: 'Abonados',
    unitShort: 'ab.',
    supportsPenetration: true,
    supportsGroupBy: false,
    additiveAcrossSeries: true,
    hasOperatorDimension: false,
    subDimensionLabel: null,
    defaultRankingFilter: 'all',
    requireSingleSubFilterInRanking: false,
  },
  banda_ancha_mayorista: {
    key: 'banda_ancha_mayorista',
    rawServicio: 'Banda ancha fija mayorista',
    label: 'Banda ancha mayorista',
    shortLabel: 'NEBA',
    unitLabel: 'Accesos NEBA',
    unitShort: 'acc.',
    supportsPenetration: false,
    supportsGroupBy: false,
    additiveAcrossSeries: true,
    hasOperatorDimension: false,
    subDimensionLabel: 'Modalidad NEBA',
    defaultRankingFilter: 'all',
    requireSingleSubFilterInRanking: false,
  },
};

export interface CnmcProvinciasRawRecord {
  _id?: number;
  anno?: string | number | null;
  provincia?: string | null;
  ccaa?: string | null;
  servicio?: string | null;
  concepto?: string | null;
  operador?: string | null;
  tecnologia_de_acceso_baf?: string | null;
  tecnologia_de_acceso?: string | null;
  tipo_de_estaciones_base?: string | null;
  tipo_de_ba_mayorista?: string | null;
  unidades?: string | null;
  lineas_o_accesos?: number | string | null;
  estaciones_base?: number | string | null;
  tasa_de_penetracion?: number | string | null;
}

export interface CnmcProvinciasCompactTables {
  p: string[];
  c: string[];
  s: string[];
  o: string[];
  tb: string[];
  ta: string[];
  eb: string[];
  bm: string[];
}

export type CnmcProvinciasCompactRow =
  | [number, number, number, number, number, number, number | null]
  | [number, number, number, number, number, number, number | null, number];

export interface CnmcProvinciasRecord {
  anno: number;
  provincia: string;
  ccaa: string;
  servicio: string;
  operador: string;
  subDimension: string;
  value: number | null;
  penetracion: number | null;
}

export interface CnmcProvinciasCatalogMetadata {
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

export interface CnmcProvinciasFallbackFilePayload {
  schemaVersion: number;
  fetchedAt: string;
  metadata: CnmcProvinciasCatalogMetadata;
  totalRecords: number;
  tables: CnmcProvinciasCompactTables;
  rows: CnmcProvinciasCompactRow[];
}

export interface CnmcProvinciasDatasetPayload {
  schemaVersion: number;
  fetchedAt: string;
  metadata: CnmcProvinciasCatalogMetadata;
  totalRecords: number;
  provinces: string[];
  ccaas: string[];
  records: CnmcProvinciasRecord[];
  source: CnmcProvinciasDataSource;
  liveError?: string;
}

export interface CnmcProvinciasRouteSearch {
  service?: CnmcProvinciasServiceKey;
  view?: CnmcProvinciasViewMode;
  measure?: CnmcProvinciasMeasure;
  scope?: CnmcProvinciasTerritoryScope;
  territory?: string;
  rankScope?: CnmcProvinciasRankScope;
  groupBy?: CnmcProvinciasGroupBy;
  operator?: string;
  tech?: string;
  year?: number;
  from?: number;
  to?: number;
  chart?: CnmcProvinciasChartMode;
  series?: string;
}

export interface CnmcProvinciasEvolutionSeries {
  key: string;
  label: string;
  color: string;
  points: Array<{ year: number; value: number | null }>;
  endValue: number | null;
  maxValue: number;
}

export interface CnmcProvinciasEvolutionViewModel {
  service: CnmcProvinciasServiceDefinition;
  measure: CnmcProvinciasMeasure;
  canUsePenetration: boolean;
  territoryScope: CnmcProvinciasTerritoryScope;
  territoryName: string;
  territoryLabel: string;
  groupBy: CnmcProvinciasGroupBy;
  operatorFilter: string;
  techFilter: string;
  availableYears: number[];
  availableOperators: string[];
  availableSubDimensions: string[];
  years: number[];
  fromYear: number;
  toYear: number;
  isAdditiveAcrossSeries: boolean;
  allSeries: CnmcProvinciasEvolutionSeries[];
  visibleSeries: CnmcProvinciasEvolutionSeries[];
  totalPoints: Array<{ year: number; value: number | null }>;
  headline: {
    value: number | null;
    label: string;
    prevYear: number | null;
    yoyPct: number | null;
  };
}

export interface CnmcProvinciasRankingRow {
  key: string;
  label: string;
  ccaaLabel?: string;
  value: number;
  prevValue: number | null;
  yoyPct: number | null;
  sharePct: number | null;
}

export interface CnmcProvinciasRankingViewModel {
  service: CnmcProvinciasServiceDefinition;
  measure: CnmcProvinciasMeasure;
  canUsePenetration: boolean;
  rankScope: CnmcProvinciasRankScope;
  year: number;
  availableYears: number[];
  availableOperators: string[];
  availableSubDimensions: string[];
  operatorFilter: string;
  techFilter: string;
  rows: CnmcProvinciasRankingRow[];
  totalValue: number | null;
  headline: {
    value: number | null;
    label: string;
    prevYear: number | null;
    yoyPct: number | null;
  };
  barColor: string;
}

const KNOWN_PROVINCIAS_COLORS: Readonly<Record<string, string>> = {
  Movistar: '#0066CC',
  MASORANGE: '#F97316',
  Orange: '#EA580C',
  'Grupo MASMOVIL': '#D97706',
  Vodafone: '#DC2626',
  DIGI: '#7C3AED',
  Resto: '#64748B',
  Euskaltel: '#EC4899',
  Jazztel: '#CA8A04',
  Ono: '#9333EA',
  R: '#0284C7',
  Telecable: '#0F766E',
  'Estaciones base 5G SA': '#7C3AED',
  'Estaciones base 5G NSA': '#A855F7',
  'Estaciones base 5G NSA DSS': '#C084FC',
  'Estaciones base 5G': '#6D28D9',
  'Estaciones base LTE': '#0284C7',
  'Estaciones base UMTS': '#0D9488',
  'Estaciones base GSM/GPRS': '#D97706',
  'Estaciones base GSM': '#EA580C',
  'Estaciones base GPRS': '#CA8A04',
  'Líneas banda ancha FTTH': '#7C3AED',
  'Líneas banda ancha HFC': '#0284C7',
  'Líneas banda ancha xDSL': '#D97706',
  'Líneas banda ancha otras tecnologías': '#64748B',
  'Accesos instalados FTTH y FTTN': '#7C3AED',
  'Accesos instalados HFC DOCSIS 3.0': '#0284C7',
  'NEBA FTTH': '#7C3AED',
  'NEBA Local': '#0284C7',
  'NEBA cobre': '#D97706',
  'Abonados TV de pago': '#DB2777',
};

const FALLBACK_PROVINCIAS_PALETTE: readonly string[] = [
  '#0284C7',
  '#0D9488',
  '#EA580C',
  '#DC2626',
  '#2563EB',
  '#D97706',
  '#059669',
  '#4F46E5',
] as const;

export function resolveCnmcProvinciasColor(
  key: string,
  fallbackIndex = 0,
): string {
  const known = KNOWN_PROVINCIAS_COLORS[key];
  if (known) return known;
  return FALLBACK_PROVINCIAS_PALETTE[
    Math.abs(fallbackIndex) % FALLBACK_PROVINCIAS_PALETTE.length
  ];
}

export function formatProvinciasDimensionLabel(raw: string): string {
  switch (raw) {
    case 'Estaciones base 5G SA':
      return '5G SA';
    case 'Estaciones base 5G NSA':
      return '5G NSA';
    case 'Estaciones base 5G NSA DSS':
      return '5G NSA DSS';
    case 'Estaciones base 5G':
      return '5G (total)';
    case 'Estaciones base LTE':
      return '4G LTE';
    case 'Estaciones base UMTS':
      return '3G UMTS';
    case 'Estaciones base GSM/GPRS':
      return '2G GSM/GPRS';
    case 'Estaciones base GSM':
      return '2G GSM';
    case 'Estaciones base GPRS':
      return '2G GPRS';
    case 'Líneas banda ancha FTTH':
      return 'FTTH';
    case 'Líneas banda ancha HFC':
      return 'HFC';
    case 'Líneas banda ancha xDSL':
      return 'xDSL';
    case 'Líneas banda ancha otras tecnologías':
      return 'Otras tecn.';
    case 'Accesos instalados FTTH y FTTN':
      return 'FTTH y FTTN';
    case 'Accesos instalados HFC DOCSIS 3.0':
      return 'HFC DOCSIS 3.0';
    default:
      return raw;
  }
}
