import type { Feature, FeatureCollection, Point } from 'geojson';
import {
  formatUnicoDeclaredBitsList,
  formatUnicoDistance,
  isUnicoOperatorKey,
} from '../hooks/useUnico5gData';
import { OPERATOR_META } from '../types/antena';
import {
  ALL_UNICO_FASES,
  UNICO_OPERATOR_META,
  type UnicoAntennaRecord,
  type UnicoDeclaredRealAntennaMatch,
  type UnicoFase,
  type UnicoOperatorKey,
} from '../types/unico5g';

export const UNICO_COORD_ICON_PREFIX = 'unico-coord:';
export const UNICO_COORD_PENDING_ICON_PREFIX = 'unico-coord-pending:';
export const UNICO_PROJECT_SPRITE_PIXEL_RATIO = 2;
export const UNICO_PROJECT_ICON_ANCHOR = 'bottom' as const;
/**
 * Desplazamiento lógico (`icon-offset`) en píxeles CSS del sprite `64×76` (`pixelRatio: 2`,
 * tamaño lógico `32×38`) para apoyar exactamente la punta del pin (`y = 68` px físicos -> `34` px
 * lógicos, 4 px por encima del borde inferior de la sombra) sobre la coordenada WGS84.
 */
export const UNICO_PROJECT_ICON_OFFSET: readonly [number, number] = [0, 4];

export const UNICO_PROJECT_ICON_STOPS: readonly [number, number][] = [
  [3, 0.18],
  [5, 0.26],
  [7, 0.36],
  [9, 0.48],
  [11, 0.62],
  [14, 0.78],
  [17, 0.94],
];

export const UNICO_PROJECT_PENDING_ICON_SCALE_MULT = 1.18;

export const UNICO_PROJECT_PENDING_ICON_STOPS: readonly [number, number][] =
  UNICO_PROJECT_ICON_STOPS.map(([zoom, size]) => [
    zoom,
    Math.round(size * UNICO_PROJECT_PENDING_ICON_SCALE_MULT * 1000) / 1000,
  ]);

export interface UnicoProjectFeatureProperties {
  idx: number;
  id: string;
  fase: UnicoFase;
  op: UnicoOperatorKey;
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

export interface UnicoProjectsPopupOptions {
  interactive?: boolean;
  hasMatchedAntenna?: boolean;
  fallbackStationLabel?: string | null;
}

/** Subconjunto de datos cartográficos UNICO 5G filtrado por fase. */
export interface FilteredUnicoMapData {
  projects: readonly UnicoAntennaRecord[];
  declaredMasks: Uint16Array | null;
  declaredRealAntennasById: ReadonlyMap<string, UnicoDeclaredRealAntennaMatch>;
}

/**
 * Calcula las fases UNICO 5G activas tras pulsar un botón de fase (1 o 2):
 * - Si ambas fases están activas, aísla únicamente la fase pulsada.
 * - Si solo había una fase activa (la misma o la contraria), restaura ambas (`[1, 2]`).
 */
export function computeNextActiveUnicoFases(
  prev: readonly UnicoFase[],
  fase: UnicoFase,
): UnicoFase[] {
  if (prev.includes(1) && prev.includes(2)) {
    return [fase];
  }
  if (prev.includes(fase)) {
    return [...ALL_UNICO_FASES];
  }
  return [...ALL_UNICO_FASES];
}

/**
 * Filtra los proyectos oficiales, sus máscaras `declaredMasks` y el mapa de antenas
 * reales declaradas por fase UNICO 5G sin alterar el emparejamiento global original.
 */
export function filterUnicoDataByFases(
  projects: readonly UnicoAntennaRecord[] | undefined,
  declaredMasks: Uint16Array | null | undefined,
  declaredRealAntennasById: ReadonlyMap<string, UnicoDeclaredRealAntennaMatch>,
  activeFases: readonly UnicoFase[],
): FilteredUnicoMapData {
  if (activeFases.includes(1) && activeFases.includes(2)) {
    return {
      projects: projects ?? [],
      declaredMasks: declaredMasks ?? null,
      declaredRealAntennasById,
    };
  }

  const faseSet = new Set<UnicoFase>(activeFases);
  const sourceProjects = projects ?? [];
  const hasAlignedMasks = Boolean(
    declaredMasks && declaredMasks.length === sourceProjects.length,
  );
  const filteredProjects: UnicoAntennaRecord[] = [];
  const retainedIndices: number[] | null = hasAlignedMasks ? [] : null;

  for (let i = 0; i < sourceProjects.length; i++) {
    const project = sourceProjects[i];
    if (!faseSet.has(project.fase)) {
      continue;
    }
    filteredProjects.push(project);
    if (retainedIndices !== null) {
      retainedIndices.push(i);
    }
  }

  let filteredMasks: Uint16Array | null = declaredMasks ?? null;
  if (hasAlignedMasks && declaredMasks && retainedIndices !== null) {
    filteredMasks = new Uint16Array(filteredProjects.length);
    for (let i = 0; i < retainedIndices.length; i++) {
      filteredMasks[i] = declaredMasks[retainedIndices[i]];
    }
  }

  const filteredDeclaredRealAntennasById = new Map<
    string,
    UnicoDeclaredRealAntennaMatch
  >();
  for (const [id, match] of declaredRealAntennasById) {
    const filteredEntries = match.entries.filter((entry) =>
      faseSet.has(entry.fase),
    );
    if (filteredEntries.length === 0) {
      continue;
    }
    let hasFase1 = false;
    let hasFase2 = false;
    let minDistanceKm = Number.POSITIVE_INFINITY;
    for (let i = 0; i < filteredEntries.length; i++) {
      const entry = filteredEntries[i];
      if (entry.fase === 1) {
        hasFase1 = true;
      } else if (entry.fase === 2) {
        hasFase2 = true;
      }
      if (
        Number.isFinite(entry.distanceKm) &&
        entry.distanceKm < minDistanceKm
      ) {
        minDistanceKm = entry.distanceKm;
      }
    }
    const fases: UnicoFase[] = [];
    if (hasFase1) fases.push(1);
    if (hasFase2) fases.push(2);
    filteredDeclaredRealAntennasById.set(id, {
      ...match,
      fases,
      minDistanceKm: Number.isFinite(minDistanceKm)
        ? minDistanceKm
        : match.minDistanceKm,
      entries: filteredEntries,
    });
  }

  return {
    projects: filteredProjects,
    declaredMasks: filteredMasks,
    declaredRealAntennasById: filteredDeclaredRealAntennasById,
  };
}

const UNICO_PROJECT_SPRITE_CACHE = new Map<string, ImageData>();

const UNICO_PIN_SPRITE_WIDTH = 64;
const UNICO_PIN_SPRITE_HEIGHT = 76;
const UNICO_PIN_SPRITE_CX = UNICO_PIN_SPRITE_WIDTH / 2;
const UNICO_PIN_SPRITE_TIP_Y = 68;
const UNICO_PIN_SPRITE_SCALE = 2.4;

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

function traceUnicoPinPath(ctx: CanvasRenderingContext2D): void {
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
 * oficial de la operadora, borde blanco de alto contraste, sombra suave en la punta y círculo
 * interno blanco reducido (`r = 1.6` u.), anclado exactamente en la punta sobre la coordenada WGS84.
 */
export function createUnicoProjectSprite(op: UnicoOperatorKey): ImageData {
  const width = UNICO_PIN_SPRITE_WIDTH;
  const height = UNICO_PIN_SPRITE_HEIGHT;
  const cx = UNICO_PIN_SPRITE_CX;
  const tipY = UNICO_PIN_SPRITE_TIP_Y;
  const scale = UNICO_PIN_SPRITE_SCALE;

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

  // 2. Halo exterior oscuro de contraste (nitidez en mapas claros, oscuros y satélite)
  traceUnicoPinPath(ctx);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
  ctx.stroke();

  // 3. Cuerpo del pin con el color de la operadora + borde blanco limpio
  traceUnicoPinPath(ctx);
  ctx.fillStyle = opColor;
  ctx.fill();
  ctx.lineWidth = 1.9;
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();

  // 4. Círculo interno blanco compacto (mitad de tamaño: radio 1.6 frente a 3.2)
  ctx.beginPath();
  ctx.arc(0, -15.5, 1.6, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  ctx.restore();

  return ctx.getImageData(0, 0, width, height);
}

/**
 * Genera en Canvas 2D (`64×76` px, `pixelRatio: 2`) la variante estática resaltada del pin UNICO 5G
 * para proyectos aún no declarados ("FALTAN" combinado con todas las coordenadas): conserva la
 * punta exactamente en `(32, 68)` (`scale = 2.4`), el color oficial de la operadora, el borde blanco
 * y el punto interno blanco, pero lo envuelve en un halo exterior amarillo neón/dorado con contorno
 * oscuro de alto contraste sin desbordar los márgenes del lienzo.
 */
export function createUnicoProjectPendingSprite(
  op: UnicoOperatorKey,
): ImageData {
  const width = UNICO_PIN_SPRITE_WIDTH;
  const height = UNICO_PIN_SPRITE_HEIGHT;
  const cx = UNICO_PIN_SPRITE_CX;
  const tipY = UNICO_PIN_SPRITE_TIP_Y;
  const scale = UNICO_PIN_SPRITE_SCALE;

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
  traceUnicoPinPath(ctx);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 5.8;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.stroke();

  // 3. Halo exterior amarillo neón brillante (#FDE047)
  traceUnicoPinPath(ctx);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 4.4;
  ctx.strokeStyle = '#FDE047';
  ctx.stroke();

  // 4. Anillo interior dorado vivo (#FACC15) para máxima separación frente al borde blanco
  traceUnicoPinPath(ctx);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 3.0;
  ctx.strokeStyle = '#FACC15';
  ctx.stroke();

  // 5. Cuerpo del pin con el color oficial de la operadora + borde blanco limpio
  traceUnicoPinPath(ctx);
  ctx.fillStyle = opColor;
  ctx.fill();
  ctx.lineWidth = 1.9;
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();

  // 6. Círculo interno blanco compacto (r = 1.6 u.)
  ctx.beginPath();
  ctx.arc(0, -15.5, 1.6, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  ctx.restore();

  return ctx.getImageData(0, 0, width, height);
}

export function getOrCreateUnicoProjectSprite(
  iconKey: string,
): ImageData | null {
  const isPending = iconKey.startsWith(UNICO_COORD_PENDING_ICON_PREFIX);
  const isNormal = !isPending && iconKey.startsWith(UNICO_COORD_ICON_PREFIX);
  if (!isPending && !isNormal) {
    return null;
  }
  const existing = UNICO_PROJECT_SPRITE_CACHE.get(iconKey);
  if (existing) {
    return existing;
  }
  const prefix = isPending
    ? UNICO_COORD_PENDING_ICON_PREFIX
    : UNICO_COORD_ICON_PREFIX;
  const rawOp = iconKey.slice(prefix.length);
  const op: UnicoOperatorKey = isUnicoOperatorKey(rawOp) ? rawOp : 'orange';
  const imageData = isPending
    ? createUnicoProjectPendingSprite(op)
    : createUnicoProjectSprite(op);
  UNICO_PROJECT_SPRITE_CACHE.set(iconKey, imageData);
  return imageData;
}

/**
 * Construye el GeoJSON puntual exacto (sin clustering ni redondeo) con todas las coordenadas
 * oficiales de los proyectos UNICO 5G (9.291 ubicaciones) enriquecidas con su estado de
 * declaración 5G (N78/N28+/N28) y la antena real emparejada si existe.
 */
export function buildUnicoProjectsGeoJson(
  projects: readonly UnicoAntennaRecord[],
  declaredMasks?: Uint16Array | null,
  unicoDeclaredById?: ReadonlyMap<string, UnicoDeclaredRealAntennaMatch>,
  allowedOperators?:
    | ReadonlySet<UnicoOperatorKey>
    | readonly UnicoOperatorKey[]
    | null,
): FeatureCollection<Point, UnicoProjectFeatureProperties> {
  if (projects.length === 0) {
    return {
      type: 'FeatureCollection',
      features: [],
    };
  }

  const allowedSet: ReadonlySet<UnicoOperatorKey> | null =
    allowedOperators == null
      ? null
      : Array.isArray(allowedOperators)
        ? new Set<UnicoOperatorKey>(allowedOperators)
        : (allowedOperators as ReadonlySet<UnicoOperatorKey>);
  if (allowedSet && allowedSet.size === 0) {
    return {
      type: 'FeatureCollection',
      features: [],
    };
  }

  const matchByUnicoId = new Map<
    string,
    { antennaId: string; declaredBits: number; distanceKm: number }
  >();
  if (unicoDeclaredById && unicoDeclaredById.size > 0) {
    for (const match of unicoDeclaredById.values()) {
      for (let e = 0; e < match.entries.length; e++) {
        const entry = match.entries[e];
        if (!matchByUnicoId.has(entry.unicoId)) {
          matchByUnicoId.set(entry.unicoId, {
            antennaId: match.antennaId,
            declaredBits: match.declaredBits,
            distanceKm: entry.distanceKm,
          });
        }
      }
    }
  }

  const features: Feature<Point, UnicoProjectFeatureProperties>[] = [];
  for (let i = 0; i < projects.length; i++) {
    const project = projects[i];
    if (!Number.isFinite(project.lat) || !Number.isFinite(project.lon)) {
      continue;
    }
    const op: UnicoOperatorKey = isUnicoOperatorKey(project.op)
      ? project.op
      : 'orange';
    if (allowedSet && !allowedSet.has(op)) {
      continue;
    }
    const matched = matchByUnicoId.get(project.id);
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
        fase: project.fase,
        op,
        empresa: project.empresa,
        ccaa: project.ccaa,
        prov: project.prov,
        mun: project.mun,
        lat: project.lat,
        lon: project.lon,
        iconKey: `${UNICO_COORD_ICON_PREFIX}${op}`,
        pendingIconKey: `${UNICO_COORD_PENDING_ICON_PREFIX}${op}`,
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

function buildUnicoProjectStatusHtml(
  project: UnicoProjectFeatureProperties,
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

export function buildUnicoProjectsPopupHtml(
  projects: readonly UnicoProjectFeatureProperties[],
  options: UnicoProjectsPopupOptions = {},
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
          ? `<button type="button" class="map-popup-unico-btn is-primary" data-unico-action="focus-matched">Ver antena declarada</button>`
          : options.fallbackStationLabel
            ? `<button type="button" class="map-popup-unico-btn is-primary" data-unico-action="focus-fallback">Ver ${escapeHtml(options.fallbackStationLabel)}</button>`
            : '';
        return `<div class="map-popup-unico-actions">
          <button type="button" class="map-popup-unico-btn" data-unico-action="copy">Copiar coords</button>
          ${secondaryBtn}
        </div>`;
      })()
    : `<div class="map-popup-hint">${
        options.hasMatchedAntenna
          ? 'Clic para copiar coordenadas o ver antena declarada'
          : 'Clic para fijar y copiar coordenadas oficiales'
      }</div>`;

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
        const safeFase = proj.fase === 2 ? 2 : 1;
        const locText = [proj.mun, proj.prov].filter(Boolean).join(', ');
        return `
          <div class="map-popup-unico-multi-item">
            <div class="map-popup-unico-multi-top">
              <span class="map-popup-unico-multi-op">
                <span class="map-popup-op-dot" style="background-color:${opColor}"></span>
                <span>${escapeHtml(opLabel)}</span>
              </span>
              <span class="map-popup-unico-fase-pill">Fase ${safeFase}</span>
            </div>
            <div class="map-popup-loc">${escapeHtml(locText || 'Ubicación oficial UNICO')}</div>
            ${proj.empresa ? `<div class="map-popup-unico-empresa">${escapeHtml(proj.empresa)}</div>` : ''}
            <div class="map-popup-unico-meta-row" style="margin-top:4px;margin-bottom:0">${buildUnicoProjectStatusHtml(proj)}</div>
          </div>
        `;
      })
      .join('');

    const pinBadgeSvg =
      '<svg class="map-popup-unico-coord-pin" viewBox="0 0 12 16" width="9" height="12" aria-hidden="true"><path d="M6 15.5C3.5 12.2 1 9.5 1 6a5 5 0 1 1 10 0c0 3.5-2.5 6.2-5 9.5Z" fill="currentColor"/><circle cx="6" cy="6" r="1.15" fill="#0f172a"/></svg>';

    return `
      <div class="${headClass}">
        <span class="map-popup-unico-coord-badge">
          ${pinBadgeSvg}
          <span>Coordenadas UNICO 5G</span>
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
  const safeFase = first.fase === 2 ? 2 : 1;
  const locationLine = [first.mun, first.prov].filter(Boolean).join(', ');
  const includeCcaa =
    Boolean(first.ccaa) &&
    first.ccaa.toUpperCase() !== first.prov.toUpperCase();
  const locationWithCcaa = [locationLine, includeCcaa ? first.ccaa : '']
    .filter(Boolean)
    .join(' · ');

  return `
    <div class="${headClass}">
      <span class="map-popup-unico-coord-badge">
        <svg class="map-popup-unico-coord-pin" viewBox="0 0 12 16" width="9" height="12" aria-hidden="true"><path d="M6 15.5C3.5 12.2 1 9.5 1 6a5 5 0 1 1 10 0c0 3.5-2.5 6.2-5 9.5Z" fill="currentColor"/><circle cx="6" cy="6" r="1.15" fill="#0f172a"/></svg>
        <span>Coordenada oficial UNICO 5G</span>
      </span>
      <span class="map-popup-unico-fase-pill">Fase ${safeFase}</span>
    </div>
    <div class="map-popup-unico-meta-row">
      <span class="map-popup-op-pill">
        <span class="map-popup-op-dot" style="background-color:${opColor}"></span>
        ${escapeHtml(opLabel)}
      </span>
      ${buildUnicoProjectStatusHtml(first)}
    </div>
    <div class="map-popup-loc">${escapeHtml(locationWithCcaa || 'Ubicación oficial UNICO')}</div>
    ${first.empresa ? `<div class="map-popup-unico-empresa">${escapeHtml(first.empresa)}</div>` : ''}
    <div class="map-popup-unico-coords-row">
      <span>WGS84</span>
      <code>${safeCoords}</code>
    </div>
    ${footerHtml}
  `;
}
