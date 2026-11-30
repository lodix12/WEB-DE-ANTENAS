const ES_INT_FORMATTER = new Intl.NumberFormat('es-ES', {
  useGrouping: 'always',
  maximumFractionDigits: 0,
});

/**
 * Normaliza cadenas para búsqueda instantánea sin tildes ni distinción de mayúsculas.
 */
export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Formatea un entero con separador de miles español (`es-ES`, siempre con agrupación).
 */
export function formatEsInt(value: number): string {
  return ES_INT_FORMATTER.format(Math.round(value));
}

/**
 * Formatea una fecha ISO 8601 en español legible.
 */
export function formatDateTimeEs(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/**
 * Devuelve una marca relativa en español ("hace 2 h", "hoy", "hace 1 día").
 */
export function formatRelativeDateEs(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';

  const diffSeconds = Math.round((date.getTime() - Date.now()) / 1000);
  const absSeconds = Math.abs(diffSeconds);
  const rtf = new Intl.RelativeTimeFormat('es-ES', { numeric: 'auto' });

  if (absSeconds < 60) return 'hace instantes';
  if (absSeconds < 3600) {
    return rtf.format(Math.round(diffSeconds / 60), 'minute');
  }
  if (absSeconds < 86400) {
    return rtf.format(Math.round(diffSeconds / 3600), 'hour');
  }
  return rtf.format(Math.round(diffSeconds / 86400), 'day');
}
