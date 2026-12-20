import {
  normalizeOperatorKeyInput,
  type AntennaRecord,
  type NovedadRecord,
} from '../types/antena';
import type { DerivedAntenasStructures } from '../hooks/useAntenasData';
import { extractScanDayDmy } from '../hooks/useNovedadesData';
import { computeAntennaRfBandMask } from './rfBands';

/**
 * Rango inclusivo de fechas naturales en huso horario `Europe/Madrid`
 * representado en formato ISO corto `"YYYY-MM-DD"`.
 */
export interface NovedadesDateRange {
  start: string;
  end: string;
}

export interface NovedadesMapMatchIndex {
  /** IDs canónicos de `antenas.json` con al menos 1 novedad en el rango de fechas */
  matchedAntennaIds: ReadonlySet<string>;
  /**
   * Máscara RF de 11 bits calculada exclusivamente a partir de las novedades de tipo
   * `'frecuencia'` detectadas para cada antena dentro del rango de fechas activo.
   */
  novedadBandMaskByAntennaId: ReadonlyMap<string, number>;
  /**
   * IDs canónicos de `antenas.json` que fueron registrados como antena nueva
   * (`tipo === 'antena'`) dentro del rango de fechas activo.
   */
  newAntennaIds: ReadonlySet<string>;
}

export interface CalendarDayCell {
  /** Fecha ISO `"YYYY-MM-DD"`, o `null` para huecos de alineación fuera del mes */
  iso: string | null;
  /** Día del mes (1..31), o `null` para huecos */
  day: number | null;
}

export const DEFAULT_NOVEDADES_LOOKBACK_DAYS = 7;

export const SPANISH_MONTH_NAMES: readonly string[] = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export const SPANISH_WEEKDAYS_SHORT: readonly string[] = [
  'LUN',
  'MAR',
  'MIÉ',
  'JUE',
  'VIE',
  'SÁB',
  'DOM',
];

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DMY_DATE_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;

const MADRID_YMD_FORMATTER = new Intl.DateTimeFormat('es-ES', {
  timeZone: 'Europe/Madrid',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Valida que una cadena tenga formato `"YYYY-MM-DD"` y corresponda a una fecha
 * real del calendario gregoriano (evitando p. ej. `"2026-02-31"`).
 */
export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_RE.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/**
 * Descompone `"YYYY-MM-DD"` en `{ year, monthIndex0, day }` o devuelve `null` si no es válida.
 */
export function parseIsoDateParts(
  isoDate: string,
): { year: number; monthIndex0: number; day: number } | null {
  if (!isValidIsoDate(isoDate)) return null;
  const [y, m, d] = isoDate.trim().split('-').map(Number);
  return { year: y, monthIndex0: m - 1, day: d };
}

/**
 * Formatea año, mes (0..11) y día (1..31) como `"YYYY-MM-DD"`.
 */
export function formatIsoDateParts(
  year: number,
  monthIndex0: number,
  day: number,
): string {
  const y = String(year).padStart(4, '0');
  const m = String(monthIndex0 + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Devuelve la fecha natural actual (`"YYYY-MM-DD"`) en huso horario español (`Europe/Madrid`).
 */
export function getTodayMadridIsoDate(now: Date = new Date()): string {
  const parts = MADRID_YMD_FORMATTER.formatToParts(now);
  let year = '';
  let month = '';
  let day = '';
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.type === 'year') year = part.value;
    else if (part.type === 'month') month = part.value;
    else if (part.type === 'day') day = part.value;
  }
  if (year && month && day) {
    return `${year.padStart(4, '0')}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }
  return formatIsoDateParts(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
}

/**
 * Desplaza una fecha `"YYYY-MM-DD"` un número entero de días usando aritmética UTC
 * pura para evitar desviaciones por cambios de hora (DST).
 */
export function shiftIsoDateDays(isoDate: string, deltaDays: number): string {
  const parsed = parseIsoDateParts(isoDate);
  if (!parsed) return isoDate;
  const dt = new Date(
    Date.UTC(parsed.year, parsed.monthIndex0, parsed.day + deltaDays),
  );
  return formatIsoDateParts(
    dt.getUTCFullYear(),
    dt.getUTCMonth(),
    dt.getUTCDate(),
  );
}

/**
 * Calcula el rango por defecto de los últimos 7 días naturales en hora de España
 * (`[hoy - 6 días, hoy]`, 7 días completos incluyendo hoy).
 */
export function getDefaultNovedadesDateRange(
  now: Date = new Date(),
): NovedadesDateRange {
  const today = getTodayMadridIsoDate(now);
  const start = shiftIsoDateDays(today, -(DEFAULT_NOVEDADES_LOOKBACK_DAYS - 1));
  return { start, end: today };
}

/**
 * Normaliza un rango de fechas garantizando `start <= end`.
 */
export function normalizeNovedadesDateRange(
  range: NovedadesDateRange,
): NovedadesDateRange {
  if (range.start <= range.end) {
    return range;
  }
  return { start: range.end, end: range.start };
}

/**
 * Comprueba si `range` equivale al rango por defecto ("últimos 7 días" hasta hoy).
 */
export function isDefaultNovedadesDateRange(
  range: NovedadesDateRange | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!range) return true;
  const normalized = normalizeNovedadesDateRange(range);
  const def = getDefaultNovedadesDateRange(now);
  return normalized.start === def.start && normalized.end === def.end;
}

/**
 * Convierte `"YYYY-MM-DD"` a formato español `"DD/MM/YYYY"`.
 */
export function formatIsoDateToDmy(isoDate: string): string {
  const match = ISO_DATE_RE.exec(isoDate.trim());
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Extrae el día natural `"YYYY-MM-DD"` en `Europe/Madrid` de una fila de `novedades.json`,
 * manteniendo coherencia exacta con la fecha mostrada en la vista de Novedades.
 */
export function extractNovedadMadridIsoDate(
  row: Pick<NovedadRecord, 'scannedAt' | 'fecha'>,
): string | null {
  const dmy = extractScanDayDmy(row.scannedAt, row.fecha);
  const match = DMY_DATE_RE.exec(dmy.trim());
  if (!match) return null;
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  return isValidIsoDate(iso) ? iso : null;
}

/**
 * Recopila todas las fechas (`"YYYY-MM-DD"` en `Europe/Madrid`) que contienen al menos
 * una novedad registrada en `novedades.json` para destacarlas en el calendario.
 */
export function collectAvailableNovedadesDates(
  novedades: readonly NovedadRecord[] | undefined,
): ReadonlySet<string> {
  const dates = new Set<string>();
  if (!novedades || novedades.length === 0) {
    return dates;
  }
  for (let i = 0; i < novedades.length; i++) {
    const dayIso = extractNovedadMadridIsoDate(novedades[i]);
    if (dayIso) {
      dates.add(dayIso);
    }
  }
  return dates;
}

/**
 * Resuelve el `AntennaRecord.id` vigente en `antenas.json` correspondiente a una fila
 * de `novedades.json`, buscando primero por `antennaId` exacto y como respaldo por
 * `(op, codigo)` sobre `derived.byNormalizedGid` (cubriendo estaciones fusionadas
 * mediante `mergedGids` sin colisiones entre operadoras que comparten `Gis_ID`).
 */
export function resolveNovedadCanonicalAntennaId(
  row: Pick<NovedadRecord, 'antennaId' | 'codigo' | 'op' | 'opRaw'>,
  derived: DerivedAntenasStructures,
): string | null {
  if (row.antennaId) {
    const exact = derived.byId.get(row.antennaId);
    if (exact) {
      return exact.id;
    }
  }

  const normalizedGid = row.codigo.trim().toUpperCase();
  if (!normalizedGid) return null;

  const rowOp = normalizeOperatorKeyInput(row.op, row.opRaw) ?? row.op;
  const byNormEntry = derived.byNormalizedGid.get(normalizedGid);
  if (byNormEntry) {
    if (Array.isArray(byNormEntry)) {
      for (let i = 0; i < byNormEntry.length; i++) {
        const candidate = byNormEntry[i];
        if (candidate.op === rowOp) {
          return candidate.id;
        }
      }
    } else if (byNormEntry.op === rowOp) {
      return byNormEntry.id;
    }
  }

  const byGidFallback: AntennaRecord | undefined = derived.byGid.get(
    row.codigo.trim(),
  );
  if (byGidFallback && byGidFallback.op === rowOp) {
    return byGidFallback.id;
  }

  return null;
}

/**
 * Construye el índice O(1) de antenas con novedades dentro del rango `[start, end]`
 * y la máscara RF de 11 bits correspondiente únicamente a las bandas nuevas de cada
 * antena en dicho rango (para combinar el filtro `NOVEDADES` a nivel de banda nueva).
 */
export function buildNovedadesMapMatchIndex(
  derived: DerivedAntenasStructures | null,
  novedades: readonly NovedadRecord[] | undefined,
  range: NovedadesDateRange,
): NovedadesMapMatchIndex {
  const matchedAntennaIds = new Set<string>();
  const novedadBandMaskByAntennaId = new Map<string, number>();
  const newAntennaIds = new Set<string>();

  if (!derived || !novedades || novedades.length === 0) {
    return { matchedAntennaIds, novedadBandMaskByAntennaId, newAntennaIds };
  }

  const { start, end } = normalizeNovedadesDateRange(range);
  const freqsByAntennaId = new Map<string, string[]>();

  for (let i = 0; i < novedades.length; i++) {
    const row = novedades[i];
    const dayIso = extractNovedadMadridIsoDate(row);
    if (!dayIso || dayIso < start || dayIso > end) {
      continue;
    }

    const canonicalId = resolveNovedadCanonicalAntennaId(row, derived);
    if (!canonicalId) {
      continue;
    }

    matchedAntennaIds.add(canonicalId);

    if (row.tipo === 'antena') {
      newAntennaIds.add(canonicalId);
    } else if (row.tipo === 'frecuencia' && row.frecuencia.trim()) {
      let list = freqsByAntennaId.get(canonicalId);
      if (!list) {
        list = [];
        freqsByAntennaId.set(canonicalId, list);
      }
      list.push(row.frecuencia);
    }
  }

  freqsByAntennaId.forEach((frecuencias, antennaId) => {
    const mask = computeAntennaRfBandMask({ frecuencias });
    if (mask !== 0) {
      novedadBandMaskByAntennaId.set(antennaId, mask);
    }
  });

  return { matchedAntennaIds, novedadBandMaskByAntennaId, newAntennaIds };
}

/**
 * Construye la cuadrícula semanal (lunes a domingo) de un mes concreto, rellenando
 * inicio y fin con celdas vacías para mantener filas completas de 7 columnas.
 */
export function buildCalendarMonthCells(
  year: number,
  monthIndex0: number,
): CalendarDayCell[] {
  const firstDayUtc = new Date(Date.UTC(year, monthIndex0, 1));
  const daysInMonth = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
  // Convertir domingo=0..sábado=6 -> lunes=0..domingo=6
  const leadingBlanks = (firstDayUtc.getUTCDay() + 6) % 7;

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < leadingBlanks; i++) {
    cells.push({ iso: null, day: null });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({
      iso: formatIsoDateParts(year, monthIndex0, day),
      day,
    });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ iso: null, day: null });
  }
  return cells;
}

/**
 * Devuelve la lista ordenada de años seleccionables en el selector `AÑO` del calendario,
 * abarcando los datos disponibles, el año actual y las fechas en edición.
 */
export function getSelectableCalendarYears(
  availableDates: ReadonlySet<string>,
  todayIso: string,
  draftStart: string,
  draftEnd: string,
): number[] {
  const todayParts = parseIsoDateParts(todayIso);
  const currentYear = todayParts ? todayParts.year : new Date().getUTCFullYear();
  let minYear = currentYear - 1;
  let maxYear = currentYear;

  const inspectIso = (iso: string) => {
    const p = parseIsoDateParts(iso);
    if (!p) return;
    if (p.year < minYear) minYear = p.year;
    if (p.year > maxYear) maxYear = p.year;
  };

  inspectIso(draftStart);
  inspectIso(draftEnd);
  availableDates.forEach(inspectIso);

  const years: number[] = [];
  for (let y = minYear; y <= maxYear; y++) {
    years.push(y);
  }
  return years;
}
