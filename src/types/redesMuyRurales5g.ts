import {
  UNICO_DECLARED_BAND_TABS,
  UNICO_OPERATOR_META,
  type UnicoDeclaredBandFilter,
  type UnicoDeclaredOperatorSummary,
  type UnicoOperatorCountStat,
  type UnicoOperatorMeta,
  type UnicoSimpleSummary,
  type UnicoTerritoryTab,
} from './unico5g';

export {
  UNICO_DECLARED_BAND_TABS,
  UNICO_OPERATOR_META,
  type UnicoDeclaredBandFilter,
  type UnicoDeclaredOperatorSummary,
  type UnicoOperatorCountStat,
  type UnicoOperatorMeta,
  type UnicoSimpleSummary,
  type UnicoTerritoryTab,
};

export type RedesMuyRuralesOperatorKey = 'movistar' | 'orange';

/**
 * Orden fijo de operadoras en 5G Redes Muy Rurales (solo Telefónica y Orange).
 * Todas las entidades de Orange, UTE Orange, Xfera/MasOrange y Avatel se agrupan en "Orange".
 */
export const RMR_OPERATOR_ORDER: readonly RedesMuyRuralesOperatorKey[] = [
  'movistar',
  'orange',
] as const;

export interface RedesMuyRuralesAntennaRecord {
  id: string;
  op: RedesMuyRuralesOperatorKey;
  empresa: string;
  ccaa: string;
  prov: string;
  mun: string;
  lat: number;
  lon: number;
}

export interface RedesMuyRuralesEntityBreakdown {
  empresa: string;
  total: number;
}

export interface RedesMuyRuralesOperatorDatasetSummary {
  key: RedesMuyRuralesOperatorKey;
  label: string;
  total: number;
  entities: RedesMuyRuralesEntityBreakdown[];
}

export interface RedesMuyRuralesDeclaredSummary {
  total: number;
  declared: number;
  byBand: {
    all: number;
    N78: number;
    N28: number;
    'N28+': number;
  };
  byOperator: Record<RedesMuyRuralesOperatorKey, UnicoDeclaredOperatorSummary>;
}

export interface RedesMuyRuralesDataset {
  updatedAt: string;
  declaredUpdatedAt?: string;
  total: number;
  operators: Record<
    RedesMuyRuralesOperatorKey,
    RedesMuyRuralesOperatorDatasetSummary
  >;
  antenas: RedesMuyRuralesAntennaRecord[];
  declaredMasks?: number[];
  declaredSummary?: RedesMuyRuralesDeclaredSummary;
}

export interface RedesMuyRuralesDeclaredMatchedEntry {
  rmrId: string;
  op: RedesMuyRuralesOperatorKey;
  empresa: string;
  mun: string;
  prov: string;
  lat: number;
  lon: number;
  distanceKm: number;
}

export interface RedesMuyRuralesDeclaredRealAntennaMatch {
  antennaId: string;
  op: RedesMuyRuralesOperatorKey;
  declaredBits: number;
  minDistanceKm: number;
  entries: RedesMuyRuralesDeclaredMatchedEntry[];
}

export interface RedesMuyRuralesDeclaredMatchResult {
  declaredMasks: Uint16Array;
  declaredRealAntennasById: ReadonlyMap<
    string,
    RedesMuyRuralesDeclaredRealAntennaMatch
  >;
}

export interface RedesMuyRuralesRouteSearch {
  tab?: UnicoTerritoryTab;
  band?: UnicoDeclaredBandFilter;
  provs?: string;
  ccaas?: string;
}
