import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MapOverlays } from '../components/map/MapOverlays';
import {
  GOOGLE_DARK_STORAGE_KEY,
  resolveInitialGoogleDark,
  useWorkspace,
} from '../hooks/useWorkspace';
import { WorkspaceProvider } from '../hooks/WorkspaceProvider';
import {
  DEFAULT_GOOGLE_DARK_ENABLED,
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
  OSM_RETINA_TILE_URL,
  buildGoogleStandardStyleSpec,
  buildOsmRetinaStyleSpec,
  getGoogleMapsTileUrls,
  getMapStyleOption,
  isEffectiveDarkMapStyle,
  resolveMapStyleInput,
} from '../types/antena';

describe('Mapa — Etiqueta abreviada "Google" y modo oscuro independiente de Google', () => {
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

  it('construye especificaciones MapLibre válidas (Google claro/oscuro y OSM Retina siempre claro) en buildGoogleStandardStyleSpec, buildOsmRetinaStyleSpec y resolveMapStyleInput', async () => {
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

    // OSM Retina siempre claro
    const osmLight = buildOsmRetinaStyleSpec();
    expect(osmLight.sources['osm-retina-raster']).toMatchObject({
      type: 'raster',
      tiles: [OSM_RETINA_TILE_URL],
    });
    expect(osmLight.layers[0]).toMatchObject({
      id: 'osm-retina-background',
      paint: { 'background-color': '#f2efe9' },
    });

    // resolveMapStyleInput propaga { googleTransit, googleDark } solo a Google
    const googleOpt = getMapStyleOption('google-standard');
    const osmOpt = getMapStyleOption('osm');
    const hybridOpt = getMapStyleOption('google-hybrid');
    const libertyOpt = getMapStyleOption('liberty');

    const opts = { googleTransit: true, googleDark: true };
    expect(resolveMapStyleInput(googleOpt, opts)).toEqual(googleDarkTransit);
    expect(resolveMapStyleInput(osmOpt, opts)).toEqual(osmLight);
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
    expect(validateStyleMin(osmLight)).toEqual([]);
  });

  it('determina correctamente isEffectiveDarkMapStyle para google-standard, osm, google-hybrid y estilos OpenFreeMap', () => {
    const googleStd = getMapStyleOption('google-standard');
    const osm = getMapStyleOption('osm');
    const googleHyb = getMapStyleOption('google-hybrid');
    const liberty = getMapStyleOption('liberty');
    const dark = getMapStyleOption('dark');
    const fiord = getMapStyleOption('fiord');

    // google-standard depende únicamente de googleDark
    expect(isEffectiveDarkMapStyle(googleStd)).toBe(false);
    expect(
      isEffectiveDarkMapStyle(googleStd, { googleDark: false }),
    ).toBe(false);
    expect(
      isEffectiveDarkMapStyle(googleStd, { googleDark: true }),
    ).toBe(true);

    // osm siempre es claro aunque googleDark esté activo
    expect(isEffectiveDarkMapStyle(osm)).toBe(false);
    expect(
      isEffectiveDarkMapStyle(osm, { googleDark: true }),
    ).toBe(false);

    // google-hybrid siempre es oscuro
    expect(isEffectiveDarkMapStyle(googleHyb)).toBe(true);
    expect(
      isEffectiveDarkMapStyle(googleHyb, { googleDark: false }),
    ).toBe(true);

    // Estilos vectoriales OpenFreeMap conservan su isDark estático
    expect(
      isEffectiveDarkMapStyle(liberty, { googleDark: true }),
    ).toBe(false);
    expect(
      isEffectiveDarkMapStyle(dark, { googleDark: false }),
    ).toBe(true);
    expect(
      isEffectiveDarkMapStyle(fiord, { googleDark: false }),
    ).toBe(true);
  });

  it('resuelve resolveInitialGoogleDark con valor por defecto false y persiste en WorkspaceProvider', () => {
    expect(DEFAULT_GOOGLE_DARK_ENABLED).toBe(false);
    expect(GOOGLE_DARK_STORAGE_KEY).toBe('radiomapa-google-dark');

    expect(resolveInitialGoogleDark()).toBe(false);
    expect(resolveInitialGoogleDark(null)).toBe(false);
    expect(resolveInitialGoogleDark(undefined)).toBe(false);
    expect(resolveInitialGoogleDark('')).toBe(false);
    expect(resolveInitialGoogleDark('invalid')).toBe(false);
    expect(resolveInitialGoogleDark('false')).toBe(false);
    expect(resolveInitialGoogleDark('0')).toBe(false);
    expect(resolveInitialGoogleDark('true')).toBe(true);
    expect(resolveInitialGoogleDark('1')).toBe(true);

    function DarkModeProbe() {
      const { googleDarkMode } = useWorkspace();
      return createElement('div', {
        'data-google-dark': String(googleDarkMode),
      });
    }

    const ssrDefaultHtml = renderToStaticMarkup(
      createElement(WorkspaceProvider, null, createElement(DarkModeProbe)),
    );
    expect(ssrDefaultHtml).toContain('data-google-dark="false"');

    const originalWindow = globalThis.window;
    try {
      const store = new Map<string, string>([
        [GOOGLE_DARK_STORAGE_KEY, 'true'],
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
    } finally {
      if (originalWindow === undefined) {
        vi.unstubAllGlobals();
      } else {
        vi.stubGlobal('window', originalWindow);
      }
    }
  });

  it('verifica la integración en MapOverlays, AntenasMap y src/styles/map.css (#map-google-dark-toggle, sin modo oscuro en OSM ni google-hybrid, y sin estilos Positron/Bright)', async () => {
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

    // 1. MapOverlays: soporte exclusivo de dark mode en google-standard, nunca en osm ni google-hybrid
    expect(mapOverlaysSource).toContain(
      "const supportsGoogleDark = option.id === 'google-standard';",
    );
    expect(mapOverlaysSource).not.toContain('supportsOsmDark');
    expect(mapOverlaysSource).toContain('id="map-google-dark-toggle"');
    expect(mapOverlaysSource).not.toContain('id="map-osm-dark-toggle"');
    expect(mapOverlaysSource).toContain('aria-checked={googleDarkMode}');
    expect(mapOverlaysSource).toContain(
      "data-dark={isDarkPreview ? 'true' : undefined}",
    );
    expect(mapOverlaysSource).toContain('<Moon');
    expect(mapOverlaysSource).toContain('className="map-style-option-actions"');

    // En la tarjeta de google-standard coexisten transit + google-dark; en google-hybrid solo transit (nunca dark)
    const actionsBlockMatch = mapOverlaysSource.match(
      /className="map-style-option-actions"[\s\S]*?<\/div>\s*<\/div>/,
    );
    expect(actionsBlockMatch).not.toBeNull();
    const actionsBlock = actionsBlockMatch?.[0] ?? '';
    expect(actionsBlock).toContain('{supportsGoogleTransit && (');
    expect(actionsBlock).toContain('{supportsGoogleDark && (');
    expect(actionsBlock).not.toContain('supportsOsmDark');
    expect(actionsBlock).not.toContain('google-hybrid');

    // 2. AntenasMap: calcula effectiveIsDarkStyle y actualiza teselas/fondo de Google sin referencias a OSM oscuro
    expect(antenasMapSource).not.toContain('ensureOsmDarkTileProtocol');
    expect(antenasMapSource).not.toContain('osmDarkMode');
    expect(antenasMapSource).toContain(
      'const effectiveIsDarkStyle = isEffectiveDarkMapStyle(currentStyleOption, {',
    );
    expect(antenasMapSource).toContain(
      "map.setPaintProperty(\n          'google-standard-background',\n          'background-color',\n          effectiveGoogleDarkMode ? '#0b1120' : '#e5e3df',",
    );
    expect(antenasMapSource).toContain('googleDarkMode={effectiveGoogleDarkMode}');

    // 3. CSS: muestra cromática oscura solo en google-standard y sin swatches eliminados
    expect(mapCssSource).not.toContain(
      ".map-style-swatch[data-style='osm'][data-dark='true']",
    );
    expect(mapCssSource).not.toContain(
      ".map-style-swatch[data-style='positron']",
    );
    expect(mapCssSource).not.toContain(
      ".map-style-swatch[data-style='bright']",
    );
    expect(mapCssSource).toContain(
      ".map-style-swatch[data-style='google-standard'][data-dark='true']",
    );
    expect(mapCssSource).toContain('.map-style-option-actions');
  });
});
