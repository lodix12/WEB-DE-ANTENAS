import type { DerivedAntenasStructures } from '../hooks/useAntenasData';
import type { AntennaRecord, EliminacionRecord } from '../types/antena';
import { resolveNovedadCanonicalAntennaId } from './novedadesMapFilter';
import {
  computeAntennaRfBandMask,
  extractConcessionDeclarationYear,
} from './rfBands';

/** Rango inclusivo de años de primera declaración de concesiones MINETUR. */
export interface DeclarationYearRange {
  start: number;
  end: number;
}

/** Índice precalculado de antenas y máscaras de bandas dentro del rango de años activo. */
export interface YearMapMatchIndex {
  matchedAntennaIds: ReadonlySet<string>;
  yearBandMaskByAntennaId: ReadonlyMap<string, number>;
  /**
   * IDs de antenas cuya primera concesión se declaró dentro del rango de años activo
   * (sin ninguna concesión anterior a `start` ni con año desconocido), permitiendo
   * ampliaciones posteriores (`year > end`).
   */
  newAntennaIds: ReadonlySet<string>;
  /**
   * Máscara RF de 11 bits por ID de antena correspondiente a las bandas cuyas
   * concesiones son todas estrictamente posteriores al año final del rango (`year > end`,
   * sin ninguna concesión `<= end`). Se calcula para todas las antenas (incluido el modo
   * `TODAS`) y se omite cuando vale `0`.
   */
  futureBandMaskByAntennaId: ReadonlyMap<string, number>;
}

/**
 * Normaliza un rango de años truncando ambos extremos a enteros y asegurando `start <= end`.
 */
export function normalizeDeclarationYearRange(
  range: DeclarationYearRange,
): DeclarationYearRange {
  const rawStart = Math.trunc(range.start);
  const rawEnd = Math.trunc(range.end);
  return rawStart <= rawEnd
    ? { start: rawStart, end: rawEnd }
    : { start: rawEnd, end: rawStart };
}

/**
 * Formatea un rango de años normalizado para etiquetas de UI (p. ej. `"2024"` o `"2022–2025"`).
 */
export function formatDeclarationYearRangeLabel(
  range: DeclarationYearRange,
): string {
  const { start, end } = normalizeDeclarationYearRange(range);
  return start === end ? String(start) : `${start}–${end}`;
}

/**
 * Recopila el conjunto de años de primera declaración presentes en las concesiones
 * de las estaciones proporcionadas.
 */
export function collectAvailableDeclarationYears(
  antenas: readonly AntennaRecord[] | undefined,
): ReadonlySet<number> {
  const years = new Set<number>();
  if (!antenas || antenas.length === 0) {
    return years;
  }
  for (let i = 0; i < antenas.length; i++) {
    const concesiones = antenas[i]?.concesiones;
    if (!Array.isArray(concesiones) || concesiones.length === 0) {
      continue;
    }
    for (let j = 0; j < concesiones.length; j++) {
      const year = extractConcessionDeclarationYear(concesiones[j]?.ref);
      if (year !== null) {
        years.add(year);
      }
    }
  }
  return years;
}

/**
 * Genera una cuadrícula continua `[min..max]` de años seleccionables a partir de los
 * años disponibles y, opcionalmente, el rango aplicado actualmente.
 */
export function getSelectableDeclarationYearsGrid(
  availableYears: ReadonlySet<number>,
  appliedRange?: DeclarationYearRange | null,
): number[] {
  let minYear = Number.POSITIVE_INFINITY;
  let maxYear = Number.NEGATIVE_INFINITY;

  for (const year of availableYears) {
    if (!Number.isFinite(year)) continue;
    const truncated = Math.trunc(year);
    if (truncated < minYear) minYear = truncated;
    if (truncated > maxYear) maxYear = truncated;
  }

  if (appliedRange != null) {
    const normalized = normalizeDeclarationYearRange(appliedRange);
    if (Number.isFinite(normalized.start) && Number.isFinite(normalized.end)) {
      if (normalized.start < minYear) minYear = normalized.start;
      if (normalized.end > maxYear) maxYear = normalized.end;
    }
  }

  if (
    !Number.isFinite(minYear) ||
    !Number.isFinite(maxYear) ||
    minYear > maxYear
  ) {
    return [];
  }

  const grid: number[] = [];
  for (let year = minYear; year <= maxYear; year++) {
    grid.push(year);
  }
  return grid;
}

/**
 * Comprueba si una antena dispone de al menos una concesión cuyo año de primera
 * declaración esté dentro del rango inclusivo indicado.
 */
export function antennaHasDeclarationInYearRange(
  ant: Pick<AntennaRecord, 'concesiones'> | null | undefined,
  range: DeclarationYearRange,
): boolean {
  const concesiones = ant?.concesiones;
  if (!Array.isArray(concesiones) || concesiones.length === 0) {
    return false;
  }
  const { start, end } = normalizeDeclarationYearRange(range);
  for (let i = 0; i < concesiones.length; i++) {
    const year = extractConcessionDeclarationYear(concesiones[i]?.ref);
    if (year !== null && year >= start && year <= end) {
      return true;
    }
  }
  return false;
}

/**
 * Calcula la máscara de bandas RF de una antena considerando únicamente las concesiones
 * declaradas dentro del rango de años inclusivo indicado (`0` si no hay ninguna válida).
 */
export function computeAntennaYearRangeBandMask(
  ant: Pick<AntennaRecord, 'concesiones'> | null | undefined,
  range: DeclarationYearRange,
): number {
  const concesiones = ant?.concesiones;
  if (!Array.isArray(concesiones) || concesiones.length === 0) {
    return 0;
  }
  const { start, end } = normalizeDeclarationYearRange(range);
  const frecuencias: string[] = [];
  for (let i = 0; i < concesiones.length; i++) {
    const item = concesiones[i];
    if (!item || typeof item.freq !== 'string') {
      continue;
    }
    const year = extractConcessionDeclarationYear(item.ref);
    if (year !== null && year >= start && year <= end) {
      frecuencias.push(item.freq);
    }
  }
  return frecuencias.length > 0 ? computeAntennaRfBandMask({ frecuencias }) : 0;
}

/**
 * Construye en un único barrido el conjunto de IDs de antenas y las máscaras RF por ID
 * correspondientes a las concesiones activas declaradas en el rango de años activo, así
 * como la máscara de bandas cuyas concesiones activas son todas estrictamente posteriores
 * a `end`. Si se pasan `eliminaciones`, las frecuencias retiradas (`tipo: 'frecuencia'`)
 * con año válido en `codigoBanda` se conservan como referencia del año de primera
 * declaración para determinar cuándo una antena es nueva.
 */
export function buildYearMapMatchIndex(
  derived: DerivedAntenasStructures | null,
  range: DeclarationYearRange | null,
  eliminaciones?: readonly EliminacionRecord[],
): YearMapMatchIndex {
  if (!derived || !range) {
    return {
      matchedAntennaIds: new Set<string>(),
      yearBandMaskByAntennaId: new Map<string, number>(),
      newAntennaIds: new Set<string>(),
      futureBandMaskByAntennaId: new Map<string, number>(),
    };
  }

  let earliestRemovedYearByAntennaId: Map<string, number> | null = null;
  if (eliminaciones && eliminaciones.length > 0) {
    for (let i = 0; i < eliminaciones.length; i++) {
      const row = eliminaciones[i];
      if (!row || row.tipo !== 'frecuencia') {
        continue;
      }
      const removedYear = extractConcessionDeclarationYear(row.codigoBanda);
      if (removedYear === null) {
        continue;
      }
      const canonicalId = resolveNovedadCanonicalAntennaId(row, derived);
      if (!canonicalId) {
        continue;
      }
      if (earliestRemovedYearByAntennaId === null) {
        earliestRemovedYearByAntennaId = new Map<string, number>();
      }
      const prev = earliestRemovedYearByAntennaId.get(canonicalId);
      if (prev === undefined || removedYear < prev) {
        earliestRemovedYearByAntennaId.set(canonicalId, removedYear);
      }
    }
  }

  const { start, end } = normalizeDeclarationYearRange(range);
  const matchedAntennaIds = new Set<string>();
  const yearBandMaskByAntennaId = new Map<string, number>();
  const newAntennaIds = new Set<string>();
  const futureBandMaskByAntennaId = new Map<string, number>();
  const { antenas } = derived.dataset;

  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];
    const concesiones = ant.concesiones;
    if (!Array.isArray(concesiones) || concesiones.length === 0) {
      continue;
    }

    let hasActiveInRange = false;
    let hasBeforeStartOrUnknown = false;
    let inRangeFreqs: string[] | null = null;
    let upToEndFreqs: string[] | null = null;
    let postEndFreqs: string[] | null = null;

    for (let j = 0; j < concesiones.length; j++) {
      const item = concesiones[j];
      const year = extractConcessionDeclarationYear(item?.ref);
      const freq = typeof item?.freq === 'string' ? item.freq : null;
      if (year !== null && year <= end) {
        if (freq !== null) {
          if (upToEndFreqs === null) {
            upToEndFreqs = [freq];
          } else {
            upToEndFreqs.push(freq);
          }
        }
        if (year >= start) {
          hasActiveInRange = true;
          if (freq !== null) {
            if (inRangeFreqs === null) {
              inRangeFreqs = [freq];
            } else {
              inRangeFreqs.push(freq);
            }
          }
        } else {
          hasBeforeStartOrUnknown = true;
        }
      } else if (year !== null && year > end) {
        if (freq !== null) {
          if (postEndFreqs === null) {
            postEndFreqs = [freq];
          } else {
            postEndFreqs.push(freq);
          }
        }
      } else {
        hasBeforeStartOrUnknown = true;
      }
    }

    const minRemovedYear =
      earliestRemovedYearByAntennaId?.get(ant.id) ?? null;
    if (minRemovedYear !== null && minRemovedYear < start) {
      hasBeforeStartOrUnknown = true;
    }
    const isFirstRemovedInRange =
      minRemovedYear !== null &&
      minRemovedYear >= start &&
      minRemovedYear <= end &&
      !hasBeforeStartOrUnknown;

    if (postEndFreqs !== null && postEndFreqs.length > 0) {
      const postEndMask = computeAntennaRfBandMask({
        frecuencias: postEndFreqs,
      });
      if (postEndMask !== 0) {
        const upToEndMask =
          upToEndFreqs !== null && upToEndFreqs.length > 0
            ? computeAntennaRfBandMask({ frecuencias: upToEndFreqs })
            : 0;
        const futureMask = postEndMask & ~upToEndMask;
        if (futureMask !== 0) {
          futureBandMaskByAntennaId.set(ant.id, futureMask);
        }
      }
    }

    if (!hasActiveInRange && !isFirstRemovedInRange) {
      continue;
    }

    matchedAntennaIds.add(ant.id);
    if (!hasBeforeStartOrUnknown) {
      newAntennaIds.add(ant.id);
    }
    if (inRangeFreqs !== null && inRangeFreqs.length > 0) {
      const mask = computeAntennaRfBandMask({ frecuencias: inRangeFreqs });
      if (mask !== 0) {
        yearBandMaskByAntennaId.set(ant.id, mask);
      }
    }
  }

  return {
    matchedAntennaIds,
    yearBandMaskByAntennaId,
    newAntennaIds,
    futureBandMaskByAntennaId,
  };
}

/**
 * Combina las máscaras de resaltado de bandas entre `NOVEDADES` y `AÑO`:
 * - Si ambos mapas están definidos, devuelve su intersección bit a bit (omitiendo máscaras `0`).
 * - Si solo uno está definido, lo devuelve directamente sin copiar.
 * - Si ninguno está definido, devuelve `undefined`.
 */
export function combineScopedBandHighlightMasks(
  novedadBandMaskById?: ReadonlyMap<string, number> | null,
  yearBandMaskById?: ReadonlyMap<string, number> | null,
): ReadonlyMap<string, number> | undefined {
  if (novedadBandMaskById != null && yearBandMaskById != null) {
    const combined = new Map<string, number>();
    const [smaller, larger] =
      novedadBandMaskById.size <= yearBandMaskById.size
        ? [novedadBandMaskById, yearBandMaskById]
        : [yearBandMaskById, novedadBandMaskById];
    for (const [id, maskA] of smaller) {
      const maskB = larger.get(id);
      if (maskB === undefined) {
        continue;
      }
      const intersection = maskA & maskB;
      if (intersection !== 0) {
        combined.set(id, intersection);
      }
    }
    return combined;
  }
  if (novedadBandMaskById != null) {
    return novedadBandMaskById;
  }
  if (yearBandMaskById != null) {
    return yearBandMaskById;
  }
  return undefined;
}

/**
 * Combina los conjuntos de antenas totalmente nuevas entre `NOVEDADES` y `AÑO`:
 * - Si ambos conjuntos están definidos, devuelve su intersección.
 * - Si solo uno está definido, lo devuelve directamente sin copiar.
 * - Si ninguno está definido, devuelve `undefined`.
 */
export function combineScopedNewAntennaIds(
  novedadNewAntennaIds?: ReadonlySet<string> | null,
  yearNewAntennaIds?: ReadonlySet<string> | null,
): ReadonlySet<string> | undefined {
  if (novedadNewAntennaIds != null && yearNewAntennaIds != null) {
    const combined = new Set<string>();
    const [smaller, larger] =
      novedadNewAntennaIds.size <= yearNewAntennaIds.size
        ? [novedadNewAntennaIds, yearNewAntennaIds]
        : [yearNewAntennaIds, novedadNewAntennaIds];
    for (const id of smaller) {
      if (larger.has(id)) {
        combined.add(id);
      }
    }
    return combined;
  }
  if (novedadNewAntennaIds != null) {
    return novedadNewAntennaIds;
  }
  if (yearNewAntennaIds != null) {
    return yearNewAntennaIds;
  }
  return undefined;
}
