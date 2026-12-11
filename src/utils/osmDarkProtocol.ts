import * as maplibregl from 'maplibre-gl';
import { OSM_DARK_PROTOCOL } from '../types/antena';

const OSM_DARK_PREFIX = `${OSM_DARK_PROTOCOL}://`;

/**
 * Filtro visual aplicado únicamente a las teselas raster de OpenStreetMap en modo oscuro,
 * manteniendo intactos los marcadores, halos y etiquetas WebGL de antenas.
 */
export const OSM_DARK_CANVAS_FILTER =
  'invert(100%) hue-rotate(180deg) brightness(95%) contrast(90%)';

let osmDarkProtocolRegistered = false;

/**
 * Traduce una URL `osm-dark://...` a su URL HTTPS real de OpenStreetMap.
 */
export function toOsmDarkUpstreamUrl(url: string): string {
  if (url.startsWith(OSM_DARK_PREFIX)) {
    return `https://${url.slice(OSM_DARK_PREFIX.length)}`;
  }
  return url;
}

function clampByte(value: number): number {
  if (value <= 0) return 0;
  if (value >= 255) return 255;
  return Math.round(value);
}

/**
 * Fallback a nivel de píxel equivalente a:
 * `invert(100%) hue-rotate(180deg) brightness(95%) contrast(90%)`
 * para contextos Canvas 2D donde `ctx.filter` no está disponible.
 */
export function applyOsmDarkPixelFilter(data: Uint8ClampedArray): void {
  for (let i = 0; i < data.length; i += 4) {
    // 1. invert(100%)
    const ir = 255 - data[i];
    const ig = 255 - data[i + 1];
    const ib = 255 - data[i + 2];

    // 2. hue-rotate(180deg) (matriz W3C Filter Effects para cos = -1, sin = 0)
    let r = -0.574 * ir + 1.43 * ig + 0.144 * ib;
    let g = 0.426 * ir + 0.43 * ig + 0.144 * ib;
    let b = 0.426 * ir + 1.43 * ig - 0.856 * ib;

    r = r < 0 ? 0 : r > 255 ? 255 : r;
    g = g < 0 ? 0 : g > 255 ? 255 : g;
    b = b < 0 ? 0 : b > 255 ? 255 : b;

    // 3. brightness(95%) y 4. contrast(90%)
    r = (r * 0.95 - 127.5) * 0.9 + 127.5;
    g = (g * 0.95 - 127.5) * 0.9 + 127.5;
    b = (b * 0.95 - 127.5) * 0.9 + 127.5;

    data[i] = clampByte(r);
    data[i + 1] = clampByte(g);
    data[i + 2] = clampByte(b);
  }
}

interface DecodedTileImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function decodeTileImage(
  buffer: ArrayBuffer,
): Promise<DecodedTileImage | null> {
  const blob = new Blob([buffer], { type: 'image/png' });

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      cleanup: () => {
        if (typeof bitmap.close === 'function') {
          bitmap.close();
        }
      },
    };
  }

  if (
    typeof Image === 'function' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.decoding = 'async';
        image.onload = () => resolve(image);
        image.onerror = () =>
          reject(new Error('Failed to decode OSM tile image'));
        image.src = objectUrl;
      });
      return {
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => {
          URL.revokeObjectURL(objectUrl);
        },
      };
    } catch (error) {
      URL.revokeObjectURL(objectUrl);
      throw error;
    }
  }

  return null;
}

type Render2DContext =
  | OffscreenCanvasRenderingContext2D
  | CanvasRenderingContext2D;

function drawWithDarkFilter(
  ctx: Render2DContext,
  source: CanvasImageSource,
  width: number,
  height: number,
): void {
  let filterApplied = false;
  if ('filter' in ctx) {
    try {
      ctx.filter = OSM_DARK_CANVAS_FILTER;
      filterApplied =
        typeof ctx.filter === 'string' &&
        ctx.filter !== 'none' &&
        ctx.filter.length > 0;
    } catch {
      filterApplied = false;
    }
  }

  ctx.drawImage(source, 0, 0, width, height);

  if (!filterApplied) {
    const imageData = ctx.getImageData(0, 0, width, height);
    applyOsmDarkPixelFilter(imageData.data);
    ctx.putImageData(imageData, 0, 0);
  }
}

async function encodeHtmlCanvasToPng(
  canvas: HTMLCanvasElement,
): Promise<ArrayBuffer | null> {
  if (typeof canvas.toBlob !== 'function') {
    return null;
  }
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((result) => resolve(result), 'image/png');
  });
  if (!blob) {
    return null;
  }
  return blob.arrayBuffer();
}

async function transformOsmTileToDarkPng(
  originalBuffer: ArrayBuffer,
): Promise<ArrayBuffer | null> {
  const decoded = await decodeTileImage(originalBuffer);
  if (!decoded) {
    return null;
  }

  try {
    const { source, width, height } = decoded;
    if (width <= 0 || height <= 0) {
      return null;
    }

    if (typeof OffscreenCanvas === 'function') {
      const offscreen = new OffscreenCanvas(width, height);
      const ctx = offscreen.getContext('2d');
      if (ctx) {
        drawWithDarkFilter(ctx, source, width, height);
        const pngBlob = await offscreen.convertToBlob({ type: 'image/png' });
        return pngBlob.arrayBuffer();
      }
    }

    if (
      typeof document !== 'undefined' &&
      typeof document.createElement === 'function'
    ) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        drawWithDarkFilter(ctx, source, width, height);
        return encodeHtmlCanvasToPng(canvas);
      }
    }

    return null;
  } finally {
    decoded.cleanup();
  }
}

async function handleOsmDarkTileRequest(
  requestParameters: maplibregl.RequestParameters,
  abortController: AbortController,
): Promise<{ data: ArrayBuffer }> {
  const upstreamUrl = toOsmDarkUpstreamUrl(requestParameters.url);
  const response = await fetch(upstreamUrl, {
    signal: abortController.signal,
    mode: 'cors',
  });

  if (!response.ok) {
    throw new Error(
      `OSM dark tile request failed (${response.status}): ${upstreamUrl}`,
    );
  }

  const originalBuffer = await response.arrayBuffer();
  if (abortController.signal.aborted) {
    return { data: originalBuffer };
  }

  try {
    const transformed = await transformOsmTileToDarkPng(originalBuffer);
    if (transformed && transformed.byteLength > 0) {
      return { data: transformed };
    }
  } catch {
    // Fallback limpio al PNG original para no interrumpir la carga de teselas.
  }

  return { data: originalBuffer };
}

/**
 * Registra de forma idempotente el protocolo personalizado `osm-dark://` en MapLibre GL
 * para oscurecer únicamente las teselas raster de OpenStreetMap sin alterar las capas WebGL.
 * Seguro en SSR/jsdom donde `maplibregl.addProtocol` o Canvas pueden no existir.
 */
export function ensureOsmDarkTileProtocol(): void {
  if (osmDarkProtocolRegistered) {
    return;
  }
  if (typeof maplibregl.addProtocol !== 'function') {
    return;
  }
  try {
    maplibregl.addProtocol(OSM_DARK_PROTOCOL, handleOsmDarkTileRequest);
    osmDarkProtocolRegistered = true;
  } catch {
    // Evita fallos en entornos de prueba o si el protocolo ya fue registrado externamente.
  }
}
