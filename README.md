# Redes Moviles España · Mapa y Censo de Antenas de Redes Móviles

Aplicación web cartográfica de ingeniería RF y explorador de datos abiertos para consultar las estaciones base de telefonía móvil registradas en toda España (**Movistar**, **Orange / MasOrange**, **Vodafone**, **DIGI** y operadores regionales) a partir de la fuente oficial **Infoantenas** del Ministerio para la Transformación Digital y de la Función Pública (MINETUR).

---

## Características Principales

- **Mapa Vectorial de Alto Rendimiento (MapLibre GL JS + OpenFreeMap)**:
  - Renderizado WebGL fluido de decenas de miles de emplazamientos en Península, Islas Baleares, Islas Canarias, Ceuta y Melilla con agrupación dinámica (*clustering*), codificación cromática por operador, **fusión como 1 sola entidad de declaraciones duplicadas de una misma operadora** (Vodafone `< 35 m`, Xfera en Orange `< 30 m`, resto de operadoras no-Telefónica `< 18 m` y misma coordenada exacta para todas las operadoras incluida Telefónica, salvo cuando dos antenas de Telefónica disponen de banda N78 cada una; combinando sus bandas, frecuencias, concesiones y `mergedGids` en 1 única antena para filtros y tarjetas del mapa) y **agrupación visual multi-operador (`< 18 m`)** en un icono multicolor compartido cuando distintas redes comparten mástil o azotea (como máximo 1 entidad por operadora, sin fusionar estaciones de Telefónica en coordenadas distintas ni parejas Telefónica con N78 en ambas).
  - Ocho estilos cartográficos sin claves ni límites de cuota, con **Google Estándar** como capa cargada por defecto: **OSM Retina** (teselas oficiales de OpenStreetMap en modo Retina 4× con `tileSize: 64`), **Google Estándar** (capa por defecto; callejero HD 8× con `scale=4`, teselas `1024×1024px` en `tileSize: 128`) y **Google Satélite** (vista aérea híbrida con calles y etiquetas HD 8× con `scale=4`, `tileSize: 128` y `maxzoom: 20`) junto a los estilos vectoriales de OpenFreeMap **Liberty**, **Positron**, **Bright**, **Dark Matter** y **Fiord**, bloqueo de vista 3D/vertical activado por defecto y *zoom out* completo (`minZoom: 0`).
- **Medición de Distancia en Mapa**:
  - Permite seleccionar múltiples puntos sobre la cartografía mostrando los segmentos geodésicos y la distancia exacta.
- **Ficha Técnica de Estación y Bandas RF**:
  - Inspección completa de operador comercial, razón social concesionaria, `Gis_ID` (incluyendo expedientes fusionados `mergedGids`), bandas comerciales y rangos de frecuencias, dirección postal, coordenadas copiables en un clic y acceso directo al expediente oficial `detalleEstacion.do?emplazamiento=<Gis_ID>`, **Google Street View** y **OpenStreetMap**.
- **Filtrado Avanzado**:
  - Filtros en cascada por comunidad autónoma y provincia, filtrado por operador y banda de frecuencia RF (`N28`, `N28+`, `B20`, `G9`, `B3`, `B1`, `B38`, `B7`, `B7+`, `N78`, `N258`) y búsqueda por coordenadas, dirección o `Gis_ID`.
- **Sección de Novedades (`#/novedades`), Eliminaciones (`#/eliminaciones`), UNICO 5G (`#/unico-5g`) y CNMC (`#/cnmc`)**:
  - Monitor en tiempo real durante escaneos forzados manuales (telemetría en la rama `scan-status`), historial acumulativo permanente de altas en `public/data/novedades.json` y de bajas en `public/data/eliminaciones.json`.
  - Panel simplificado **UNICO 5G** (`#/unico-5g`) con las **9.291 antenas subvencionadas** de **Fase 1 (7.330)** y **Fase 2 (1.961)**, unificación de proyectos de **Orange y Avatel** bajo **Orange**, filtros por provincia, comunidad autónoma y fase, reparto por operadora y detección automática de **antenas ya declaradas** (emparejamiento 1-a-1 por operadora hasta **1.200 m** dando preferencia a antenas con **N78** o **N28+** antes que **solo N28**, y buscando de más cercano a lejano con los saltos necesarios sobre antenas no válidas u ocupadas).
  - Sección **CNMC** (`#/cnmc`) conectada en directo a la API CKAN oficial de **CNMC|Data** en 2 pasos (*Telecomunicaciones Anual Datos Generales*, `idTipoDataSetBD: 203`) con gráfica interactiva anual (Líneas, Área apilada, Barras y Base 100), selector de año de inicio y fin, los 6 parámetros oficiales, exportación CSV/JSON y respaldo estático ligero (`public/data/cnmc-anual.json`).

---

## Arquitectura Tecnológica

| Capa | Tecnología | Propósito |
| :--- | :--- | :--- |
| **Interfaz y Bundler** | React 19 + TypeScript 7 + Vite 8 | Arquitectura modular tipada con *bundle splitting* optimizado |
| **Enrutamiento SPA** | `@tanstack/react-router` (`createHashHistory`) | Rutas `#/`, `#/novedades`, `#/eliminaciones`, `#/unico-5g` y `#/cnmc` sin errores 404 en GitHub Pages |
| **Datos y Caché** | `@tanstack/react-query` v5 + JSON Propio + API CKAN CNMC | Importación de `public/data/*.json` y consulta en vivo en 2 pasos contra `catalogodatos.cnmc.es` con respaldo local y estático (`public/data/cnmc-anual.json`) |
| **Motor Cartográfico** | `maplibre-gl` v6 + OpenFreeMap + OSM Retina + Google Maps | 8 estilos cartográficos (vectoriales, OSM Retina y Google Estándar / Satélite Híbrido) con renderizado WebGL en GPU |
| **Escaneo y Procesamiento** | Python 3.12 (`scripts/fetch_antenas.py`, `scripts/build_unico_5g.py`, `scripts/fetch_cnmc_anual.py`, `scripts/validate_dataset.py`) | Recolección bajo demanda desde MINETUR, generación UNICO 5G, respaldo CNMC (`npm run update:cnmc`) y validación rápida de invariantes (`npm run validate:data`) |
| **CI/CD y Hosting** | GitHub Actions (`.github/workflows/update-and-deploy.yml`) + GitHub Pages | Escaneo forzado manual (`workflow_dispatch`) y despliegue estático en cada `push` a `main` |

---

## Desarrollo Local

### Requisitos previos
- **Node.js** `>= 22` y `npm`
- **Python** `>= 3.11` (solo si deseas ejecutar localmente el escaneo forzado)

### Comandos disponibles

```bash
# 1. Instalar dependencias
npm install

# 2. Iniciar servidor de desarrollo en caliente (Vite)
npm run dev

# 3. Validar invariantes del dataset (public/data)
npm run validate:data
# Equivalente directo:
python3 scripts/validate_dataset.py --data-dir public/data --expect-schema-version auto

# 4. Ejecutar pruebas unitarias (Vitest + las 4 suites de pruebas Python)
npm test
python3 -m unittest scripts/test_fetch_antenas.py
python3 -m unittest scripts/test_build_unico_5g.py
python3 -m unittest scripts/test_fetch_cnmc_anual.py
python3 -m unittest scripts/test_validate_dataset.py

# 5. Analizar código con Oxlint
npm run lint

# 6. Compilar versión estática de producción en ./dist
npm run build

# 7. Previsualizar compilación de producción
npm run preview
```

---

## Despliegue en GitHub Pages y Escaneo Forzado Manual

El flujo `.github/workflows/update-and-deploy.yml` **no tiene ningún cron ni escaneo automático diario programado**. Se ejecuta exclusivamente bajo demanda o al subir cambios:

- **Despliegue automático en cada `push` a `main`**: valida el dataset (`scripts/validate_dataset.py`), ejecuta las 4 suites de pruebas Python, `npm run lint`, Vitest, compila `dist/` (con respaldo `404.html`) y publica en GitHub Pages sin lanzar escaneos.
- **Escaneo forzado manual (`workflow_dispatch`)**:
  - Desde el botón de **escaneo forzado** de la propia web (`#/novedades`), con selector de modo **Rápido** (`~1 min`) o **Completo** (`~14 min`).
  - Desde GitHub Actions: **Actions → «Actualizar Censo Infoantenas y Desplegar en GitHub Pages» → Run workflow**.
  - Parámetros principales:
    - `scan_mode`: `rapido` *(por defecto; censo completo + solo antenas nuevas/sin concesiones/cambios de `mergedGids`)* o `completo` *(100% de bandas RF)*.
    - `max_band_rps`: `auto` *(por defecto; controlador AIMD conservador `60→90 req/s`)*, `85` *(AIMD `60→85 req/s`)*, o `75` / `60` *(tope fijo sin AIMD para rollback inmediato)*.
    - Si el escaneo no detecta cambios semánticos en los datos, omite el `commit`, `push` y redespliegue en GitHub Pages (actualizando igualmente el estado en vivo `scan-status.json`).
  - Desde GitHub CLI:
    ```bash
    # Escaneo forzado rápido (por defecto) contabilizando novedades
    gh workflow run update-and-deploy.yml -f refresh_data=true -f scan_mode=rapido -f record_novedades=true

    # Escaneo forzado completo (100% bandas RF con AIMD auto 60->90 req/s)
    gh workflow run update-and-deploy.yml -f refresh_data=true -f scan_mode=completo -f max_band_rps=auto -f record_novedades=true

    # Escaneo completo con límite conservador o tope fijo de rollback (85 AIMD, o 75/60 fijo)
    gh workflow run update-and-deploy.yml -f refresh_data=true -f scan_mode=completo -f max_band_rps=75 -f record_novedades=true

    # Escaneo forzado de línea base (sin contabilizar en Novedades)
    gh workflow run update-and-deploy.yml -f refresh_data=true -f scan_mode=completo -f record_novedades=false
    ```

---

## Fuente de Datos y Aviso Legal

Datos públicos procedentes del [Geoportal de Estaciones de Telecomunicaciones (Infoantenas)](https://geoportal.minetur.gob.es/VCTEL/vcne.do) del Ministerio para la Transformación Digital y de la Función Pública de España. Herramienta independiente de visualización cartográfica y divulgación técnica en radiofrecuencia.
