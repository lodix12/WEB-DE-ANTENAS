import {
  normalizeOperatorKeyInput,
  type NovedadTipo,
  type OperatorKey,
} from '../types/antena';
import type { RedesMuyRuralesRouteSearch } from '../types/redesMuyRurales5g';
import type { UnicoRouteSearch, UnicoTerritoryTab } from '../types/unico5g';
import type { UnicoBackhaulSearch } from '../types/unicoBackhaul';

export type { UnicoBackhaulSearch };
import {
  ALL_RF_BAND_CODES,
  normalizeCommercialBandLabel,
  type RfBandCode,
} from './rfBands';
import { getCanonicalSpanishProvince } from './spanishProvinces';

export const NOVEDADES_PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

export type NovedadesPageSize = (typeof NOVEDADES_PAGE_SIZE_OPTIONS)[number];

export const DEFAULT_NOVEDADES_PAGE_SIZE: NovedadesPageSize = 25;

export function isValidNovedadesPageSize(
  value: number,
): value is NovedadesPageSize {
  return (NOVEDADES_PAGE_SIZE_OPTIONS as readonly number[]).includes(value);
}

export interface NovedadesRouteSearch {
  tipo?: NovedadTipo;
  op?: OperatorKey;
  banda?: string;
  ccaa?: string;
  prov?: string;
  fecha?: string;
  q?: string;
  filas?: NovedadesPageSize;
  pagina?: number;
}

export interface NovedadesTableViewState {
  tipoFilter: 'all' | NovedadTipo;
  operatorFilter: 'all' | OperatorKey;
  bandFilter: string;
  comunidadFilter: string;
  provinceFilter: string;
  dateFilter: string;
  searchQuery: string;
  pageSize: NovedadesPageSize;
  page: number;
}

const VALID_NOVEDADES_RF_BANDS = new Map<string, RfBandCode>(
  ALL_RF_BAND_CODES.map((code) => [code.toUpperCase(), code]),
);

const LEGACY_NOVEDADES_BAND_TO_RF_CODE: Record<string, RfBandCode> = {
  '700 MHz': 'N28',
  '800 MHz': 'B20',
  '900 MHz': 'G9',
  '1800 MHz': 'B3',
  '2100 MHz': 'B1',
  '2600 MHz': 'B7',
  '3500 MHz': 'N78',
  '26 GHz': 'N258',
};

const DMY_DATE_ONLY_REGEX = /^\d{2}\/\d{2}\/\d{4}$/;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Normaliza un valor de filtro de banda de Novedades a uno de los 11 códigos RF
 * canónicos usados en la sección de Mapa (`N28`, `N28+`, `B20`, `G9`, `B3`, `B1`,
 * `B38`, `B7`, `B7+`, `N78`, `N258`), admitiendo también alias heredados en MHz/GHz
 * para preservar compatibilidad con URLs guardadas previamente.
 */
export function normalizeNovedadesBandFilter(
  rawBand: string,
): RfBandCode | null {
  const trimmed = rawBand.trim();
  if (!trimmed || trimmed.toLowerCase() === 'all') {
    return null;
  }
  const compactUpper = trimmed.replace(/\s*\+\s*/g, '+').toUpperCase();
  const direct = VALID_NOVEDADES_RF_BANDS.get(compactUpper);
  if (direct) {
    return direct;
  }
  const normalizedLegacy = normalizeCommercialBandLabel(trimmed);
  if (Object.hasOwn(LEGACY_NOVEDADES_BAND_TO_RF_CODE, normalizedLegacy)) {
    return LEGACY_NOVEDADES_BAND_TO_RF_CODE[normalizedLegacy];
  }
  return null;
}

export function createTableSearchHelpers(
  normalizeBand: (rawBand: string) => string | null,
) {
  function validateSearch(raw: Record<string, unknown>): NovedadesRouteSearch {
    const parsed: NovedadesRouteSearch = {};

    if (raw.tipo === 'antena' || raw.tipo === 'frecuencia') {
      parsed.tipo = raw.tipo;
    }

    if (typeof raw.op === 'string') {
      const normalizedOp = normalizeOperatorKeyInput(
        raw.op.trim().toLowerCase(),
      );
      if (normalizedOp !== null) {
        parsed.op = normalizedOp;
      }
    }

    if (typeof raw.banda === 'string') {
      const normalizedBand = normalizeBand(raw.banda);
      if (normalizedBand !== null) {
        parsed.banda = normalizedBand;
      }
    }

    if (typeof raw.ccaa === 'string') {
      const trimmedCcaa = raw.ccaa.trim();
      if (trimmedCcaa.length > 0 && trimmedCcaa !== 'all') {
        parsed.ccaa = trimmedCcaa;
      }
    }

    if (typeof raw.prov === 'string') {
      const trimmedProv = raw.prov.trim();
      if (trimmedProv.length > 0 && trimmedProv !== 'all') {
        parsed.prov = getCanonicalSpanishProvince(trimmedProv) || trimmedProv;
      }
    }

    if (typeof raw.fecha === 'string') {
      const trimmedDate = raw.fecha.trim();
      if (DMY_DATE_ONLY_REGEX.test(trimmedDate)) {
        parsed.fecha = trimmedDate;
      }
    }

    if (typeof raw.q === 'string') {
      if (raw.q.length > 0) {
        parsed.q = raw.q;
      }
    } else if (typeof raw.q === 'number' && Number.isFinite(raw.q)) {
      parsed.q = String(raw.q);
    } else if (typeof raw.q === 'boolean') {
      parsed.q = String(raw.q);
    }

    let parsedFilas: number | null = null;
    if (typeof raw.filas === 'number' && Number.isInteger(raw.filas)) {
      parsedFilas = raw.filas;
    } else if (
      typeof raw.filas === 'string' &&
      /^\d+$/.test(raw.filas.trim())
    ) {
      parsedFilas = Number.parseInt(raw.filas.trim(), 10);
    }
    if (
      parsedFilas !== null &&
      isValidNovedadesPageSize(parsedFilas) &&
      parsedFilas !== DEFAULT_NOVEDADES_PAGE_SIZE
    ) {
      parsed.filas = parsedFilas;
    }

    let parsedPagina: number | null = null;
    if (typeof raw.pagina === 'number' && Number.isFinite(raw.pagina)) {
      parsedPagina = Math.trunc(raw.pagina);
    } else if (
      typeof raw.pagina === 'string' &&
      /^\d+$/.test(raw.pagina.trim())
    ) {
      parsedPagina = Number.parseInt(raw.pagina.trim(), 10);
    }
    if (parsedPagina !== null && parsedPagina > 1) {
      parsed.pagina = parsedPagina;
    }

    return parsed;
  }

  function resolveTableStateFromSearch(
    rawSearch: unknown,
  ): NovedadesTableViewState {
    const validated = validateSearch(
      isPlainRecord(rawSearch) ? rawSearch : {},
    );
    return {
      tipoFilter: validated.tipo ?? 'all',
      operatorFilter: validated.op ?? 'all',
      bandFilter: validated.banda ?? 'all',
      comunidadFilter: validated.ccaa ?? 'all',
      provinceFilter: validated.prov ?? 'all',
      dateFilter: validated.fecha ?? 'all',
      searchQuery: validated.q ?? '',
      pageSize: validated.filas ?? DEFAULT_NOVEDADES_PAGE_SIZE,
      page: validated.pagina ?? 1,
    };
  }

  function serializeTableStateToSearch(
    state: NovedadesTableViewState,
  ): NovedadesRouteSearch {
    const search: NovedadesRouteSearch = {};

    if (state.tipoFilter === 'antena' || state.tipoFilter === 'frecuencia') {
      search.tipo = state.tipoFilter;
    }
    if (state.operatorFilter !== 'all') {
      const normalizedOp = normalizeOperatorKeyInput(state.operatorFilter);
      if (normalizedOp !== null) {
        search.op = normalizedOp;
      }
    }
    if (state.bandFilter !== 'all') {
      const normalizedBand = normalizeBand(state.bandFilter);
      if (normalizedBand !== null) {
        search.banda = normalizedBand;
      }
    }
    if (
      state.comunidadFilter !== 'all' &&
      state.comunidadFilter.trim().length > 0
    ) {
      search.ccaa = state.comunidadFilter.trim();
    }
    if (
      state.provinceFilter !== 'all' &&
      state.provinceFilter.trim().length > 0
    ) {
      search.prov = state.provinceFilter.trim();
    }
    if (
      state.dateFilter !== 'all' &&
      DMY_DATE_ONLY_REGEX.test(state.dateFilter.trim())
    ) {
      search.fecha = state.dateFilter.trim();
    }
    if (state.searchQuery.length > 0) {
      search.q = state.searchQuery;
    }
    if (
      isValidNovedadesPageSize(state.pageSize) &&
      state.pageSize !== DEFAULT_NOVEDADES_PAGE_SIZE
    ) {
      search.filas = state.pageSize;
    }
    const normalizedPage = Math.trunc(
      Number.isFinite(state.page) ? state.page : 1,
    );
    if (normalizedPage > 1) {
      search.pagina = normalizedPage;
    }

    return search;
  }

  return {
    validateSearch,
    resolveTableStateFromSearch,
    serializeTableStateToSearch,
  };
}

const novedadesSearchHelpers = createTableSearchHelpers(
  normalizeNovedadesBandFilter,
);

/**
 * Valida y normaliza los parámetros de búsqueda URL de `/novedades`
 * omitiendo valores por defecto o inválidos para mantener URLs limpias
 * y restaurar exactamente filtros y paginación al volver desde el mapa.
 */
export function validateNovedadesSearch(
  raw: Record<string, unknown>,
): NovedadesRouteSearch {
  return novedadesSearchHelpers.validateSearch(raw);
}

/**
 * Resuelve el estado completo de filtros y paginación de la tabla de Novedades
 * a partir de los parámetros URL actuales.
 */
export function resolveNovedadesTableStateFromSearch(
  rawSearch: unknown,
): NovedadesTableViewState {
  return novedadesSearchHelpers.resolveTableStateFromSearch(rawSearch);
}

/**
 * Serializa el estado de filtros y paginación de la tabla de Novedades a
 * parámetros URL mínimos (omitiendo valores por defecto).
 */
export function serializeNovedadesTableStateToSearch(
  state: NovedadesTableViewState,
): NovedadesRouteSearch {
  return novedadesSearchHelpers.serializeTableStateToSearch(state);
}

const eliminacionesSearchHelpers = createTableSearchHelpers(
  normalizeNovedadesBandFilter,
);

export function validateEliminacionesSearch(
  raw: Record<string, unknown>,
): NovedadesRouteSearch {
  return eliminacionesSearchHelpers.validateSearch(raw);
}

export function resolveEliminacionesTableStateFromSearch(
  rawSearch: unknown,
): NovedadesTableViewState {
  return eliminacionesSearchHelpers.resolveTableStateFromSearch(rawSearch);
}

export function serializeEliminacionesTableStateToSearch(
  state: NovedadesTableViewState,
): NovedadesRouteSearch {
  return eliminacionesSearchHelpers.serializeTableStateToSearch(state);
}

export function validateUnico5gSearch(
  search: Record<string, unknown>,
): UnicoRouteSearch {
  const result: UnicoRouteSearch = {};

  if (search.tab === 'comunidad' || search.tab === 'provincia') {
    if (search.tab === 'comunidad') {
      result.tab = 'comunidad' as UnicoTerritoryTab;
    }
  }

  if (search.fase === '1' || search.fase === 1) {
    result.fase = '1';
  } else if (search.fase === '2' || search.fase === 2) {
    result.fase = '2';
  }

  if (
    search.band === 'N78' ||
    search.band === 'N28' ||
    search.band === 'N28+'
  ) {
    result.band = search.band;
  }

  if (typeof search.provs === 'string' && search.provs.trim().length > 0) {
    result.provs = search.provs.trim();
  }
  if (typeof search.ccaas === 'string' && search.ccaas.trim().length > 0) {
    result.ccaas = search.ccaas.trim();
  }

  return result;
}

export function validateRedesMuyRurales5gSearch(
  search: Record<string, unknown>,
): RedesMuyRuralesRouteSearch {
  const result: RedesMuyRuralesRouteSearch = {};

  if (search.tab === 'comunidad' || search.tab === 'provincia') {
    if (search.tab === 'comunidad') {
      result.tab = 'comunidad' as UnicoTerritoryTab;
    }
  }

  if (
    search.band === 'N78' ||
    search.band === 'N28' ||
    search.band === 'N28+'
  ) {
    result.band = search.band;
  }

  if (typeof search.provs === 'string' && search.provs.trim().length > 0) {
    result.provs = search.provs.trim();
  }
  if (typeof search.ccaas === 'string' && search.ccaas.trim().length > 0) {
    result.ccaas = search.ccaas.trim();
  }

  return result;
}

export function validateUnicoBackhaulSearch(
  search: Record<string, unknown>,
): UnicoBackhaulSearch {
  const result: UnicoBackhaulSearch = {};

  if (search.tab === 'comunidad' || search.tab === 'provincia') {
    if (search.tab === 'comunidad') {
      result.tab = 'comunidad' as UnicoTerritoryTab;
    }
  }

  if (typeof search.provs === 'string' && search.provs.trim().length > 0) {
    result.provs = search.provs.trim();
  }
  if (typeof search.ccaas === 'string' && search.ccaas.trim().length > 0) {
    result.ccaas = search.ccaas.trim();
  }

  return result;
}
