import type { FeatureCollection, Point } from 'geojson';
import {
  getDetalleEstacionUrl,
  OPERATOR_META,
  type AntennaRecord,
} from '../types/antena';
import type { RadarPoint } from '../types/map';
import {
  bearingToCardinal,
  calculateBearingDeg,
  haversineDistanceKm,
} from './geo';

export {
  formatDateTimeEs,
  formatRelativeDateEs,
  normalizeSearchText,
} from './formatters';

/**
 * Detecta si el texto introducido corresponde a coordenadas WGS84 (ej. "40.4168, -3.7038").
 */
export function parseCoordinateInput(
  raw: string,
): { lat: number; lon: number } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Formato estándar: "40.4168, -3.7038" o "40.4168 -3.7038" o "40,4168; -3,7038"
  const match =
    /^([+-]?\d{1,2}(?:\.\d+))\s*[,;\s]\s*([+-]?\d{1,3}(?:\.\d+))$/.exec(
      trimmed,
    ) ??
    /^([+-]?\d{1,2}(?:,\d+))\s*[;\s]\s*([+-]?\d{1,3}(?:,\d+))$/.exec(trimmed);

  if (!match) return null;

  const lat = Number(match[1].replace(',', '.'));
  const lon = Number(match[2].replace(',', '.'));

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;

  return { lat, lon };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\n\r;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export interface ExportedAntennaJsonItem extends AntennaRecord {
  bandas: string[];
  frecuencias: string[];
  operador: string;
  fichaMinetur: string;
  distanciaMetros?: number;
  acimutGrados?: number;
  rumboCardinal?: string;
}

export interface CustomAntenasJsonExport {
  updatedAt: string;
  source: 'Redes Moviles España';
  total: number;
  radarPoint?: {
    lat: number;
    lon: number;
    label?: string;
    radiusKm?: number;
  };
  antenas: ExportedAntennaJsonItem[];
}

/**
 * Construye el objeto de exportación en el esquema JSON propio limpio de Redes Moviles España.
 */
export function buildCustomJsonExportPayload(
  antenas: AntennaRecord[],
  radarPoint?: RadarPoint | null,
): CustomAntenasJsonExport {
  const items: ExportedAntennaJsonItem[] = antenas.map((ant) => {
    const baseItem: ExportedAntennaJsonItem = {
      ...ant,
      bandas: ant.bandas ? [...ant.bandas] : [],
      frecuencias: ant.frecuencias ? [...ant.frecuencias] : [],
      operador: OPERATOR_META[ant.op].shortName,
      fichaMinetur: getDetalleEstacionUrl(ant),
    };

    if (radarPoint) {
      const distKm = haversineDistanceKm(
        radarPoint.lat,
        radarPoint.lon,
        ant.lat,
        ant.lon,
      );
      const bearing = calculateBearingDeg(
        radarPoint.lat,
        radarPoint.lon,
        ant.lat,
        ant.lon,
      );
      baseItem.distanciaMetros = Math.round(distKm * 1000);
      baseItem.acimutGrados = Math.round(bearing);
      baseItem.rumboCardinal = bearingToCardinal(bearing);
    }

    return baseItem;
  });

  const payload: CustomAntenasJsonExport = {
    updatedAt: new Date().toISOString(),
    source: 'Redes Moviles España',
    total: items.length,
    ...(radarPoint
      ? {
          radarPoint: {
            lat: radarPoint.lat,
            lon: radarPoint.lon,
            ...(radarPoint.label !== undefined ? { label: radarPoint.label } : {}),
            ...(radarPoint.radiusKm !== undefined
              ? { radiusKm: radarPoint.radiusKm }
              : {}),
          },
        }
      : {}),
    antenas: items,
  };

  return payload;
}

/**
 * Construye la FeatureCollection GeoJSON secundaria con bandas y frecuencias asignadas.
 */
export function buildGeoJsonExportCollection(
  antenas: AntennaRecord[],
): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: antenas.map((ant) => ({
      type: 'Feature',
      id: ant.gid,
      geometry: {
        type: 'Point',
        coordinates: [ant.lon, ant.lat],
      },
      properties: {
        id: ant.id,
        gid: ant.gid,
        operadorClave: ant.op,
        operador: OPERATOR_META[ant.op].shortName,
        razonSocial: ant.opRaw,
        direccion: ant.dir,
        municipio: ant.mun,
        provincia: ant.prov,
        bandas: ant.bandas ? [...ant.bandas] : [],
        frecuencias: ant.frecuencias ? [...ant.frecuencias] : [],
        fichaMinetur: getDetalleEstacionUrl(ant),
      },
    })),
  };
}

/**
 * Construye el contenido CSV (UTF-8 sin BOM) con Bandas_MHz y Frecuencias_MHz.
 */
export function buildCsvExportContent(
  antenas: AntennaRecord[],
  radarPoint?: RadarPoint | null,
): string {
  const headers = [
    'Gis_ID',
    'Identificador_Oficial',
    'Operador',
    'Razon_Social',
    'Provincia',
    'Municipio',
    'Direccion',
    'Latitud_WGS84',
    'Longitud_WGS84',
    'Bandas_MHz',
    'Frecuencias_MHz',
    ...(radarPoint
      ? ['Distancia_Metros', 'Acimut_Grados', 'Rumbo_Cardinal']
      : []),
    'URL_Ficha_MINETUR',
  ];

  const lines: string[] = [headers.join(',')];

  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];
    const row: Array<string | number> = [
      ant.gid,
      ant.id,
      OPERATOR_META[ant.op].shortName,
      ant.opRaw,
      ant.prov,
      ant.mun,
      ant.dir,
      ant.lat.toFixed(6),
      ant.lon.toFixed(6),
      (ant.bandas ?? []).join('; '),
      (ant.frecuencias ?? []).join('; '),
    ];

    if (radarPoint) {
      const distKm = haversineDistanceKm(
        radarPoint.lat,
        radarPoint.lon,
        ant.lat,
        ant.lon,
      );
      const bearing = calculateBearingDeg(
        radarPoint.lat,
        radarPoint.lon,
        ant.lat,
        ant.lon,
      );
      row.push(
        Math.round(distKm * 1000),
        Math.round(bearing),
        bearingToCardinal(bearing),
      );
    }

    row.push(getDetalleEstacionUrl(ant));
    lines.push(row.map(escapeCsvCell).join(','));
  }

  return lines.join('\r\n');
}
