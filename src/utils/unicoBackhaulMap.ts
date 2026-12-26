import type { Feature, FeatureCollection, Point } from 'geojson';
import { formatUnicoDistance } from '../hooks/useUnico5gData';
import {
  isUnicoBackhaulMatchableOperatorKey,
  isUnicoBackhaulOperatorKey,
} from '../hooks/useUnicoBackhaulData';
import {
  UNICO_BACKHAUL_OPERATOR_META,
  type UnicoBackhaulDeclaredMatch,
  type UnicoBackhaulOperatorKey,
  type UnicoBackhaulSite,
} from '../types/unicoBackhaul';

export const UNICO_BACKHAUL_SOURCE_ID = 'unico-backhaul-source';
export const UNICO_BACKHAUL_LAYER_ID = 'unico-backhaul-points';
export const UNICO_BACKHAUL_ICON_PREFIX = 'backhaul-coord:';
export const UNICO_BACKHAUL_PENDING_ICON_PREFIX = 'backhaul-coord-pending:';
export const UNICO_BACKHAUL_SPRITE_PIXEL_RATIO = 2;
export const UNICO_BACKHAUL_ICON_ANCHOR = 'bottom' as const;
/**
 * Desplazamiento lógico (`icon-offset`) en píxeles CSS del sprite `64×76` (`pixelRatio: 2`,
 * tamaño lógico `32×38`) para apoyar exactamente la punta del pin (`y = 68` px físicos -> `34` px
 * lógicos, 4 px por encima del borde inferior de la sombra) sobre la coordenada WGS84.
 */
export const UNICO_BACKHAUL_ICON_OFFSET: readonly [number, number] = [0, 4];

export const UNICO_BACKHAUL_ICON_STOPS: readonly [number, number][] = [
  [3, 0.18],
  [5, 0.26],
  [7, 0.36],
  [9, 0.48],
  [11, 0.62],
  [14, 0.78],
  [17, 0.94],
];

export const UNICO_BACKHAUL_PENDING_ICON_SCALE_MULT = 1.18;

export const UNICO_BACKHAUL_PENDING_ICON_STOPS: readonly [number, number][] =
  UNICO_BACKHAUL_ICON_STOPS.map(([zoom, size]) => [
    zoom,
    Math.round(size * UNICO_BACKHAUL_PENDING_ICON_SCALE_MULT * 1000) / 1000,
  ]);

export interface UnicoBackhaulFeatureProperties {
  idx: number;
  id: string;
  op: UnicoBackhaulOperatorKey;
  empresa: string;
  mun: string;
  prov: string;
  ccaa: string;
  lat: number;
  lon: number;
  iconKey: string;
  pendingIconKey: string;
  isDeclared: 0 | 1;
  isMatchable: 0 | 1;
  isMissing: 0 | 1;
  matchedAntennaId: string;
  matchedDistanceKm: number;
}

export interface UnicoBackhaulPopupOptions {
  interactive?: boolean;
  hasMatchedAntenna?: boolean;
  fallbackStationLabel?: string | null;
}

const UNICO_BACKHAUL_SPRITE_CACHE = new Map<string, ImageData>();

const BACKHAUL_PIN_SPRITE_WIDTH = 64;
const BACKHAUL_PIN_SPRITE_HEIGHT = 76;
const BACKHAUL_PIN_SPRITE_CX = BACKHAUL_PIN_SPRITE_WIDTH / 2;
const BACKHAUL_PIN_SPRITE_TIP_Y = 68;
const BACKHAUL_PIN_SPRITE_SCALE = 2.4;

export function getUnicoBackhaulPinIconKey(
  op: UnicoBackhaulOperatorKey,
): string {
  return `${UNICO_BACKHAUL_ICON_PREFIX}${op}`;
}

export function getUnicoBackhaulPendingPinIconKey(
  op: UnicoBackhaulOperatorKey,
): string {
  return `${UNICO_BACKHAUL_PENDING_ICON_PREFIX}${op}`;
}

export function parseUnicoBackhaulPinIconKey(
  imageId: string,
): UnicoBackhaulOperatorKey | null {
  if (!imageId.startsWith(UNICO_BACKHAUL_ICON_PREFIX)) {
    return null;
  }
  const rawOp = imageId.slice(UNICO_BACKHAUL_ICON_PREFIX.length);
  return isUnicoBackhaulOperatorKey(rawOp) ? rawOp : null;
}

export function parseUnicoBackhaulPendingPinIconKey(
  imageId: string,
): UnicoBackhaulOperatorKey | null {
  if (!imageId.startsWith(UNICO_BACKHAUL_PENDING_ICON_PREFIX)) {
    return null;
  }
  const rawOp = imageId.slice(UNICO_BACKHAUL_PENDING_ICON_PREFIX.length);
  return isUnicoBackhaulOperatorKey(rawOp) ? rawOp : null;
}

function createEmptySpriteImageData(width: number, height: number): ImageData {
  if (typeof ImageData !== 'undefined') {
    return new ImageData(width, height);
  }
  return {
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
    colorSpace: 'srgb',
  } as ImageData;
}

function traceBackhaulPinPath(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-5.5, -6.5, -9, -11.5, -9, -15.5);
  ctx.arc(0, -15.5, 9, Math.PI, 0, false);
  ctx.bezierCurveTo(9, -11.5, 5.5, -6.5, 0, 0);
  ctx.closePath();
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Dibuja en Canvas 2D la silueta exacta del cable de fibra óptica (`FiberBackhaulIcon`,
 * espacio lógico `24×24` centrado en `(cx, cy)` con factor `scale`):
 * funda cilíndrica inferior con boca elíptica superior abierta y 5 hebras simétricas con nodos circulares.
 */
export function drawFiberBackhaulIconOnCanvas(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.translate(-12, -12);

  ctx.fillStyle = color;
  ctx.strokeStyle = color;

  // 1. Funda cilíndrica inferior con boca elíptica frontal y base redondeada
  ctx.beginPath();
  ctx.ellipse(12, 11.4, 6.4, 2.1, 0, Math.PI, 0, true);
  ctx.lineTo(18.4, 20.2);
  ctx.ellipse(12, 20.2, 6.4, 2.2, 0, 0, Math.PI, false);
  ctx.closePath();
  ctx.fill();

  // 2. Labios laterales del borde superior elíptico abierto
  ctx.lineWidth = 1.25;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.ellipse(12, 11.4, 5.82, 1.75, 0, Math.PI, Math.PI + 0.67, false);
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(12, 11.4, 5.82, 1.75, 0, 0, -0.67, true);
  ctx.stroke();

  // 3. 5 hebras de fibra óptica emergiendo simétricamente
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  // Hebra central vertical
  ctx.moveTo(12, 12.1);
  ctx.lineTo(12, 3.0);
  // Hebra interior izquierda
  ctx.moveTo(10.25, 11.95);
  ctx.lineTo(10.25, 6.8);
  ctx.lineTo(8.1, 4.65);
  // Hebra interior derecha
  ctx.moveTo(13.75, 11.95);
  ctx.lineTo(13.75, 6.8);
  ctx.lineTo(15.9, 4.65);
  // Hebra exterior izquierda
  ctx.moveTo(8.5, 11.6);
  ctx.lineTo(8.5, 8.85);
  ctx.lineTo(6.2, 6.55);
  // Hebra exterior derecha
  ctx.moveTo(15.5, 11.6);
  ctx.lineTo(15.5, 8.85);
  ctx.lineTo(17.8, 6.55);
  ctx.stroke();

  // 4. Nodos circulares sólidos en la punta de cada hebra
  const dots: ReadonlyArray<[number, number, number]> = [
    [12, 2.55, 1.25],
    [7.9, 4.45, 1.2],
    [16.1, 4.45, 1.2],
    [6.0, 6.35, 1.2],
    [18.0, 6.35, 1.2],
  ];
  for (let i = 0; i < dots.length; i++) {
    const [dx, dy, r] = dots[i];
    ctx.beginPath();
    ctx.arc(dx, dy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Genera en Canvas 2D (`64×76` px, `pixelRatio: 2`) el marcador en lágrima de UNICO 5G Backhaul
 * con idéntica geometría y sombra al pin UNICO 5G, relleno por completo con el color sólido de la
 * operadora (sin borde blanco) e icono de fibra óptica centrado en la cabeza (`#000000` o `#FFFFFF` en ADAMO).
 */
export function createUnicoBackhaulPinImageData(
  op: UnicoBackhaulOperatorKey,
): ImageData {
  const width = BACKHAUL_PIN_SPRITE_WIDTH;
  const height = BACKHAUL_PIN_SPRITE_HEIGHT;
  const cx = BACKHAUL_PIN_SPRITE_CX;
  const tipY = BACKHAUL_PIN_SPRITE_TIP_Y;
  const scale = BACKHAUL_PIN_SPRITE_SCALE;

  if (typeof document === 'undefined') {
    return createEmptySpriteImageData(width, height);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return createEmptySpriteImageData(width, height);
  }

  const meta =
    UNICO_BACKHAUL_OPERATOR_META[op] ?? UNICO_BACKHAUL_OPERATOR_META.lyntia;

  ctx.save();
  ctx.translate(cx, tipY);
  ctx.scale(scale, scale);

  // 1. Sombra elíptica suave apoyada bajo la punta exacta (0, 0)
  ctx.beginPath();
  ctx.ellipse(0, 0.5, 4.2, 1.8, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.38)';
  ctx.fill();

  // 2. Halo exterior oscuro sutil de contraste (nitidez en mapas claros, oscuros y satélite, sin borde blanco)
  traceBackhaulPinPath(ctx);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.stroke();

  // 3. Cuerpo del pin relleno por completo con el color sólido de la operadora (sin borde blanco)
  traceBackhaulPinPath(ctx);
  ctx.fillStyle = meta.pinColor;
  ctx.fill();

  // 4. Icono de fibra óptica centrado en la cabeza del pin (0, -15.6)
  drawFiberBackhaulIconOnCanvas(ctx, 0, -15.6, 0.62, meta.pinIconColor);

  ctx.restore();

  return ctx.getImageData(0, 0, width, height);
}

export function createUnicoBackhaulPendingPinImageData(
  op: UnicoBackhaulOperatorKey,
): ImageData {
  const width = BACKHAUL_PIN_SPRITE_WIDTH;
  const height = BACKHAUL_PIN_SPRITE_HEIGHT;
  const cx = BACKHAUL_PIN_SPRITE_CX;
  const tipY = BACKHAUL_PIN_SPRITE_TIP_Y;
  const scale = BACKHAUL_PIN_SPRITE_SCALE;

  if (typeof document === 'undefined') {
    return createEmptySpriteImageData(width, height);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return createEmptySpriteImageData(width, height);
  }

  const meta =
    UNICO_BACKHAUL_OPERATOR_META[op] ?? UNICO_BACKHAUL_OPERATOR_META.lyntia;

  ctx.save();
  ctx.translate(cx, tipY);
  ctx.scale(scale, scale);

  // 1. Sombra elíptica suave apoyada bajo la punta exacta (0, 0)
  ctx.beginPath();
  ctx.ellipse(0, 0.6, 4.8, 1.9, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.fill();

  // 2. Contorno exterior oscuro de alto contraste (sin recorte en 64×76)
  traceBackhaulPinPath(ctx);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 5.8;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.stroke();

  // 3. Halo exterior amarillo neón brillante (#FDE047)
  traceBackhaulPinPath(ctx);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 4.4;
  ctx.strokeStyle = '#FDE047';
  ctx.stroke();

  // 4. Anillo interior dorado vivo (#FACC15)
  traceBackhaulPinPath(ctx);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 3.0;
  ctx.strokeStyle = '#FACC15';
  ctx.stroke();

  // 5. Cuerpo del pin con el color sólido de la operadora
  traceBackhaulPinPath(ctx);
  ctx.fillStyle = meta.pinColor;
  ctx.fill();

  // 6. Icono de fibra óptica centrado en la cabeza del pin (0, -15.6)
  drawFiberBackhaulIconOnCanvas(ctx, 0, -15.6, 0.62, meta.pinIconColor);

  ctx.restore();

  return ctx.getImageData(0, 0, width, height);
}

export function getOrCreateUnicoBackhaulPinSprite(
  iconKey: string,
): ImageData | null {
  const pendingOp = parseUnicoBackhaulPendingPinIconKey(iconKey);
  const op = pendingOp ?? parseUnicoBackhaulPinIconKey(iconKey);
  if (!op) {
    return null;
  }
  const existing = UNICO_BACKHAUL_SPRITE_CACHE.get(iconKey);
  if (existing) {
    return existing;
  }
  const imageData = pendingOp
    ? createUnicoBackhaulPendingPinImageData(op)
    : createUnicoBackhaulPinImageData(op);
  UNICO_BACKHAUL_SPRITE_CACHE.set(iconKey, imageData);
  return imageData;
}

/**
 * Construye el GeoJSON puntual exacto (sin clustering ni redondeo) con todos los emplazamientos
 * asignados de UNICO 5G Backhaul enriquecidos con su estado de enlace (`movistar`/`orange` ≤ 500 m).
 */
export function buildUnicoBackhaulProjectsGeoJson(
  sites: readonly UnicoBackhaulSite[],
  declaredProjectIds?: ReadonlySet<string> | null,
  matchedAntennaIdByProjectId?: ReadonlyMap<string, string> | null,
  declaredRealAntennasById?: ReadonlyMap<
    string,
    UnicoBackhaulDeclaredMatch
  > | null,
  allowedOperators?:
    | ReadonlySet<UnicoBackhaulOperatorKey>
    | readonly UnicoBackhaulOperatorKey[]
    | null,
): FeatureCollection<Point, UnicoBackhaulFeatureProperties> {
  if (sites.length === 0) {
    return {
      type: 'FeatureCollection',
      features: [],
    };
  }

  const allowedSet: ReadonlySet<UnicoBackhaulOperatorKey> | null =
    allowedOperators == null
      ? null
      : Array.isArray(allowedOperators)
        ? new Set<UnicoBackhaulOperatorKey>(allowedOperators)
        : (allowedOperators as ReadonlySet<UnicoBackhaulOperatorKey>);
  if (allowedSet && allowedSet.size === 0) {
    return {
      type: 'FeatureCollection',
      features: [],
    };
  }

  const features: Feature<Point, UnicoBackhaulFeatureProperties>[] = [];
  for (let i = 0; i < sites.length; i++) {
    const site = sites[i];
    if (!Number.isFinite(site.lat) || !Number.isFinite(site.lon)) {
      continue;
    }
    const op: UnicoBackhaulOperatorKey = isUnicoBackhaulOperatorKey(site.op)
      ? site.op
      : 'lyntia';
    if (allowedSet && !allowedSet.has(op)) {
      continue;
    }
    const matchedAntennaId = matchedAntennaIdByProjectId?.get(site.id) ?? '';
    const isDeclared: 0 | 1 =
      declaredProjectIds?.has(site.id) || matchedAntennaId !== '' ? 1 : 0;
    const isMatchable: 0 | 1 = isUnicoBackhaulMatchableOperatorKey(op) ? 1 : 0;
    const isMissing: 0 | 1 = isMatchable === 1 && isDeclared === 0 ? 1 : 0;
    const matchInfo =
      matchedAntennaId && declaredRealAntennasById
        ? declaredRealAntennasById.get(matchedAntennaId)
        : undefined;
    const matchedDistanceKm =
      matchInfo &&
      matchInfo.projectId === site.id &&
      Number.isFinite(matchInfo.distKm)
        ? matchInfo.distKm
        : -1;

    features.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [site.lon, site.lat],
      },
      properties: {
        idx: i,
        id: site.id,
        op,
        empresa: site.empresa,
        mun: site.mun,
        prov: site.prov,
        ccaa: site.ccaa,
        lat: site.lat,
        lon: site.lon,
        iconKey: getUnicoBackhaulPinIconKey(op),
        pendingIconKey: getUnicoBackhaulPendingPinIconKey(op),
        isDeclared,
        isMatchable,
        isMissing,
        matchedAntennaId,
        matchedDistanceKm,
      },
    });
  }

  return {
    type: 'FeatureCollection',
    features,
  };
}

/** Agrupa emplazamientos Backhaul coincidentes en la misma coordenada exacta (`<= 1e-6°`). */
export function groupUnicoBackhaulSitesAtCoords(
  sites: readonly UnicoBackhaulFeatureProperties[],
  lat: number,
  lon: number,
  epsilonDeg = 1e-6,
): UnicoBackhaulFeatureProperties[] {
  const grouped: UnicoBackhaulFeatureProperties[] = [];
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    if (
      Math.abs(s.lat - lat) <= epsilonDeg &&
      Math.abs(s.lon - lon) <= epsilonDeg
    ) {
      grouped.push(s);
    }
  }
  return grouped;
}

const BACKHAUL_BADGE_FIBER_SVG =
  '<svg class="map-popup-unico-coord-pin is-backhaul" viewBox="0 0 24 24" width="12" height="12" fill="none" aria-hidden="true">' +
  '<path d="M5.6 11.4 A6.4 2.1 0 0 0 18.4 11.4 V20.2 A6.4 2.2 0 0 1 5.6 20.2 Z" fill="currentColor"/>' +
  '<path d="M6.18 11.4 A5.82 1.75 0 0 1 7.45 10.31 M17.82 11.4 A5.82 1.75 0 0 0 16.55 10.31" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>' +
  '<g stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M12 12.1 V3.0"/><path d="M10.25 11.95 V6.8 L8.1 4.65"/><path d="M13.75 11.95 V6.8 L15.9 4.65"/>' +
  '<path d="M8.5 11.6 V8.85 L6.2 6.55"/><path d="M15.5 11.6 V8.85 L17.8 6.55"/>' +
  '</g>' +
  '<g fill="currentColor"><circle cx="12" cy="2.55" r="1.25"/><circle cx="7.9" cy="4.45" r="1.15"/><circle cx="16.1" cy="4.45" r="1.15"/><circle cx="6.0" cy="6.35" r="1.15"/><circle cx="18.0" cy="6.35" r="1.15"/></g>' +
  '</svg>';

function buildBackhaulStatusHtml(site: UnicoBackhaulFeatureProperties): string {
  if (site.isDeclared === 1 || site.matchedAntennaId !== '') {
    const distPart =
      site.matchedDistanceKm >= 0
        ? ` · ${formatUnicoDistance(site.matchedDistanceKm)}`
        : '';
    return `<span class="map-popup-unico-status-pill is-declared"><span class="map-popup-unico-dot"></span><span>Antena enlazada${escapeHtml(distPart)}</span></span>`;
  }
  if (isUnicoBackhaulMatchableOperatorKey(site.op)) {
    return '<span class="map-popup-unico-status-pill is-pending">Sin antena ≤ 500 m</span>';
  }
  return '';
}

function buildOpDotStyle(op: UnicoBackhaulOperatorKey): string {
  const meta =
    UNICO_BACKHAUL_OPERATOR_META[op] ?? UNICO_BACKHAUL_OPERATOR_META.lyntia;
  return meta.needsDarkBorder
    ? `background-color:${meta.pinColor};border:1px solid rgba(255,255,255,0.72)`
    : `background-color:${meta.pinColor}`;
}

export function formatUnicoBackhaulPinPopupHtml(
  sites: readonly UnicoBackhaulFeatureProperties[],
  options: UnicoBackhaulPopupOptions = {},
): string {
  if (sites.length === 0) {
    return '';
  }

  const interactive = Boolean(options.interactive);
  const first = sites[0];
  const coordsText = `${first.lat.toFixed(6)}, ${first.lon.toFixed(6)}`;
  const safeCoords = escapeHtml(coordsText);
  const headClass = interactive
    ? 'map-popup-head map-popup-unico-coord-head'
    : 'map-popup-head';

  const hasAnyMatched =
    options.hasMatchedAntenna ??
    sites.some((s) => s.matchedAntennaId !== '' || s.isDeclared === 1);

  const footerHtml = interactive
    ? (() => {
        const secondaryBtn = hasAnyMatched
          ? '<button type="button" class="map-popup-unico-btn is-primary" data-backhaul-action="focus-matched">Ver antena enlazada</button>'
          : options.fallbackStationLabel
            ? `<button type="button" class="map-popup-unico-btn is-primary" data-backhaul-action="focus-fallback">Ver ${escapeHtml(options.fallbackStationLabel)}</button>`
            : '';
        return `<div class="map-popup-unico-actions">
          <button type="button" class="map-popup-unico-btn" data-backhaul-action="copy">Copiar coords</button>
          ${secondaryBtn}
        </div>`;
      })()
    : `<div class="map-popup-hint">${
        hasAnyMatched
          ? 'Clic para copiar coordenadas o ver antena enlazada'
          : 'Clic para fijar y copiar coordenadas oficiales'
      }</div>`;

  if (sites.length > 1) {
    const itemsHtml = sites
      .map((site) => {
        const meta =
          UNICO_BACKHAUL_OPERATOR_META[site.op] ??
          UNICO_BACKHAUL_OPERATOR_META.lyntia;
        const displayName = site.empresa || meta.label;
        const locText = [site.mun, site.prov].filter(Boolean).join(', ');
        const statusHtml = buildBackhaulStatusHtml(site);
        return `
          <div class="map-popup-unico-multi-item">
            <div class="map-popup-unico-multi-top">
              <span class="map-popup-unico-multi-op">
                <span class="map-popup-op-dot" style="${buildOpDotStyle(site.op)}"></span>
                <span>${escapeHtml(displayName)}</span>
              </span>
            </div>
            <div class="map-popup-loc">${escapeHtml(locText || 'Ubicación oficial UNICO Backhaul')}</div>
            ${statusHtml ? `<div class="map-popup-unico-meta-row" style="margin-top:4px;margin-bottom:0">${statusHtml}</div>` : ''}
          </div>
        `;
      })
      .join('');

    return `
      <div class="${headClass}">
        <span class="map-popup-unico-coord-badge is-backhaul">
          ${BACKHAUL_BADGE_FIBER_SVG}
          <span>UNICO BACKHAUL</span>
        </span>
        <span class="map-popup-gid">${sites.length} proy.</span>
      </div>
      <div class="map-popup-unico-multi-list">${itemsHtml}</div>
      <div class="map-popup-unico-coords-row">
        <span>WGS84</span>
        <code>${safeCoords}</code>
      </div>
      ${footerHtml}
    `;
  }

  const meta =
    UNICO_BACKHAUL_OPERATOR_META[first.op] ??
    UNICO_BACKHAUL_OPERATOR_META.lyntia;
  const displayName = first.empresa || meta.label;
  const locationLine = [first.mun, first.prov].filter(Boolean).join(', ');
  const includeCcaa =
    Boolean(first.ccaa) &&
    first.ccaa.toUpperCase() !== first.prov.toUpperCase();
  const locationWithCcaa = [locationLine, includeCcaa ? first.ccaa : '']
    .filter(Boolean)
    .join(' · ');
  const statusHtml = buildBackhaulStatusHtml(first);

  return `
    <div class="${headClass}">
      <span class="map-popup-unico-coord-badge is-backhaul">
        ${BACKHAUL_BADGE_FIBER_SVG}
        <span>UNICO BACKHAUL</span>
      </span>
    </div>
    <div class="map-popup-unico-meta-row">
      <span class="map-popup-op-pill">
        <span class="map-popup-op-dot" style="${buildOpDotStyle(first.op)}"></span>
        ${escapeHtml(displayName)}
      </span>
      ${statusHtml}
    </div>
    <div class="map-popup-loc">${escapeHtml(locationWithCcaa || 'Ubicación oficial UNICO Backhaul')}</div>
    <div class="map-popup-unico-coords-row">
      <span>WGS84</span>
      <code>${safeCoords}</code>
    </div>
    ${footerHtml}
  `;
}

export const buildUnicoBackhaulPopupHtml = formatUnicoBackhaulPinPopupHtml;
