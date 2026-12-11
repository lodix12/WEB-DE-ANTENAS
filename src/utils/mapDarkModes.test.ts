import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MapOverlays } from '../components/map/MapOverlays';
import {
  GOOGLE_DARK_STORAGE_KEY,
  OSM_DARK_STORAGE_KEY,
  resolveInitialGoogleDark,
  resolveInitialOsmDark,
  useWorkspace,
} from '../hooks/useWorkspace';
import { WorkspaceProvider } from '../hooks/WorkspaceProvider';
import {
  DEFAULT_GOOGLE_DARK_ENABLED,
  DEFAULT_OSM_DARK_ENABLED,
  GOOGLE_MAPS_DARK_APISTYLE,
  GOOGLE_MAPS_HYBRID_TILE_URLS,
  GOOGLE_MAPS_HYBRID_TRANSIT_TILE_URLS,
  GOOGLE_MAPS_STANDARD_DARK_TILE_URL,
  GOOGLE_MAPS_STANDARD_DARK_TILE_URLS,
  GOOGLE_MAPS_STANDARD_DARK_TRANSIT_TILE_URL,
  GOOGLE_MAPS_STANDARD_DARK_TRANSIT_TILE_URLS,
  GOOGLE_MAPS_STANDARD_TILE_URLS,
  GOOGLE_MAPS_STANDARD_TRANSIT_TILE_URLS,
  OPENFREEMAP_STYLES,
  OSM_DARK_PROTOCOL,
  OSM_RETINA_DARK_TILE_URL,
  OSM_RETINA_TILE_URL,
  buildGoogleStandardStyleSpec,
  buildOsmRetinaStyleSpec,
  getGoogleMapsTileUrls,
  getMapStyleOption,
  getOsmRetinaTileUrls,
  isEffectiveDarkMapStyle,
  resolveMapStyleInput,
} from '../types/antena';
import {
  OSM_DARK_CANVAS_FILTER,
  applyOsmDarkPixelFilter,
  toOsmDarkUpstreamUrl,
} from './osmDarkProtocol';

describe('Mapa — Etiqueta abreviada "Google" y modos oscuros independientes (Google y OSM Retina)', () => {
  it('expone la etiqueta "Google" (y no "Google Estándar") para la capa google-standard', () => {
    const standard = OPENFREEMAP_STYLES.find(
      (style) => style.id === 'google-standard',
    );
    expect(standard).toBeDefined();
    expect(standard?.label).toBe('Google');
    expect(standard?.label).not.toBe('Google Estándar');
    expect(getMapStyleOption('google-standard').label).toBe('Google');

    const html = renderToStaticMarkup(
      createElement(MapOverlays, {
        styleId: 'google-standard',
        onStyleChange: () => {},
        onFlyToRegion: () => {},
      }),
    );
    expect(html).toContain('>Google<');
    expect(html).not.toContain('>Google Estándar<');
  });

  it('selecciona las URLs de teselas correctas en getGoogleMapsTileUrls según darkMode y showTransit sin afectar a google-hybrid', () => {
    expect(GOOGLE_MAPS_DARK_APISTYLE.length).toBeGreaterThan(0);
    expect(GOOGLE_MAPS_STANDARD_DARK_TILE_URLS).toHaveLength(4);
    expect(GOOGLE_MAPS_STANDARD_DARK_TRANSIT_TILE_URLS).toHaveLength(4);
    expect(GOOGLE_MAPS_STANDARD_DARK_TILE_URLS[0]).toBe(
      GOOGLE_MAPS_STANDARD_DARK_TILE_URL,
    );
    expect(GOOGLE_MAPS_STANDARD_DARK_TRANSIT_TILE_URLS[0]).toBe(
      GOOGLE_MAPS_STANDARD_DARK_TRANSIT_TILE_URL,
    );

    // Google estándar: combinaciones de darkMode (false/true) y showTransit (false/true)
    expect(getGoogleMapsTileUrls('google-standard', false, false)).toEqual(
      GOOGLE_MAPS_STANDARD_TILE_URLS,
    );
    expect(getGoogleMapsTileUrls('google-standard', true, false)).toEqual(
      GOOGLE_MAPS_STANDARD_TRANSIT_TILE_URLS,
    );
    expect(getGoogleMapsTileUrls('google-standard', false, true)).toEqual(
      GOOGLE_MAPS_STANDARD_DARK_TILE_URLS,
    );
    expect(getGoogleMapsTileUrls('google-standard', true, true)).toEqual(
      GOOGLE_MAPS_STANDARD_DARK_TRANSIT_TILE_URLS,
    );

    for (const url of GOOGLE_MAPS_STANDARD_DARK_TILE_URLS) {
      expect(url).toContain('lyrs=m&');
      expect(url).toContain(`&apistyle=${GOOGLE_MAPS_DARK_APISTYLE}`);
    }
    for (const url of GOOGLE_MAPS_STANDARD_DARK_TRANSIT_TILE_URLS) {
      expect(url).toContain('lyrs=m,transit&');
      expect(url).toContain(`&apistyle=${GOOGLE_MAPS_DARK_APISTYLE}`);
    }

    // Google Satélite (google-hybrid) nunca se ve afectado por darkMode
    expect(getGoogleMapsTileUrls('google-hybrid', false, false)).toEqual(
      GOOGLE_MAPS_HYBRID_TILE_URLS,
    );
    expect(getGoogleMapsTileUrls('google-hybrid', false, true)).toEqual(
      GOOGLE_MAPS_HYBRID_TILE_URLS,
    );
    expect(getGoogleMapsTileUrls('google-hybrid', true, false)).toEqual(
      GOOGLE_MAPS_HYBRID_TRANSIT_TILE_URLS,
    );
    expect(getGoogleMapsTileUrls('google-hybrid', true, true)).toEqual(
      GOOGLE_MAPS_HYBRID_TRANSIT_TILE_URLS,
    );
    for (const url of getGoogleMapsTileUrls('google-hybrid', true, true)) {
      expect(url).not.toContain('apistyle=');
    }
  });

  it('mantiene visibles las líneas de Metro / Cercanías en el modo oscuro de Google (lyrs=m,transit sin repintar su geometría)', () => {
    const darkTransitUrls = getGoogleMapsTileUrls('google-standard', true, true);
    expect(darkTransitUrls).toHaveLength(4);
    for (const url of darkTransitUrls) {
      expect(url).toMatch(/\/vt\/lyrs=m,transit&/);
      expect(url).toContain('&apistyle=');
    }

    const rules = decodeURIComponent(GOOGLE_MAPS_DARK_APISTYLE).split(',');
    const parsed = rules.map((rule) => {
      const parts = Object.fromEntries(
        rule.split('|').map((part) => {
          const idx = part.indexOf(':');
          return [part.slice(0, idx), part.slice(idx + 1)];
        }),
      ) as Record<string, string>;
      return {
        feature: parts['s.t'],
        element: parts['s.e'] ?? 'all',
        color: parts['p.c'],
      };
    });

    // Elementos que repintan el relleno de la geometría (g = geometría completa, g.f = relleno)
    const paintsGeometryFill = (element: string) =>
      element === 'all' || element === 'g' || element === 'g.f';

    // Ni "todas las entidades" (0), ni "transit" completo (4), ni "transit.line" (65)
    // pueden repintar el relleno de la geometría: ocultarían los colores oficiales de las líneas.
    for (const { feature, element } of parsed) {
      if (['0', '4', '65'].includes(feature)) {
        expect(paintsGeometryFill(element)).toBe(false);
      }
    }

    // El resto de la paleta Night se conserva: suelo base, edificios (man_made), POI, agua y carreteras
    expect(rules).toContain('s.t:5|s.e:g|p.c:#ff202b3a');
    expect(rules).toContain('s.t:81|s.e:g.f|p.c:#ff2c3a4c');
    expect(rules).toContain('s.t:81|s.e:g.s|p.c:#ff465a74');
    expect(rules).toContain('s.t:2|s.e:g.f|p.c:#ff283444');
    expect(rules).toContain('s.t:2|s.e:g.s|p.c:#ff39495f');
    expect(rules).toContain('s.t:6|s.e:g|p.c:#ff17263c');
    expect(rules).toContain('s.t:3|s.e:g|p.c:#ff38414e');
    // Jerarquía viaria arterial (50) vs local (51)
    expect(rules).toContain('s.t:50|s.e:g.f|p.c:#ff465365');
    expect(rules).toContain('s.t:50|s.e:g.s|p.c:#ff1d2530');
    expect(rules).toContain('s.t:51|s.e:g.f|p.c:#ff36404e');
    expect(rules).toContain('s.t:51|s.e:g.s|p.c:#ff232c39');
    // Las estaciones (66) y el contorno de líneas (65 g.s) sí se oscurecen, sin afectar al relleno de líneas
    expect(rules).toContain('s.t:66|s.e:g|p.c:#ff2f3948');
    expect(rules).toContain('s.t:65|s.e:g.s|p.c:#ff242f3e');
    expect(rules).toContain('s.t:66|s.e:l.t.f|p.c:#ffd59563');

    // Contraste estructural a alto zoom: s.t:81 (edificios) distinto del suelo base s.t:5,
    // POI con relleno/borde distintos, y arterias distintas de calles locales
    const findColor = (feature: string, element: string) =>
      parsed.find((r) => r.feature === feature && r.element === element)?.color;

    const landBaseColor = findColor('5', 'g');
    const buildingFillColor = findColor('81', 'g.f');
    const buildingStrokeColor = findColor('81', 'g.s');
    expect(buildingFillColor).toBeDefined();
    expect(buildingStrokeColor).toBeDefined();
    expect(buildingFillColor).not.toBe(landBaseColor);
    expect(buildingStrokeColor).not.toBe(landBaseColor);
    expect(buildingStrokeColor).not.toBe(buildingFillColor);

    const poiFillColor = findColor('2', 'g.f');
    const poiStrokeColor = findColor('2', 'g.s');
    expect(poiFillColor).toBeDefined();
    expect(poiStrokeColor).toBeDefined();
    expect(poiFillColor).not.toBe(poiStrokeColor);
    expect(poiFillColor).not.toBe(landBaseColor);

    const arterialFillColor = findColor('50', 'g.f');
    const localFillColor = findColor('51', 'g.f');
    expect(arterialFillColor).toBeDefined();
    expect(localFillColor).toBeDefined();
    expect(arterialFillColor).not.toBe(localFillColor);
  });

  it('construye especificaciones MapLibre válidas (claras y oscuras) en buildGoogleStandardStyleSpec, buildOsmRetinaStyleSpec y resolveMapStyleInput', async () => {
    // Google estándar claro vs oscuro
    const googleLight = buildGoogleStandardStyleSpec({
      googleTransit: false,
      googleDark: false,
    });
    const googleDark = buildGoogleStandardStyleSpec({
      googleTransit: false,
      googleDark: true,
    });
    const googleDarkTransit = buildGoogleStandardStyleSpec({
      googleTransit: true,
      googleDark: true,
    });

    expect(googleLight.sources['google-standard-raster']).toMatchObject({
      type: 'raster',
      tiles: [...GOOGLE_MAPS_STANDARD_TILE_URLS],
    });
    expect(googleLight.layers[0]).toMatchObject({
      id: 'google-standard-background',
      paint: { 'background-color': '#e5e3df' },
    });

    expect(googleDark.sources['google-standard-raster']).toMatchObject({
      type: 'raster',
      tiles: [...GOOGLE_MAPS_STANDARD_DARK_TILE_URLS],
    });
    expect(googleDark.layers[0]).toMatchObject({
      id: 'google-standard-background',
      paint: { 'background-color': '#0b1120' },
    });

    expect(googleDarkTransit.sources['google-standard-raster']).toMatchObject({
      type: 'raster',
      tiles: [...GOOGLE_MAPS_STANDARD_DARK_TRANSIT_TILE_URLS],
    });
    expect(googleDarkTransit.layers[0]).toMatchObject({
      id: 'google-standard-background',
      paint: { 'background-color': '#0b1120' },
    });

    // OSM Retina claro vs oscuro
    expect(getOsmRetinaTileUrls(false)).toEqual([OSM_RETINA_TILE_URL]);
    expect(getOsmRetinaTileUrls(true)).toEqual([OSM_RETINA_DARK_TILE_URL]);
    expect(OSM_RETINA_DARK_TILE_URL).toBe(
      `${OSM_DARK_PROTOCOL}://tile.openstreetmap.org/{z}/{x}/{y}.png`,
    );

    const osmLight = buildOsmRetinaStyleSpec({ osmDark: false });
    const osmDark = buildOsmRetinaStyleSpec({ osmDark: true });

    expect(osmLight.sources['osm-retina-raster']).toMatchObject({
      type: 'raster',
      tiles: [OSM_RETINA_TILE_URL],
    });
    expect(osmLight.layers[0]).toMatchObject({
      id: 'osm-retina-background',
      paint: { 'background-color': '#f2efe9' },
    });

    expect(osmDark.sources['osm-retina-raster']).toMatchObject({
      type: 'raster',
      tiles: [OSM_RETINA_DARK_TILE_URL],
    });
    expect(osmDark.layers[0]).toMatchObject({
      id: 'osm-retina-background',
      paint: { 'background-color': '#0b1120' },
    });

    // resolveMapStyleInput propaga { googleTransit, googleDark, osmDark }
    const googleOpt = getMapStyleOption('google-standard');
    const osmOpt = getMapStyleOption('osm');
    const hybridOpt = getMapStyleOption('google-hybrid');
    const libertyOpt = getMapStyleOption('liberty');

    const opts = { googleTransit: true, googleDark: true, osmDark: true };
    expect(resolveMapStyleInput(googleOpt, opts)).toEqual(googleDarkTransit);
    expect(resolveMapStyleInput(osmOpt, opts)).toEqual(osmDark);
    expect(resolveMapStyleInput(hybridOpt, opts)).toMatchObject({
      sources: {
        'google-hybrid-raster': {
          tiles: [...GOOGLE_MAPS_HYBRID_TRANSIT_TILE_URLS],
        },
      },
    });
    expect(resolveMapStyleInput(libertyOpt, opts)).toBe(libertyOpt.url);

    // Validación estricta con @maplibre/maplibre-gl-style-spec
    const styleSpecModuleId = '@maplibre/maplibre-gl-style-spec';
    const { validateStyleMin } = (await import(
      /* @vite-ignore */ styleSpecModuleId
    )) as {
      validateStyleMin: (style: unknown) => Array<{ message: string }>;
    };
    expect(validateStyleMin(googleDark)).toEqual([]);
    expect(validateStyleMin(googleDarkTransit)).toEqual([]);
    expect(validateStyleMin(osmDark)).toEqual([]);
  });

  it('determina correctamente isEffectiveDarkMapStyle para google-standard, osm, google-hybrid y estilos OpenFreeMap', () => {
    const googleStd = getMapStyleOption('google-standard');
    const osm = getMapStyleOption('osm');
    const googleHyb = getMapStyleOption('google-hybrid');
    const liberty = getMapStyleOption('liberty');
    const positron = getMapStyleOption('positron');
    const bright = getMapStyleOption('bright');
    const dark = getMapStyleOption('dark');
    const fiord = getMapStyleOption('fiord');

    // google-standard depende únicamente de googleDark
    expect(isEffectiveDarkMapStyle(googleStd)).toBe(false);
    expect(
      isEffectiveDarkMapStyle(googleStd, { googleDark: false, osmDark: true }),
    ).toBe(false);
    expect(
      isEffectiveDarkMapStyle(googleStd, { googleDark: true, osmDark: false }),
    ).toBe(true);

    // osm depende únicamente de osmDark
    expect(isEffectiveDarkMapStyle(osm)).toBe(false);
    expect(
      isEffectiveDarkMapStyle(osm, { googleDark: true, osmDark: false }),
    ).toBe(false);
    expect(
      isEffectiveDarkMapStyle(osm, { googleDark: false, osmDark: true }),
    ).toBe(true);

    // google-hybrid siempre es oscuro
    expect(isEffectiveDarkMapStyle(googleHyb)).toBe(true);
    expect(
      isEffectiveDarkMapStyle(googleHyb, { googleDark: false, osmDark: false }),
    ).toBe(true);

    // Estilos vectoriales OpenFreeMap conservan su isDark estático
    expect(
      isEffectiveDarkMapStyle(liberty, { googleDark: true, osmDark: true }),
    ).toBe(false);
    expect(
      isEffectiveDarkMapStyle(positron, { googleDark: true, osmDark: true }),
    ).toBe(false);
    expect(
      isEffectiveDarkMapStyle(bright, { googleDark: true, osmDark: true }),
    ).toBe(false);
    expect(
      isEffectiveDarkMapStyle(dark, { googleDark: false, osmDark: false }),
    ).toBe(true);
    expect(
      isEffectiveDarkMapStyle(fiord, { googleDark: false, osmDark: false }),
    ).toBe(true);
  });

  it('valida src/utils/osmDarkProtocol.ts: toOsmDarkUpstreamUrl, applyOsmDarkPixelFilter y ensureOsmDarkTileProtocol idempotente', async () => {
    // 1. toOsmDarkUpstreamUrl
    expect(
      toOsmDarkUpstreamUrl('osm-dark://tile.openstreetmap.org/12/2005/1540.png'),
    ).toBe('https://tile.openstreetmap.org/12/2005/1540.png');
    expect(
      toOsmDarkUpstreamUrl('https://tile.openstreetmap.org/12/2005/1540.png'),
    ).toBe('https://tile.openstreetmap.org/12/2005/1540.png');
    expect(OSM_DARK_CANVAS_FILTER).toContain('invert(100%)');
    expect(OSM_DARK_CANVAS_FILTER).toContain('hue-rotate(180deg)');

    // 2. applyOsmDarkPixelFilter: oscurece blanco preservando canal alfa y aclara negro con contraste 90%
    const pixels = new Uint8ClampedArray([
      255, 255, 255, 255, // blanco -> oscuro
      0, 0, 0, 128,       // negro -> claro con alfa 128 preservado
      170, 211, 223, 255, // azul agua OSM -> tono oscuro azulado
    ]);
    applyOsmDarkPixelFilter(pixels);

    // Blanco (255,255,255) -> invertido a (0,0,0) -> (0*0.95 - 127.5)*0.9 + 127.5 = 12.75 -> 13
    expect(pixels[0]).toBe(13);
    expect(pixels[1]).toBe(13);
    expect(pixels[2]).toBe(13);
    expect(pixels[3]).toBe(255);

    // Negro (0,0,0) -> invertido a (255,255,255) -> (255*0.95 - 127.5)*0.9 + 127.5 = 230.775 -> 231
    expect(pixels[4]).toBe(231);
    expect(pixels[5]).toBe(231);
    expect(pixels[6]).toBe(231);
    expect(pixels[7]).toBe(128);

    // Azul agua OSM -> debe ser mucho más oscuro que el original y mantener predominancia del canal azul
    expect(pixels[8]).toBeLessThan(80);
    expect(pixels[9]).toBeLessThan(100);
    expect(pixels[10]).toBeGreaterThan(pixels[8]);
    expect(pixels[11]).toBe(255);

    // 3. ensureOsmDarkTileProtocol es idempotente y delega peticiones osm-dark:// a https:// con CORS
    const addProtocolSpy = vi.fn();
    vi.resetModules();
    vi.doMock('maplibre-gl', () => ({
      addProtocol: addProtocolSpy,
    }));

    const originalFetch = globalThis.fetch;
    try {
      const protocolModule = await import('./osmDarkProtocol');
      protocolModule.ensureOsmDarkTileProtocol();
      protocolModule.ensureOsmDarkTileProtocol();
      protocolModule.ensureOsmDarkTileProtocol();

      expect(addProtocolSpy).toHaveBeenCalledTimes(1);
      expect(addProtocolSpy).toHaveBeenCalledWith(
        OSM_DARK_PROTOCOL,
        expect.any(Function),
      );

      const handler = addProtocolSpy.mock.calls[0][1] as (
        req: { url: string },
        abortController: AbortController,
      ) => Promise<{ data: ArrayBuffer }>;

      const fakeBytes = new Uint8Array([137, 80, 78, 71]).buffer;
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        arrayBuffer: async () => fakeBytes,
      });
      vi.stubGlobal('fetch', fetchMock);

      const abortController = new AbortController();
      const result = await handler(
        { url: 'osm-dark://tile.openstreetmap.org/10/500/385.png' },
        abortController,
      );
      expect(fetchMock).toHaveBeenCalledWith(
        'https://tile.openstreetmap.org/10/500/385.png',
        {
          signal: abortController.signal,
          mode: 'cors',
        },
      );
      expect(result.data).toBeInstanceOf(ArrayBuffer);
      expect(result.data.byteLength).toBe(4);
    } finally {
      vi.doUnmock('maplibre-gl');
      if (originalFetch === undefined) {
        vi.unstubAllGlobals();
      } else {
        vi.stubGlobal('fetch', originalFetch);
      }
    }
  });

  it('resuelve resolveInitialGoogleDark y resolveInitialOsmDark con valor por defecto false y persiste en WorkspaceProvider', () => {
    expect(DEFAULT_GOOGLE_DARK_ENABLED).toBe(false);
    expect(DEFAULT_OSM_DARK_ENABLED).toBe(false);
    expect(GOOGLE_DARK_STORAGE_KEY).toBe('radiomapa-google-dark');
    expect(OSM_DARK_STORAGE_KEY).toBe('radiomapa-osm-dark');

    for (const resolver of [resolveInitialGoogleDark, resolveInitialOsmDark]) {
      expect(resolver()).toBe(false);
      expect(resolver(null)).toBe(false);
      expect(resolver(undefined)).toBe(false);
      expect(resolver('')).toBe(false);
      expect(resolver('invalid')).toBe(false);
      expect(resolver('false')).toBe(false);
      expect(resolver('0')).toBe(false);
      expect(resolver('true')).toBe(true);
      expect(resolver('1')).toBe(true);
    }

    function DarkModeProbe() {
      const { googleDarkMode, osmDarkMode } = useWorkspace();
      return createElement('div', {
        'data-google-dark': String(googleDarkMode),
        'data-osm-dark': String(osmDarkMode),
      });
    }

    const ssrDefaultHtml = renderToStaticMarkup(
      createElement(WorkspaceProvider, null, createElement(DarkModeProbe)),
    );
    expect(ssrDefaultHtml).toContain('data-google-dark="false"');
    expect(ssrDefaultHtml).toContain('data-osm-dark="false"');

    const originalWindow = globalThis.window;
    try {
      const store = new Map<string, string>([
        [GOOGLE_DARK_STORAGE_KEY, 'true'],
        [OSM_DARK_STORAGE_KEY, 'false'],
      ]);
      vi.stubGlobal('window', {
        localStorage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => {
            store.set(key, value);
          },
          removeItem: (key: string) => {
            store.delete(key);
          },
        },
        matchMedia: () => ({ matches: false }),
      });

      const savedHtml = renderToStaticMarkup(
        createElement(WorkspaceProvider, null, createElement(DarkModeProbe)),
      );
      expect(savedHtml).toContain('data-google-dark="true"');
      expect(savedHtml).toContain('data-osm-dark="false"');
    } finally {
      if (originalWindow === undefined) {
        vi.unstubAllGlobals();
      } else {
        vi.stubGlobal('window', originalWindow);
      }
    }
  });

  it('verifica la integración en MapOverlays, AntenasMap y src/styles/map.css (#map-google-dark-toggle, #map-osm-dark-toggle, sin dark en google-hybrid y swatches data-dark="true")', async () => {
    const fsSpecifier = 'node:fs';
    const { readFileSync } = (await import(/* @vite-ignore */ fsSpecifier)) as {
      readFileSync: (path: URL, encoding: string) => string;
    };
    const mapOverlaysSource = readFileSync(
      new URL('../components/map/MapOverlays.tsx', import.meta.url),
      'utf-8',
    );
    const antenasMapSource = readFileSync(
      new URL('../components/map/AntenasMap.tsx', import.meta.url),
      'utf-8',
    );
    const mapCssSource = readFileSync(
      new URL('../styles/map.css', import.meta.url),
      'utf-8',
    );

    // 1. MapOverlays: soporte exclusivo de dark mode en google-standard y osm, nunca en google-hybrid
    expect(mapOverlaysSource).toContain(
      "const supportsGoogleDark = option.id === 'google-standard';",
    );
    expect(mapOverlaysSource).toContain(
      "const supportsOsmDark = option.id === 'osm';",
    );
    expect(mapOverlaysSource).toContain('id="map-google-dark-toggle"');
    expect(mapOverlaysSource).toContain('id="map-osm-dark-toggle"');
    expect(mapOverlaysSource).toContain('aria-checked={googleDarkMode}');
    expect(mapOverlaysSource).toContain('aria-checked={osmDarkMode}');
    expect(mapOverlaysSource).toContain(
      'data-dark={isDarkPreview ? \'true\' : undefined}',
    );
    expect(mapOverlaysSource).toContain('<Moon');
    expect(mapOverlaysSource).toContain('className="map-style-option-actions"');

    // En la tarjeta de google-standard coexisten transit + google-dark; en osm solo osm-dark; en google-hybrid solo transit (nunca dark)
    const actionsBlockMatch = mapOverlaysSource.match(
      /className="map-style-option-actions"[\s\S]*?<\/div>\s*<\/div>/,
    );
    expect(actionsBlockMatch).not.toBeNull();
    const actionsBlock = actionsBlockMatch?.[0] ?? '';
    expect(actionsBlock).toContain('{supportsGoogleTransit && (');
    expect(actionsBlock).toContain('{supportsGoogleDark && (');
    expect(actionsBlock).toContain('{supportsOsmDark && (');
    expect(actionsBlock).not.toContain('google-hybrid');

    // 2. AntenasMap: registra osm-dark://, calcula effectiveIsDarkStyle y actualiza teselas/fondo sin parpadeo
    expect(antenasMapSource).toContain('ensureOsmDarkTileProtocol();');
    expect(antenasMapSource).toContain(
      'const effectiveIsDarkStyle = isEffectiveDarkMapStyle(currentStyleOption, {',
    );
    expect(antenasMapSource).toContain(
      "map.setPaintProperty(\n          'google-standard-background',\n          'background-color',\n          effectiveGoogleDarkMode ? '#0b1120' : '#e5e3df',",
    );
    expect(antenasMapSource).toContain(
      "map.setPaintProperty(\n          'osm-retina-background',\n          'background-color',\n          effectiveOsmDarkMode ? '#0b1120' : '#f2efe9',",
    );
    expect(antenasMapSource).toContain(
      'rasterSource.setTiles([...getOsmRetinaTileUrls(effectiveOsmDarkMode)]);',
    );
    expect(antenasMapSource).toContain('googleDarkMode={effectiveGoogleDarkMode}');
    expect(antenasMapSource).toContain('osmDarkMode={effectiveOsmDarkMode}');

    // 3. CSS: muestras cromáticas oscuras data-dark="true" y contenedor de acciones
    expect(mapCssSource).toContain(
      ".map-style-swatch[data-style='osm'][data-dark='true']",
    );
    expect(mapCssSource).toContain(
      ".map-style-swatch[data-style='google-standard'][data-dark='true']",
    );
    expect(mapCssSource).toContain('.map-style-option-actions');
  });
});
