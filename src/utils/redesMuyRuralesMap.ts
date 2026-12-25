import type { Feature, FeatureCollection, Point } from 'geojson';
import { isRedesMuyRuralesOperatorKey } from '../hooks/useRedesMuyRurales5gData';
import {
  formatUnicoDeclaredBitsList,
  formatUnicoDistance,
} from '../hooks/useUnico5gData';
import { OPERATOR_META } from '../types/antena';
import {
  UNICO_OPERATOR_META,
  type RedesMuyRuralesAntennaRecord,
  type RedesMuyRuralesDeclaredRealAntennaMatch,
  type RedesMuyRuralesOperatorKey,
} from '../types/redesMuyRurales5g';
import type { UnicoOperatorKey } from '../types/unico5g';

export const RMR_COORD_ICON_PREFIX = 'rmr-coord:';
export const RMR_COORD_PENDING_ICON_PREFIX = 'rmr-coord-pending:';
export const RMR_PROJECT_SPRITE_PIXEL_RATIO = 2;
export const RMR_PROJECT_ICON_ANCHOR = 'bottom' as const;
/**
 * Desplazamiento lógico (`icon-offset`) en píxeles CSS del sprite `64×76` (`pixelRatio: 2`,
 * tamaño lógico `32×38`) para apoyar exactamente la punta del pin (`y = 68` px físicos -> `34` px
 * lógicos, 4 px por encima del borde inferior de la sombra) sobre la coordenada WGS84.
 */
export const RMR_PROJECT_ICON_OFFSET: readonly [number, number] = [0, 4];

export const RMR_PROJECT_ICON_STOPS: readonly [number, number][] = [
  [3, 0.18],
  [5, 0.26],
  [7, 0.36],
  [9, 0.48],
  [11, 0.62],
  [14, 0.78],
  [17, 0.94],
];

export const RMR_PROJECT_PENDING_ICON_SCALE_MULT = 1.18;

export const RMR_PROJECT_PENDING_ICON_STOPS: readonly [number, number][] =
  RMR_PROJECT_ICON_STOPS.map(([zoom, size]) => [
    zoom,
    Math.round(size * RMR_PROJECT_PENDING_ICON_SCALE_MULT * 1000) / 1000,
  ]);

export const RMR_PROJECT_BORDER_COLOR = '#6B3410';

export interface RmrProjectFeatureProperties {
  idx: number;
  id: string;
  op: RedesMuyRuralesOperatorKey;
  empresa: string;
  ccaa: string;
  prov: string;
  mun: string;
  lat: number;
  lon: number;
  iconKey: string;
  pendingIconKey: string;
  declaredBits: number;
  isDeclared: boolean;
  matchedAntennaId: string;
  matchedDistanceKm: number;
}

export interface RmrProjectsPopupOptions {
  interactive?: boolean;
  hasMatchedAntenna?: boolean;
  fallbackStationLabel?: string | null;
}

const RMR_PROJECT_SPRITE_CACHE = new Map<string, ImageData>();

const RMR_PIN_SPRITE_WIDTH = 64;
const RMR_PIN_SPRITE_HEIGHT = 76;
const RMR_PIN_SPRITE_CX = RMR_PIN_SPRITE_WIDTH / 2;
const RMR_PIN_SPRITE_TIP_Y = 68;
const RMR_PIN_SPRITE_SCALE = 2.4;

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

function traceRmrPinPath(ctx: CanvasRenderingContext2D): void {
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
 * Genera en Canvas 2D (`64×76` px, `pixelRatio: 2`) un pin GPS clásico en lágrima con el color
 * oficial de la operadora, borde marrón castaño oscuro (`#6B3410`) con halo exterior neutro
 * para alta visibilidad en mapas claros/oscuros/satélite, sombra suave en la punta y círculo
 * interno marrón reducido (`r = 1.6` u.), anclado exactamente en la punta sobre la coordenada WGS84.
 */
export function createRmrProjectSprite(op: UnicoOperatorKey): ImageData {
  const width = RMR_PIN_SPRITE_WIDTH;
  const height = RMR_PIN_SPRITE_HEIGHT;
  const cx = RMR_PIN_SPRITE_CX;
  const tipY = RMR_PIN_SPRITE_TIP_Y;
  const scale = RMR_PIN_SPRITE_SCALE;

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

  const opColor =
    OPERATOR_META[op]?.color ??
    UNICO_OPERATOR_META[op]?.color ??
    UNICO_OPERATOR_META.orange.color;

  ctx.save();
  ctx.translate(cx, tipY);
  ctx.scale(scale, scale);

  // 1. Sombra elíptica suave apoyada bajo la punta exacta (0, 0)
  ctx.beginPath();
  ctx.ellipse(0, 0.5, 4.2, 1.8, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.38)';
  ctx.fill();

  // 2. Halo exterior claro semitransparente para contrastar el borde marrón en mapas oscuros/satélite y claros
  traceRmrPinPath(ctx);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3.3;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
  ctx.stroke();

  // 3. Cuerpo del pin con el color de la operadora + borde marrón castaño oscuro (#6B3410)
  traceRmrPinPath(ctx);
  ctx.fillStyle = opColor;
  ctx.fill();
  ctx.lineWidth = 2.0;
  ctx.strokeStyle = RMR_PROJECT_BORDER_COLOR;
  ctx.stroke();

  // 4. Círculo interno marrón compacto (r = 1.6 u.)
  ctx.beginPath();
  ctx.arc(0, -15.5, 1.6, 0, Math.PI * 2);
  ctx.fillStyle = RMR_PROJECT_BORDER_COLOR;
  ctx.fill();

  ctx.restore();

  return ctx.getImageData(0, 0, width, height);
}

/**
 * Genera en Canvas 2D (`64×76` px, `pixelRatio: 2`) la variante estática resaltada del pin
 * 5G Redes Muy Rurales para proyectos aún no declarados ("FALTAN" combinado con todas las
 * coordenadas): conserva la punta exacta en `(32, 68)` (`scale = 2.4`), el color oficial de la
 * operadora, el borde marrón (`#6B3410`) y el punto interno marrón, pero lo envuelve en un halo
 * exterior amarillo neón/dorado con contorno oscuro de alto contraste sin recortarse en los bordes.
 */
export function createRmrProjectPendingSprite(op: UnicoOperatorKey): ImageData {
  const width = RMR_PIN_SPRITE_WIDTH;
  const height = RMR_PIN_SPRITE_HEIGHT;
  const cx = RMR_PIN_SPRITE_CX;
  const tipY = RMR_PIN_SPRITE_TIP_Y;
  const scale = RMR_PIN_SPRITE_SCALE;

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

  const opColor =
    OPERATOR_META[op]?.color ??
    UNICO_OPERATOR_META[op]?.color ??
    UNICO_OPERATOR_META.orange.color;

  ctx.save();
  ctx.translate(cx, tipY);
  ctx.scale(scale, scale);

  // 1. Sombra elíptica suave apoyada bajo la punta exacta (0, 0)
  ctx.beginPath();
  ctx.ellipse(0, 0.6, 4.8, 1.9, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.fill();

  // 2. Contorno exterior oscuro de alto contraste (extiende 2.9 u. = 6.96 px; sin recorte en 64×76)
  traceRmrPinPath(ctx);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 5.8;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.stroke();

  // 3. Halo exterior amarillo neón brillante (#FDE047)
  traceRmrPinPath(ctx);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 4.4;
  ctx.strokeStyle = '#FDE047';
  ctx.stroke();

  // 4. Anillo interior dorado vivo (#FACC15) rodeando el borde marrón RMR
  traceRmrPinPath(ctx);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 3.0;
  ctx.strokeStyle = '#FACC15';
  ctx.stroke();

  // 5. Cuerpo del pin con el color de la operadora + borde marrón castaño oscuro (#6B3410)
  traceRmrPinPath(ctx);
  ctx.fillStyle = opColor;
  ctx.fill();
  ctx.lineWidth = 2.0;
  ctx.strokeStyle = RMR_PROJECT_BORDER_COLOR;
  ctx.stroke();

  // 6. Círculo interno marrón compacto (r = 1.6 u.)
  ctx.beginPath();
  ctx.arc(0, -15.5, 1.6, 0, Math.PI * 2);
  ctx.fillStyle = RMR_PROJECT_BORDER_COLOR;
  ctx.fill();

  ctx.restore();

  return ctx.getImageData(0, 0, width, height);
}

export function getOrCreateRmrProjectSprite(
  iconKey: string,
): ImageData | null {
  const isPending = iconKey.startsWith(RMR_COORD_PENDING_ICON_PREFIX);
  const isNormal = !isPending && iconKey.startsWith(RMR_COORD_ICON_PREFIX);
  if (!isPending && !isNormal) {
    return null;
  }
  const existing = RMR_PROJECT_SPRITE_CACHE.get(iconKey);
  if (existing) {
    return existing;
  }
  const prefix = isPending
    ? RMR_COORD_PENDING_ICON_PREFIX
    : RMR_COORD_ICON_PREFIX;
  const rawOp = iconKey.slice(prefix.length);
  const op: RedesMuyRuralesOperatorKey = isRedesMuyRuralesOperatorKey(rawOp)
    ? rawOp
    : 'orange';
  const imageData = isPending
    ? createRmrProjectPendingSprite(op)
    : createRmrProjectSprite(op);
  RMR_PROJECT_SPRITE_CACHE.set(iconKey, imageData);
  return imageData;
}

/**
 * Construye el GeoJSON puntual exacto (sin clustering ni redondeo) con todas las coordenadas
 * oficiales de los proyectos 5G Redes Muy Rurales enriquecidas con su estado de declaración
 * 5G (N78/N28+/N28) y la antena real emparejada si existe.
 */
export function buildRmrProjectsGeoJson(
  projects: readonly RedesMuyRuralesAntennaRecord[],
  declaredMasks?: Uint16Array | null,
  rmrDeclaredById?: ReadonlyMap<string, RedesMuyRuralesDeclaredRealAntennaMatch>,
  allowedOperators?:
    | ReadonlySet<RedesMuyRuralesOperatorKey>
    | readonly RedesMuyRuralesOperatorKey[]
    | null,
): FeatureCollection<Point, RmrProjectFeatureProperties> {
  if (projects.length === 0) {
    return {
      type: 'FeatureCollection',
      features: [],
    };
  }

  const allowedSet: ReadonlySet<RedesMuyRuralesOperatorKey> | null =
    allowedOperators == null
      ? null
      : Array.isArray(allowedOperators)
        ? new Set<RedesMuyRuralesOperatorKey>(allowedOperators)
        : (allowedOperators as ReadonlySet<RedesMuyRuralesOperatorKey>);
  if (allowedSet && allowedSet.size === 0) {
    return {
      type: 'FeatureCollection',
      features: [],
    };
  }

  const matchByRmrId = new Map<
    string,
    { antennaId: string; declaredBits: number; distanceKm: number }
  >();
  if (rmrDeclaredById && rmrDeclaredById.size > 0) {
    for (const match of rmrDeclaredById.values()) {
      for (let e = 0; e < match.entries.length; e++) {
        const entry = match.entries[e];
        if (!matchByRmrId.has(entry.rmrId)) {
          matchByRmrId.set(entry.rmrId, {
            antennaId: match.antennaId,
            declaredBits: match.declaredBits,
            distanceKm: entry.distanceKm,
          });
        }
      }
    }
  }

  const features: Feature<Point, RmrProjectFeatureProperties>[] = [];
  for (let i = 0; i < projects.length; i++) {
    const project = projects[i];
    if (!Number.isFinite(project.lat) || !Number.isFinite(project.lon)) {
      continue;
    }
    const op: RedesMuyRuralesOperatorKey = isRedesMuyRuralesOperatorKey(
      project.op,
    )
      ? project.op
      : 'orange';
    if (allowedSet && !allowedSet.has(op)) {
      continue;
    }
    const matched = matchByRmrId.get(project.id);
    const maskBits =
      declaredMasks && i < declaredMasks.length ? declaredMasks[i] : 0;
    const declaredBits =
      maskBits !== 0 ? maskBits : (matched?.declaredBits ?? 0);

    features.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [project.lon, project.lat],
      },
      properties: {
        idx: i,
        id: project.id,
        op,
        empresa: project.empresa,
        ccaa: project.ccaa,
        prov: project.prov,
        mun: project.mun,
        lat: project.lat,
        lon: project.lon,
        iconKey: `${RMR_COORD_ICON_PREFIX}${op}`,
        pendingIconKey: `${RMR_COORD_PENDING_ICON_PREFIX}${op}`,
        declaredBits,
        isDeclared: declaredBits !== 0,
        matchedAntennaId: matched?.antennaId ?? '',
        matchedDistanceKm:
          matched && Number.isFinite(matched.distanceKm)
            ? matched.distanceKm
            : -1,
      },
    });
  }

  return {
    type: 'FeatureCollection',
    features,
  };
}

function buildRmrProjectStatusHtml(
  project: RmrProjectFeatureProperties,
): string {
  if (project.isDeclared) {
    const bands = formatUnicoDeclaredBitsList(project.declaredBits);
    const bandsPart = bands.length > 0 ? ` · ${bands.join('/')}` : '';
    const distPart =
      project.matchedDistanceKm >= 0
        ? ` · ${formatUnicoDistance(project.matchedDistanceKm)}`
        : '';
    return `<span class="map-popup-unico-status-pill is-declared"><span class="map-popup-unico-dot"></span><span>Declarada${escapeHtml(bandsPart)}${escapeHtml(distPart)}</span></span>`;
  }
  return `<span class="map-popup-unico-status-pill is-pending">Sin declarar</span>`;
}

export function buildRmrProjectsPopupHtml(
  projects: readonly RmrProjectFeatureProperties[],
  options: RmrProjectsPopupOptions = {},
): string {
  if (projects.length === 0) {
    return '';
  }

  const interactive = Boolean(options.interactive);
  const first = projects[0];
  const coordsText = `${first.lat.toFixed(6)}, ${first.lon.toFixed(6)}`;
  const safeCoords = escapeHtml(coordsText);
  const headClass = interactive
    ? 'map-popup-head map-popup-unico-coord-head'
    : 'map-popup-head';

  const footerHtml = interactive
    ? (() => {
        const secondaryBtn = options.hasMatchedAntenna
          ? `<button type="button" class="map-popup-unico-btn is-primary" data-rmr-action="focus-matched">Ver antena declarada</button>`
          : options.fallbackStationLabel
            ? `<button type="button" class="map-popup-unico-btn is-primary" data-rmr-action="focus-fallback">Ver ${escapeHtml(options.fallbackStationLabel)}</button>`
            : '';
        return `<div class="map-popup-unico-actions">
          <button type="button" class="map-popup-unico-btn" data-rmr-action="copy">Copiar coords</button>
          ${secondaryBtn}
        </div>`;
      })()
    : `<div class="map-popup-hint">${
        options.hasMatchedAntenna
          ? 'Clic para copiar coordenadas o ver antena declarada'
          : 'Clic para fijar y copiar coordenadas oficiales'
      }</div>`;

  const pinBadgeSvg =
    '<svg class="map-popup-unico-coord-pin is-rmr" viewBox="0 0 12 16" width="9" height="12" aria-hidden="true"><path d="M6 15.5C3.5 12.2 1 9.5 1 6a5 5 0 1 1 10 0c0 3.5-2.5 6.2-5 9.5Z" fill="currentColor" stroke="#6B3410" stroke-width="1"/><circle cx="6" cy="6" r="1.15" fill="#6B3410"/></svg>';

  if (projects.length > 1) {
    const itemsHtml = projects
      .map((proj) => {
        const opColor =
          OPERATOR_META[proj.op]?.color ??
          UNICO_OPERATOR_META[proj.op]?.color ??
          UNICO_OPERATOR_META.orange.color;
        const opLabel =
          OPERATOR_META[proj.op]?.shortName ??
          UNICO_OPERATOR_META[proj.op]?.name ??
          'Orange';
        const locText = [proj.mun, proj.prov].filter(Boolean).join(', ');
        return `
          <div class="map-popup-unico-multi-item">
            <div class="map-popup-unico-multi-top">
              <span class="map-popup-unico-multi-op">
                <span class="map-popup-op-dot" style="background-color:${opColor}"></span>
                <span>${escapeHtml(opLabel)}</span>
              </span>
            </div>
            <div class="map-popup-loc">${escapeHtml(locText || 'Ubicación oficial 5G Redes Muy Rurales')}</div>
            ${proj.empresa ? `<div class="map-popup-unico-empresa">${escapeHtml(proj.empresa)}</div>` : ''}
            <div class="map-popup-unico-meta-row" style="margin-top:4px;margin-bottom:0">${buildRmrProjectStatusHtml(proj)}</div>
          </div>
        `;
      })
      .join('');

    return `
      <div class="${headClass}">
        <span class="map-popup-unico-coord-badge is-rmr">
          ${pinBadgeSvg}
          <span>Coordenadas 5G Redes Muy Rurales</span>
        </span>
        <span class="map-popup-gid">${projects.length} proy.</span>
      </div>
      <div class="map-popup-unico-multi-list">${itemsHtml}</div>
      <div class="map-popup-unico-coords-row">
        <span>WGS84</span>
        <code>${safeCoords}</code>
      </div>
      ${footerHtml}
    `;
  }

  const opColor =
    OPERATOR_META[first.op]?.color ??
    UNICO_OPERATOR_META[first.op]?.color ??
    UNICO_OPERATOR_META.orange.color;
  const opLabel =
    OPERATOR_META[first.op]?.shortName ??
    UNICO_OPERATOR_META[first.op]?.name ??
    'Orange';
  const locationLine = [first.mun, first.prov].filter(Boolean).join(', ');
  const includeCcaa =
    Boolean(first.ccaa) &&
    first.ccaa.toUpperCase() !== first.prov.toUpperCase();
  const locationWithCcaa = [locationLine, includeCcaa ? first.ccaa : '']
    .filter(Boolean)
    .join(' · ');

  return `
    <div class="${headClass}">
      <span class="map-popup-unico-coord-badge is-rmr">
        ${pinBadgeSvg}
        <span>Coordenada oficial 5G Redes Muy Rurales</span>
      </span>
    </div>
    <div class="map-popup-unico-meta-row">
      <span class="map-popup-op-pill">
        <span class="map-popup-op-dot" style="background-color:${opColor}"></span>
        ${escapeHtml(opLabel)}
      </span>
      ${buildRmrProjectStatusHtml(first)}
    </div>
    <div class="map-popup-loc">${escapeHtml(locationWithCcaa || 'Ubicación oficial 5G Redes Muy Rurales')}</div>
    ${first.empresa ? `<div class="map-popup-unico-empresa">${escapeHtml(first.empresa)}</div>` : ''}
    <div class="map-popup-unico-coords-row">
      <span>WGS84</span>
      <code>${safeCoords}</code>
    </div>
    ${footerHtml}
  `;
}
