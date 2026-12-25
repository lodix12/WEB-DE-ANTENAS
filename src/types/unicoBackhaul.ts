import type { UnicoTerritoryTab } from './unico5g';

export type { UnicoTerritoryTab };

export type UnicoBackhaulOperatorKey =
  | 'lyntia'
  | 'avatel'
  | 'adamo'
  | 'movistar'
  | 'gurbtec'
  | 'orange'
  | 'tradia';

export type UnicoBackhaulMatchableOperatorKey = 'movistar' | 'orange';

/**
 * Orden fijo de operadoras de UNICO 5G Backhaul (de mayor a menor volumen en la convocatoria).
 * Totem Towerco Spain S.L.U. se agrupa dentro de la clave `'orange'` preservando su `empresa`.
 */
export const UNICO_BACKHAUL_OPERATOR_ORDER: readonly UnicoBackhaulOperatorKey[] =
  [
    'lyntia',
    'avatel',
    'adamo',
    'movistar',
    'gurbtec',
    'orange',
    'tradia',
  ] as const;

/** Operadoras móviles de Backhaul elegibles para emparejamiento contra el censo real de antenas. */
export const UNICO_BACKHAUL_MATCHABLE_OPERATORS: readonly UnicoBackhaulMatchableOperatorKey[] =
  ['movistar', 'orange'] as const;

/** Radio máximo en kilómetros (500 metros) para enlazar un emplazamiento Backhaul con una antena real. */
export const UNICO_BACKHAUL_MAX_MATCH_DISTANCE_KM = 0.5;

export interface UnicoBackhaulOperatorMeta {
  key: UnicoBackhaulOperatorKey;
  label: string;
  chartColor: string;
  pinColor: string;
  pinIconColor: string;
  needsDarkBorder?: boolean;
}

export const UNICO_BACKHAUL_OPERATOR_META: Record<
  UnicoBackhaulOperatorKey,
  UnicoBackhaulOperatorMeta
> = {
  lyntia: {
    key: 'lyntia',
    label: 'Lyntia',
    chartColor: '#EC4899',
    pinColor: '#EC4899',
    pinIconColor: '#000000',
  },
  avatel: {
    key: 'avatel',
    label: 'Avatel',
    chartColor: '#7C3AED',
    pinColor: '#7C3AED',
    pinIconColor: '#000000',
  },
  adamo: {
    key: 'adamo',
    label: 'ADAMO',
    chartColor: '#000000',
    pinColor: '#000000',
    pinIconColor: '#FFFFFF',
    needsDarkBorder: true,
  },
  movistar: {
    key: 'movistar',
    label: 'Telefonica',
    chartColor: '#3B82F6',
    pinColor: '#0066CC',
    pinIconColor: '#000000',
  },
  gurbtec: {
    key: 'gurbtec',
    label: 'GURBTEC',
    chartColor: '#EF4444',
    pinColor: '#DC2626',
    pinIconColor: '#000000',
  },
  orange: {
    key: 'orange',
    label: 'Orange',
    chartColor: '#F97316',
    pinColor: '#EA580C',
    pinIconColor: '#000000',
  },
  tradia: {
    key: 'tradia',
    label: 'Tradia ( Cellnex )',
    chartColor: '#16A34A',
    pinColor: '#16A34A',
    pinIconColor: '#000000',
  },
};

export interface UnicoBackhaulSite {
  id: string;
  op: UnicoBackhaulOperatorKey;
  empresa: string;
  ccaa: string;
  prov: string;
  mun: string;
  lat: number;
  lon: number;
}

export interface UnicoBackhaulDeclaredOperatorSummary {
  total: number;
  declared: number;
}

export interface UnicoBackhaulDeclaredSummary {
  eligibleTotal: number;
  declared: number;
  byOperator: Record<
    UnicoBackhaulMatchableOperatorKey,
    UnicoBackhaulDeclaredOperatorSummary
  >;
}

export interface UnicoBackhaulDataset {
  schemaVersion: number;
  program: string;
  updatedAt: string;
  total: number;
  operators: Record<UnicoBackhaulOperatorKey, number>;
  declaredUpdatedAt?: string | null;
  declaredSummary?: UnicoBackhaulDeclaredSummary | null;
  declaredMasks?: number[];
  antenas: UnicoBackhaulSite[];
}

export interface UnicoBackhaulDeclaredMatch {
  projectId: string;
  op: UnicoBackhaulMatchableOperatorKey;
  empresa: string;
  distKm: number;
  mun: string;
  prov: string;
  ccaa: string;
}

export interface UnicoBackhaulMatchResult {
  declaredProjectIds: ReadonlySet<string>;
  declaredRealAntennasById: ReadonlyMap<string, UnicoBackhaulDeclaredMatch>;
  matchedRealAntennaIdByProjectId: ReadonlyMap<string, string>;
  declaredMasks: number[];
  declaredSummary: UnicoBackhaulDeclaredSummary;
}

export interface UnicoBackhaulOperatorCountStat {
  key: UnicoBackhaulOperatorKey;
  meta: UnicoBackhaulOperatorMeta;
  total: number;
  pctOfTotal: number;
}

export interface UnicoBackhaulMatchableOperatorStat {
  key: UnicoBackhaulMatchableOperatorKey;
  meta: UnicoBackhaulOperatorMeta;
  total: number;
  declared: number;
  pctDeclared: number;
}

export interface UnicoBackhaulSimpleSummary {
  totalSites: number;
  eligibleTotal: number;
  totalDeclared: number;
  pctDeclaredGlobal: number;
  byOperator: UnicoBackhaulOperatorCountStat[];
  byMatchableOperator: UnicoBackhaulMatchableOperatorStat[];
}

export interface UnicoBackhaulSearch {
  tab?: UnicoTerritoryTab;
  provs?: string;
  ccaas?: string;
}

export type UnicoBackhaulRouteSearch = UnicoBackhaulSearch;
