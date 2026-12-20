"""Tier 5 White-Box Adversarial E2E Suite for Micros Small Cells (Milestone M4 Phase 2).

Auto-discovered by ``tests/e2e/run_e2e.py --tier 5`` and ``--all`` with zero changes
to ``run_e2e.py`` or ``conftest.py``. Covers 100% of Challenger 1 & Challenger 2
real-browser adversarial gaps:
  1. Cross-route Novedades & Eliminaciones -> Map auto-relaxation of ``microsMode`` (G1)
  2. Basemap style switches, clustering OFF/ON & 3D pitch persistence of Micros (G2)
  3. Live WebGL canvas hit-testing on Micros: near-colocated z-order (Micro above 4-op Macro), band-card click & measure snap (G3)
  4. Combined disjoint filters (B20, UNICO 5G, 5G RMR) + ``MICROS: Exclusivo`` zero-state & reset (G4 + Chal1 #3)
  5. 3-op Micro quick-jump & Share-URL round-trip under ``hide`` + non-Movistar vs Cartel 5G union (G5)
  6. ``MICROS: Exclusivo`` + ``NOVEDADES`` + ``Mostrar bandas`` ``bandcard-micro:...~<hex>`` sprite highlight (Chal1 #1)
  7. ``MICROS: Exclusivo`` + ``Excluir`` B3 hiding all ``concesiones: []`` Micros + clean reset (Chal1 #2)

Strictly web-first Playwright waits (zero ``time.sleep``, zero skipped tests).
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timedelta
from typing import Any, Callable
from zoneinfo import ZoneInfo

from playwright.sync_api import Page, expect

from tests.e2e.fixtures import BIT_B3, FixtureCatalog, compute_antenna_rf_band_mask
from tests.e2e.helpers import (
    ALL_OPERATORS,
    _FIND_MAPLIBRE_MAP_JS,
    clear_clipboard_spy,
    close_layers_popover,
    close_station,
    extract_zoom_interpolate_stops,
    find_micro_map_layers,
    get_card,
    get_micros_mode,
    inspect_maplibre_antenas_source_features,
    inspect_maplibre_layers,
    open_filters_panel,
    open_layers_popover,
    open_sections_drawer,
    open_station,
    parse_es_int,
    read_clipboard_text,
    read_filter_counts,
    read_operator_filter_count,
    set_bands_on_map,
    set_carteles_5g_mode,
    set_micros_mode,
    toggle_band_filter,
    wait_for_filter_current_count,
    wait_for_map_ready,
    wait_for_maplibre_antenas_source_state,
    wait_for_maplibre_image,
    wait_for_maplibre_layer_visibility,
    wait_for_maplibre_layers_ready,
)

_MADRID_TZ = ZoneInfo("Europe/Madrid")
_SPANISH_MONTHS: tuple[str, ...] = (
    "Enero",
    "Febrero",
    "Marzo",
    "Abril",
    "Mayo",
    "Junio",
    "Julio",
    "Agosto",
    "Septiembre",
    "Octubre",
    "Noviembre",
    "Diciembre",
)


# ---------------------------------------------------------------------------
# Local Web-First MapLibre & UI Helpers (Zero Fixed Sleeps)
# ---------------------------------------------------------------------------

def _jump_map_and_wait_idle(
    page: Page,
    lon: float,
    lat: float,
    *,
    zoom: float = 17.0,
    pitch: float | None = None,
) -> None:
    """Jump MapLibre camera deterministically and await ``map.once('idle')``."""
    page.evaluate(
        f"""async (opts) => {{
            {_FIND_MAPLIBRE_MAP_JS}
            const map = findMapInstance();
            if (!map) throw new Error('MapLibre instance not found');
            const jumpOpts = {{ center: [opts.lon, opts.lat], zoom: opts.zoom }};
            if (opts.pitch !== null) {{
                jumpOpts.pitch = opts.pitch;
            }}
            await new Promise((resolve) => {{
                let settled = false;
                const finish = () => {{
                    if (settled) return;
                    settled = true;
                    resolve(true);
                }};
                map.once('idle', finish);
                map.jumpTo(jumpOpts);
                if (typeof map.triggerRepaint === 'function') {{
                    map.triggerRepaint();
                }}
            }});
        }}""",
        {"lon": lon, "lat": lat, "zoom": zoom, "pitch": pitch},
    )


def _project_lnglat_to_viewport(page: Page, lon: float, lat: float) -> dict[str, float]:
    """Project WGS84 coordinates to both canvas-local ``(lx, ly)`` and viewport ``(x, y)``."""
    return page.evaluate(
        f"""(coords) => {{
            {_FIND_MAPLIBRE_MAP_JS}
            const map = findMapInstance();
            if (!map) throw new Error('MapLibre instance not found');
            const canvas = map.getCanvas();
            const rect = canvas.getBoundingClientRect();
            const pt = map.project([coords.lon, coords.lat]);
            return {{
                lx: pt.x,
                ly: pt.y,
                x: rect.left + pt.x,
                y: rect.top + pt.y,
            }};
        }}""",
        {"lon": lon, "lat": lat},
    )


def _wait_for_rendered_feature_in_layer(
    page: Page,
    layer_id: str,
    *,
    antenna_id: str | None = None,
    local_point: tuple[float, float] | None = None,
    timeout: int = 15_000,
) -> None:
    """Wait web-first until MapLibre's rendered WebGL frame contains a feature in ``layer_id``."""
    page.wait_for_function(
        f"""(args) => {{
            {_FIND_MAPLIBRE_MAP_JS}
            const map = findMapInstance();
            if (!map || !map.getLayer(args.layerId)) return false;
            let feats;
            try {{
                feats = args.pt
                    ? map.queryRenderedFeatures(args.pt, {{ layers: [args.layerId] }})
                    : map.queryRenderedFeatures({{ layers: [args.layerId] }});
            }} catch (_err) {{
                return false;
            }}
            if (!Array.isArray(feats) || feats.length === 0) return false;
            if (!args.antennaId) return true;
            return feats.some((f) => {{
                const p = (f && f.properties) || {{}};
                const pipe = String(p.memberIdsPipe || '');
                return p.id === args.antennaId || pipe.includes('|' + args.antennaId + '|');
            }});
        }}""",
        arg={
            "layerId": layer_id,
            "antennaId": antenna_id,
            "pt": [local_point[0], local_point[1]] if local_point is not None else None,
        },
        timeout=timeout,
    )


def _install_style_load_counter(page: Page) -> int:
    """Install a monotonic ``style.load`` counter on the active MapLibre instance."""
    return int(
        page.evaluate(
            f"""() => {{
                {_FIND_MAPLIBRE_MAP_JS}
                const map = findMapInstance();
                if (!map) throw new Error('MapLibre instance not found');
                if (typeof window.__e2eStyleLoadSeq !== 'number') {{
                    window.__e2eStyleLoadSeq = 0;
                    map.on('style.load', () => {{
                        window.__e2eStyleLoadSeq += 1;
                    }});
                }}
                return window.__e2eStyleLoadSeq;
            }}"""
        )
    )


def _read_band_pill_count(page: Page, band_code: str) -> int:
    pill = page.locator(
        ".band-filter-pill",
        has=page.locator(".band-filter-pill-label", has_text=re.compile(rf"^{re.escape(band_code)}$")),
    ).first
    pill.scroll_into_view_if_needed()
    raw = pill.locator(".band-filter-pill-count").text_content()
    return parse_es_int(raw)


def _read_subsidy_badge_count(page: Page, *, kind: str, timeout: int = 12_000) -> int:
    """Wait web-first until UNICO 5G or 5G RMR filter count badge resolves and parse its int."""
    if kind == "unico":
        sel = ".unico-filter-row:not(.rmr-filter-row) .unico-filter-count-number"
    elif kind == "rmr":
        sel = ".rmr-filter-row .rmr-filter-count-number"
    else:
        raise ValueError(f"Unknown subsidy kind: {kind!r}")
    page.wait_for_function(
        """(selector) => {
            const el = document.querySelector(selector);
            if (!el) return false;
            const txt = (el.textContent || '').trim();
            return /^\\d[\\d.,\\s]*$/.test(txt);
        }""",
        arg=sel,
        timeout=timeout,
    )
    return parse_es_int(page.locator(sel).first.text_content())


def _extract_novedad_madrid_date(row: dict[str, Any]) -> datetime | None:
    scanned = str(row.get("scannedAt") or "").strip()
    if scanned:
        try:
            iso = scanned[:-1] + "+00:00" if scanned.endswith(("Z", "z")) else scanned
            return datetime.fromisoformat(iso).astimezone(_MADRID_TZ)
        except ValueError:
            pass
    fecha = str(row.get("fecha") or "").strip()
    m = re.match(r"^(\d{2})/(\d{2})/(\d{4})", fecha)
    if m:
        return datetime(int(m.group(3)), int(m.group(2)), int(m.group(1)), tzinfo=_MADRID_TZ)
    return None


def _activate_novedades_covering_date(page: Page, target_dt: datetime) -> None:
    """Enable the NOVEDADES map filter covering ``target_dt`` (default 7-day window or exact calendar day)."""
    open_filters_panel(page)
    browser_today_iso: str = page.evaluate(
        """() => {
            const parts = new Intl.DateTimeFormat('es-ES', {
                timeZone: 'Europe/Madrid',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
            }).formatToParts(new Date());
            const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
            return `${map.year}-${map.month}-${map.day}`;
        }"""
    )
    today_date = datetime.strptime(browser_today_iso, "%Y-%m-%d").date()
    target_date = target_dt.date()
    default_start = today_date - timedelta(days=6)

    if default_start <= target_date <= today_date:
        cb = page.locator("#filter-novedades-checkbox")
        cb.scroll_into_view_if_needed()
        if not cb.is_checked():
            cb.check()
        expect(cb).to_be_checked(timeout=5_000)
        return

    # Future-proof fallback: select the exact target date via the calendar popover
    page.locator("#filter-novedades-calendar-btn").click()
    popover = page.locator("#novedades-date-range-popover")
    expect(popover).to_be_visible(timeout=5_000)
    target_dmy = target_date.strftime("%d/%m/%Y")
    target_month_name = _SPANISH_MONTHS[target_date.month - 1]
    for kind, pane_cls in (("start", "is-start"), ("end", "is-end")):
        pane = popover.locator(f".novedades-cal-pane.{pane_cls}")
        pane.locator(f"#novedades-cal-year-{kind}").select_option(str(target_date.year))
        for _ in range(13):
            cur_month = (pane.locator(".novedades-cal-month-title").text_content() or "").strip()
            if cur_month == target_month_name:
                break
            cur_idx = _SPANISH_MONTHS.index(cur_month)
            btn_idx = 0 if target_date.month - 1 < cur_idx else 1
            pane.locator(".novedades-cal-nav-btn").nth(btn_idx).click()
        day_btn = pane.locator(f'button.novedades-cal-day[aria-label^="{target_dmy}"]').first
        expect(day_btn).to_be_visible(timeout=5_000)
        day_btn.click()
    popover.locator("#novedades-cal-apply-btn").click()
    expect(popover).to_have_count(0, timeout=5_000)
    expect(page.locator("#filter-novedades-checkbox")).to_be_checked(timeout=5_000)


# ===========================================================================
# TIER 5 — White-Box Adversarial Real-Browser Tests (7 Tests)
# ===========================================================================

def test_tier5_cross_route_novedades_and_eliminaciones_micros_auto_relaxation(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """G1: Cross-route Novedades & Eliminaciones table links auto-relax microsMode hide/exclusive -> show."""
    micro_ids = {fixture_catalog.antenas[i]["id"] for i in fixture_catalog.micro_indices}
    cartel_ids = {fixture_catalog.antenas[i]["id"] for i in fixture_catalog.cartel_indices}
    all_ids = {a["id"] for a in fixture_catalog.antenas}
    macro_ids = all_ids - micro_ids - cartel_ids

    novedades_data = json.loads((fixture_catalog.data_dir / "novedades.json").read_text(encoding="utf-8"))
    eliminaciones_data = json.loads(
        (fixture_catalog.data_dir / "eliminaciones.json").read_text(encoding="utf-8")
    )

    nov_micro = next(
        row for row in novedades_data["novedades"] if row.get("antennaId") in micro_ids
    )
    elim_macro = next(
        row
        for row in eliminaciones_data["eliminaciones"]
        if row.get("stillExistsInCensus") is True and row.get("antennaId") in macro_ids
    )
    elim_micro = next(
        row
        for row in eliminaciones_data["eliminaciones"]
        if row.get("stillExistsInCensus") is True and row.get("antennaId") in micro_ids
    )

    # 1. Novedades -> Micro under microsMode='hide' relaxes to 'show' and opens Micro card
    set_micros_mode(desktop_page, "hide", close_popover=True)
    open_sections_drawer(desktop_page)
    desktop_page.locator('#sections-drawer a[href*="novedades"]').first.click()
    expect(desktop_page.locator("#novedades-table")).to_be_visible(timeout=15_000)
    desktop_page.locator("#novedades-search-input").fill(str(nov_micro["codigo"]))
    nov_link = desktop_page.locator(
        "#novedades-table a.novedades-code-link",
        has_text=re.compile(re.escape(str(nov_micro["codigo"]))),
    ).first
    expect(nov_link).to_be_visible(timeout=10_000)
    nov_link.click()

    wait_for_map_ready(desktop_page)
    card = get_card(desktop_page)
    expect(card).to_be_visible(timeout=15_000)
    expect(card.get_by_test_id("micro-badge").first).to_be_visible(timeout=8_000)
    close_station(desktop_page)
    assert get_micros_mode(desktop_page) == "show"

    # 2. Eliminaciones -> Macro under microsMode='exclusive' relaxes to 'show' and opens Macro card
    set_micros_mode(desktop_page, "exclusive", close_popover=True)
    open_sections_drawer(desktop_page)
    desktop_page.locator('#sections-drawer a[href*="eliminaciones"]').first.click()
    expect(desktop_page.locator("#eliminaciones-table")).to_be_visible(timeout=15_000)
    desktop_page.locator("#eliminaciones-search-input").fill(str(elim_macro["codigo"]))
    elim_macro_link = desktop_page.locator(
        "#eliminaciones-table a.novedades-code-link",
        has_text=re.compile(re.escape(str(elim_macro["codigo"]))),
    ).first
    expect(elim_macro_link).to_be_visible(timeout=10_000)
    elim_macro_link.click()

    wait_for_map_ready(desktop_page)
    card = get_card(desktop_page)
    expect(card).to_be_visible(timeout=15_000)
    expect(card.get_by_test_id("micro-badge")).to_have_count(0)
    close_station(desktop_page)
    assert get_micros_mode(desktop_page) == "show"

    # 3. Eliminaciones -> Micro under microsMode='hide' relaxes to 'show' and opens Micro card
    set_micros_mode(desktop_page, "hide", close_popover=True)
    open_sections_drawer(desktop_page)
    desktop_page.locator('#sections-drawer a[href*="eliminaciones"]').first.click()
    expect(desktop_page.locator("#eliminaciones-table")).to_be_visible(timeout=15_000)
    desktop_page.locator("#eliminaciones-search-input").fill(str(elim_micro["codigo"]))
    elim_micro_link = desktop_page.locator(
        "#eliminaciones-table a.novedades-code-link",
        has_text=re.compile(re.escape(str(elim_micro["codigo"]))),
    ).first
    expect(elim_micro_link).to_be_visible(timeout=10_000)
    elim_micro_link.click()

    wait_for_map_ready(desktop_page)
    card = get_card(desktop_page)
    expect(card).to_be_visible(timeout=15_000)
    expect(card.get_by_test_id("micro-badge").first).to_be_visible(timeout=8_000)
    close_station(desktop_page)
    assert get_micros_mode(desktop_page) == "show"


def test_tier5_map_style_switches_clustering_toggle_and_3d_pitch_preserve_micros(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    """G2: 4 basemap style switches, clustering OFF/ON & 3D pitch unlock preserve Micro layers, z-order & sprites."""
    page = fresh_context_factory(is_mobile=False)
    wait_for_maplibre_layers_ready(page)

    shared2 = fixture_catalog.micro_shared_2op
    set_micros_mode(page, "exclusive", close_popover=True)
    set_bands_on_map(page, True)
    wait_for_maplibre_layer_visibility(page, "micro_bands", "visible")

    src_state = wait_for_maplibre_antenas_source_state(
        page,
        expect_all_micro=True,
        require_band_card_for_id=shared2.primary_id,
        antenna_id=shared2.primary_id,
    )
    assert src_state["matches"], f"Expected micro_shared_2op {shared2.primary_id!r} in antenas-source"
    feat = src_state["matches"][0]
    icon_key: str = feat["iconKey"]
    band_card_key: str = feat["bandCardKey"]
    assert icon_key.startswith("micro-multi:"), f"Expected micro-multi: iconKey, got {icon_key!r}"
    assert band_card_key.startswith("bandcard-micro:"), (
        f"Expected bandcard-micro: bandCardKey, got {band_card_key!r}"
    )

    _jump_map_and_wait_idle(page, shared2.site_lon, shared2.site_lat, zoom=17.0)
    wait_for_maplibre_image(page, icon_key)
    wait_for_maplibre_image(page, band_card_key)

    style_seq = _install_style_load_counter(page)
    for style_id in ("liberty", "google-hybrid", "dark", "google-standard"):
        open_layers_popover(page)
        style_btn = page.locator(f"#map-style-option-{style_id}")
        style_btn.scroll_into_view_if_needed()
        style_btn.click()

        page.wait_for_function(
            "(prevSeq) => typeof window.__e2eStyleLoadSeq === 'number' && window.__e2eStyleLoadSeq > prevSeq",
            arg=style_seq,
            timeout=15_000,
        )
        style_seq = int(page.evaluate("() => window.__e2eStyleLoadSeq"))

        wait_for_maplibre_layers_ready(page)
        wait_for_maplibre_layer_visibility(page, "micro_bands", "visible")
        snapshot = inspect_maplibre_layers(page)
        layer_ids: list[str] = snapshot["layerIds"]
        layers = find_micro_map_layers(snapshot)

        for key in ("micro_single", "micro_multi", "micro_bands", "macro_single", "macro_multi", "cartel_5g", "macro_bands"):
            assert layers[key] is not None, f"Style {style_id!r} missing layer {key!r}"

        assert layer_ids.index(layers["macro_single"]["id"]) < layer_ids.index(layers["cartel_5g"]["id"]) < layer_ids.index(layers["micro_single"]["id"])
        assert layer_ids.index(layers["macro_multi"]["id"]) < layer_ids.index(layers["cartel_5g"]["id"]) < layer_ids.index(layers["micro_multi"]["id"])
        assert layer_ids.index(layers["micro_bands"]["id"]) < layer_ids.index(layers["macro_bands"]["id"])
        assert layers["micro_bands"]["visibility"] == "visible"

        wait_for_maplibre_image(page, icon_key)
        wait_for_maplibre_image(page, band_card_key)

    # Clustering OFF -> 7 unclustered zoom stops including z=3.0 & clusters hidden
    open_layers_popover(page)
    none_btn = page.locator("#map-clustering-level-none")
    none_btn.scroll_into_view_if_needed()
    none_btn.click()
    expect(page.locator("#map-clustering-level-control")).to_have_attribute(
        "data-clustering-level", "none", timeout=5_000
    )
    wait_for_maplibre_layer_visibility(page, "antenas-clusters", "none")

    snap_unclustered = inspect_maplibre_layers(page)
    layers_uncl = find_micro_map_layers(snap_unclustered)
    assert layers_uncl["micro_single"] and layers_uncl["micro_multi"]
    r_stops_uncl = extract_zoom_interpolate_stops(layers_uncl["micro_single"]["paint"].get("circle-radius"))
    w_stops_uncl = extract_zoom_interpolate_stops(layers_uncl["micro_single"]["paint"].get("circle-stroke-width"))
    m_stops_uncl = extract_zoom_interpolate_stops(layers_uncl["micro_multi"]["layout"].get("icon-size"))
    assert len(r_stops_uncl) == 7 and 3.0 in r_stops_uncl, f"Unexpected unclustered radius stops: {r_stops_uncl}"
    assert len(w_stops_uncl) == 7 and 3.0 in w_stops_uncl, f"Unexpected unclustered stroke stops: {w_stops_uncl}"
    assert len(m_stops_uncl) == 7 and 3.0 in m_stops_uncl, f"Unexpected unclustered multi stops: {m_stops_uncl}"

    # 3D pitch unlock -> jumpTo(pitch=45) + circle-pitch-scale == 'viewport'
    lock_3d = page.locator("#map-lock-3d-option")
    lock_3d.scroll_into_view_if_needed()
    lock_3d.click()
    expect(lock_3d).to_have_attribute("aria-checked", "false", timeout=5_000)

    _jump_map_and_wait_idle(page, shared2.site_lon, shared2.site_lat, zoom=17.0, pitch=45.0)
    live_pitch = float(
        page.evaluate(
            f"""() => {{
                {_FIND_MAPLIBRE_MAP_JS}
                return findMapInstance().getPitch();
            }}"""
        )
    )
    assert abs(live_pitch - 45.0) < 1.0, f"Expected pitch ~45 deg, got {live_pitch}"
    assert layers_uncl["micro_single"]["paint"].get("circle-pitch-scale") == "viewport"

    # Re-lock 3D -> pitch == 0 and restore normal clustering -> 5 clustered stops incl. z=5.0
    lock_3d.click()
    expect(lock_3d).to_have_attribute("aria-checked", "true", timeout=5_000)
    page.wait_for_function(
        f"""() => {{
            {_FIND_MAPLIBRE_MAP_JS}
            const map = findMapInstance();
            return Boolean(map && Math.abs(map.getPitch()) < 0.01);
        }}""",
        timeout=5_000,
    )

    normal_btn = page.locator("#map-clustering-level-normal")
    normal_btn.scroll_into_view_if_needed()
    normal_btn.click()
    expect(page.locator("#map-clustering-level-control")).to_have_attribute(
        "data-clustering-level", "normal", timeout=5_000
    )
    wait_for_maplibre_layer_visibility(page, "antenas-clusters", "visible")
    snap_restored = inspect_maplibre_layers(page)
    layers_rest = find_micro_map_layers(snap_restored)
    assert layers_rest["micro_single"]
    r_stops_rest = extract_zoom_interpolate_stops(layers_rest["micro_single"]["paint"].get("circle-radius"))
    w_stops_rest = extract_zoom_interpolate_stops(layers_rest["micro_single"]["paint"].get("circle-stroke-width"))
    assert len(r_stops_rest) == 5 and 5.0 in r_stops_rest, f"Unexpected restored radius stops: {r_stops_rest}"
    assert len(w_stops_rest) == 5 and 5.0 in w_stops_rest, f"Unexpected restored stroke stops: {w_stops_rest}"
    close_layers_popover(page)


def test_tier5_canvas_micro_hit_testing_near_zorder_bandcard_click_and_measure_snap(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """G3: Live WebGL canvas hit-testing on near-colocated Micro/4-op Macro stack, 3-op Micro band card & Measure snapping."""
    wait_for_maplibre_layers_ready(desktop_page)

    # 1. Near-colocated Z-Order Hit Priority (Micro stacked above 4-op Macro; 0 m micros are now macros)
    coloc = fixture_catalog.micro_colocated_macro_near
    _jump_map_and_wait_idle(desktop_page, coloc.site_lon, coloc.site_lat, zoom=17.0)
    pt_coloc = _project_lnglat_to_viewport(desktop_page, coloc.site_lon, coloc.site_lat)
    _wait_for_rendered_feature_in_layer(
        desktop_page,
        "antenas-unclustered-micro",
        antenna_id=coloc.primary_id,
        local_point=(pt_coloc["lx"], pt_coloc["ly"]),
    )

    desktop_page.mouse.move(pt_coloc["x"], pt_coloc["y"])
    desktop_page.wait_for_function(
        """() => {
            const c = document.querySelector('canvas.maplibregl-canvas');
            return Boolean(c && c.style.cursor === 'pointer');
        }""",
        timeout=5_000,
    )
    desktop_page.mouse.click(pt_coloc["x"], pt_coloc["y"])
    card = get_card(desktop_page)
    expect(card).to_be_visible(timeout=8_000)
    sections_micro = card.get_by_test_id("operator-section")
    expect(sections_micro).to_have_count(1)
    expect(sections_micro.first).to_have_attribute("data-operator", coloc.primary_section.operator_key)
    expect(card.get_by_test_id("micro-badge")).to_have_count(1)
    expect(card.get_by_test_id("micro-badge").first).to_be_visible()
    close_station(desktop_page)

    # Hide Micros -> clicking exact same pixel now opens the 4-op Macro underneath
    set_micros_mode(desktop_page, "hide", close_popover=True)
    wait_for_maplibre_antenas_source_state(desktop_page, expect_zero_micro=True, limit=5)
    _jump_map_and_wait_idle(desktop_page, coloc.site_lon, coloc.site_lat, zoom=17.0)
    desktop_page.wait_for_function(
        f"""(pt) => {{
            {_FIND_MAPLIBRE_MAP_JS}
            const map = findMapInstance();
            if (!map) return false;
            const microHits = map.queryRenderedFeatures(pt, {{
                layers: ['antenas-unclustered-micro', 'antenas-unclustered-micro-multi'],
            }});
            const macroHits = map.queryRenderedFeatures(pt, {{
                layers: ['antenas-unclustered-multi'],
            }});
            return microHits.length === 0 && macroHits.length > 0;
        }}""",
        arg=[pt_coloc["lx"], pt_coloc["ly"]],
        timeout=10_000,
    )
    desktop_page.mouse.click(pt_coloc["x"], pt_coloc["y"])
    card = get_card(desktop_page)
    expect(card).to_be_visible(timeout=8_000)
    sections_macro = card.get_by_test_id("operator-section")
    expect(sections_macro).to_have_count(4)
    macro_ops = [sections_macro.nth(i).get_attribute("data-operator") for i in range(4)]
    assert macro_ops == ["movistar", "digi", "orange", "vodafone"], f"Unexpected 4-op Macro order: {macro_ops}"
    expect(card.get_by_test_id("micro-badge")).to_have_count(0)
    close_station(desktop_page)
    set_micros_mode(desktop_page, "show", close_popover=True)

    # 2. Multi-Op Micro Marker Click + Micro Band-Card Click (LAYER_UNCLUSTERED_MICRO_BANDS)
    shared3 = fixture_catalog.micro_shared_3op
    set_bands_on_map(desktop_page, True)
    wait_for_maplibre_layer_visibility(desktop_page, "micro_bands", "visible")
    src3 = wait_for_maplibre_antenas_source_state(
        desktop_page,
        require_band_card_for_id=shared3.primary_id,
        antenna_id=shared3.primary_id,
    )
    assert src3["matches"], f"Expected micro_shared_3op {shared3.primary_id!r} in antenas-source"
    feat3 = src3["matches"][0]
    _jump_map_and_wait_idle(desktop_page, shared3.site_lon, shared3.site_lat, zoom=17.0)
    wait_for_maplibre_image(desktop_page, feat3["iconKey"])
    wait_for_maplibre_image(desktop_page, feat3["bandCardKey"])

    pt3 = _project_lnglat_to_viewport(desktop_page, shared3.site_lon, shared3.site_lat)
    _wait_for_rendered_feature_in_layer(
        desktop_page,
        "antenas-unclustered-micro-multi",
        antenna_id=shared3.primary_id,
        local_point=(pt3["lx"], pt3["ly"]),
    )
    _wait_for_rendered_feature_in_layer(
        desktop_page,
        "antenas-unclustered-micro-bands",
        antenna_id=shared3.primary_id,
    )

    # Click marker center -> opens 3-op Micro card
    desktop_page.mouse.click(pt3["x"], pt3["y"])
    card = get_card(desktop_page)
    expect(card).to_be_visible(timeout=8_000)
    expect(card.get_by_test_id("operator-section")).to_have_count(3)
    expect(card.get_by_test_id("micro-badge")).to_have_count(3)
    close_station(desktop_page)

    # Re-project after card close and wait web-first for exclusive band-card hit pixel in dy in [8, 44]
    site_lon = float(feat3["coords"][0]) if feat3.get("coords") else shared3.site_lon
    site_lat = float(feat3["coords"][1]) if feat3.get("coords") else shared3.site_lat
    _jump_map_and_wait_idle(desktop_page, site_lon, site_lat, zoom=17.0)
    pt3_band = _project_lnglat_to_viewport(desktop_page, site_lon, site_lat)
    band_probe_js = f"""(args) => {{
        {_FIND_MAPLIBRE_MAP_JS}
        const map = findMapInstance();
        if (!map) return null;
        for (let dy = 8; dy <= 44; dy++) {{
            const pt = [args.lx, args.ly + dy];
            const bandHits = map.queryRenderedFeatures(pt, {{
                layers: ['antenas-unclustered-micro-bands'],
            }});
            const markerHits = map.queryRenderedFeatures(pt, {{
                layers: ['antenas-unclustered-micro-multi', 'antenas-unclustered-micro'],
            }});
            if (bandHits.length > 0 && markerHits.length === 0) {{
                return dy;
            }}
        }}
        return null;
    }}"""
    try:
        desktop_page.wait_for_function(
            f"(args) => ({band_probe_js})(args) !== null",
            arg={"lx": pt3_band["lx"], "ly": pt3_band["ly"]},
            timeout=10_000,
        )
    except Exception:
        diag = desktop_page.evaluate(
            f"""(args) => {{
                {_FIND_MAPLIBRE_MAP_JS}
                const map = findMapInstance();
                if (!map) return {{ map: false }};
                const rows = [];
                for (let dy = -20; dy <= 60; dy += 4) {{
                    const pt = [args.lx, args.ly + dy];
                    const b = map.queryRenderedFeatures(pt, {{ layers: ['antenas-unclustered-micro-bands'] }}).length;
                    const m = map.queryRenderedFeatures(pt, {{ layers: ['antenas-unclustered-micro-multi', 'antenas-unclustered-micro'] }}).length;
                    if (b || m) rows.push({{ dy, b, m }});
                }}
                return {{
                    zoom: map.getZoom(),
                    center: map.getCenter(),
                    hasImage: map.hasImage(args.bck),
                    vis: map.getLayoutProperty('antenas-unclustered-micro-bands', 'visibility'),
                    allBandFeats: map.queryRenderedFeatures({{ layers: ['antenas-unclustered-micro-bands'] }}).length,
                    rows,
                }};
            }}""",
            {"lx": pt3_band["lx"], "ly": pt3_band["ly"], "bck": feat3["bandCardKey"]},
        )
        raise AssertionError(f"No exclusive micro band-card hit pixel in dy=[8..44]; diag={diag}")
    band_dy = int(desktop_page.evaluate(band_probe_js, {"lx": pt3_band["lx"], "ly": pt3_band["ly"]}))
    desktop_page.mouse.click(pt3_band["x"], pt3_band["y"] + band_dy)
    card = get_card(desktop_page)
    expect(card).to_be_visible(timeout=8_000)
    expect(card.get_by_test_id("operator-section")).to_have_count(3)
    expect(card.get_by_test_id("micro-badge")).to_have_count(3)
    close_station(desktop_page)
    set_bands_on_map(desktop_page, False)

    # 3. Measure Tool Snapping onto Single-Op & Multi-Op Micros
    radar_btn = desktop_page.locator("#map-toggle-radar-btn")
    radar_btn.click()
    expect(radar_btn).to_have_attribute("aria-pressed", "true", timeout=4_000)

    single = fixture_catalog.micro_single
    _jump_map_and_wait_idle(desktop_page, single.site_lon, single.site_lat, zoom=17.0)
    pt_single = _project_lnglat_to_viewport(desktop_page, single.site_lon, single.site_lat)
    _wait_for_rendered_feature_in_layer(
        desktop_page,
        "antenas-unclustered-micro",
        antenna_id=single.primary_id,
        local_point=(pt_single["lx"], pt_single["ly"]),
    )
    desktop_page.mouse.click(pt_single["x"] + 2, pt_single["y"] + 2)
    desktop_page.wait_for_function(
        f"""() => {{
            {_FIND_MAPLIBRE_MAP_JS}
            const map = findMapInstance();
            const src = map && map.getSource('measure-source');
            const data = src && (src._data?.geojson || src._data || (src.serialize && src.serialize().data));
            const feats = Array.isArray(data?.features) ? data.features : [];
            return feats.filter((f) => f.properties && f.properties.kind === 'measure-point').length === 1;
        }}""",
        timeout=5_000,
    )

    _jump_map_and_wait_idle(desktop_page, shared3.site_lon, shared3.site_lat, zoom=17.0)
    pt3_snap = _project_lnglat_to_viewport(desktop_page, shared3.site_lon, shared3.site_lat)
    _wait_for_rendered_feature_in_layer(
        desktop_page,
        "antenas-unclustered-micro-multi",
        antenna_id=shared3.primary_id,
        local_point=(pt3_snap["lx"], pt3_snap["ly"]),
    )
    desktop_page.mouse.click(pt3_snap["x"] + 2, pt3_snap["y"] + 2)
    desktop_page.wait_for_function(
        f"""() => {{
            {_FIND_MAPLIBRE_MAP_JS}
            const map = findMapInstance();
            const src = map && map.getSource('measure-source');
            const data = src && (src._data?.geojson || src._data || (src.serialize && src.serialize().data));
            const feats = Array.isArray(data?.features) ? data.features : [];
            return feats.filter((f) => f.properties && f.properties.kind === 'measure-point').length === 2;
        }}""",
        timeout=5_000,
    )

    snapped_coords: list[list[float]] = desktop_page.evaluate(
        f"""() => {{
            {_FIND_MAPLIBRE_MAP_JS}
            const map = findMapInstance();
            const src = map.getSource('measure-source');
            const data = src._data?.geojson || src._data || src.serialize().data;
            return data.features
                .filter((f) => f.properties && f.properties.kind === 'measure-point')
                .map((f) => f.geometry.coordinates);
        }}"""
    )
    assert len(snapped_coords) == 2
    assert abs(snapped_coords[0][0] - round(single.site_lon, 6)) < 1e-6
    assert abs(snapped_coords[0][1] - round(single.site_lat, 6)) < 1e-6
    assert abs(snapped_coords[1][0] - round(shared3.site_lon, 6)) < 1e-6
    assert abs(snapped_coords[1][1] - round(shared3.site_lat, 6)) < 1e-6

    desktop_page.keyboard.press("Escape")
    expect(radar_btn).to_have_attribute("aria-pressed", "false", timeout=4_000)


def test_tier5_micros_exclusive_disjoint_band_and_subsidy_filters_zero_state_and_reset(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """G4 + Chal1 #3: Disjoint B20 / UNICO 5G / 5G RMR + MICROS: Exclusivo produce exact 0-states & clean reset."""
    set_micros_mode(desktop_page, "exclusive", close_popover=True)
    wait_for_filter_current_count(desktop_page, fixture_catalog.micro_count)
    open_filters_panel(desktop_page)

    unico_cb = desktop_page.locator("#filter-unico-declared-checkbox")
    rmr_cb = desktop_page.locator("#filter-rmr-declared-checkbox")
    expect(unico_cb).to_be_enabled(timeout=10_000)
    expect(rmr_cb).to_be_enabled(timeout=10_000)

    assert _read_subsidy_badge_count(desktop_page, kind="unico") == 0
    assert _read_subsidy_badge_count(desktop_page, kind="rmr") == 0

    for non_micro_band in ("N28", "B20", "B38", "N258"):
        assert _read_band_pill_count(desktop_page, non_micro_band) == 0, (
            f"Expected {non_micro_band} facet count == 0 under MICROS: Exclusivo"
        )

    # Toggle B20 ON -> 0 stations, .is-empty summary, 0 MapLibre source features
    toggle_band_filter(desktop_page, "B20", expected_pressed=True)
    wait_for_filter_current_count(desktop_page, 0)
    expect(desktop_page.locator("#map-filter-antennas-summary.is-empty")).to_have_count(1, timeout=5_000)
    src_b20 = wait_for_maplibre_antenas_source_state(desktop_page, expected_total=0)
    assert src_b20["totalFeatures"] == 0

    # Toggle B20 OFF -> restores exact micro_count
    toggle_band_filter(desktop_page, "B20", expected_pressed=False)
    wait_for_filter_current_count(desktop_page, fixture_catalog.micro_count)

    # Check UNICO 5G -> 0 stations, 0 features, ALL 5 operator filter badges == 0
    unico_lbl = desktop_page.locator('label[for="filter-unico-declared-checkbox"]')
    rmr_lbl = desktop_page.locator('label[for="filter-rmr-declared-checkbox"]')
    unico_lbl.scroll_into_view_if_needed()
    unico_lbl.click()
    expect(unico_cb).to_be_checked(timeout=4_000)
    wait_for_filter_current_count(desktop_page, 0)
    assert wait_for_maplibre_antenas_source_state(desktop_page, expected_total=0)["totalFeatures"] == 0
    for op_key in ALL_OPERATORS:
        assert read_operator_filter_count(desktop_page, op_key) == 0, (
            f"Operator {op_key!r} must be 0 under MICROS: Exclusivo + UNICO 5G"
        )
    unico_lbl.click()
    expect(unico_cb).not_to_be_checked(timeout=4_000)
    wait_for_filter_current_count(desktop_page, fixture_catalog.micro_count)

    # Check 5G RMR -> 0 stations, 0 features, ALL 5 operator filter badges == 0
    rmr_lbl.scroll_into_view_if_needed()
    rmr_lbl.click()
    expect(rmr_cb).to_be_checked(timeout=4_000)
    wait_for_filter_current_count(desktop_page, 0)
    assert wait_for_maplibre_antenas_source_state(desktop_page, expected_total=0)["totalFeatures"] == 0
    for op_key in ALL_OPERATORS:
        assert read_operator_filter_count(desktop_page, op_key) == 0, (
            f"Operator {op_key!r} must be 0 under MICROS: Exclusivo + 5G RMR"
        )

    # Reset all filters -> full census restored, microsMode='show', subsidy checkboxes unchecked
    desktop_page.locator("#map-reset-filters-btn").click()
    wait_for_filter_current_count(desktop_page, fixture_catalog.total_antenas)
    assert get_micros_mode(desktop_page) == "show"
    expect(unico_cb).not_to_be_checked()
    expect(rmr_cb).not_to_be_checked()

    # Reverse order: check UNICO 5G FIRST, THEN switch MICROS to Exclusivo -> drops cleanly to 0
    unico_lbl.scroll_into_view_if_needed()
    unico_lbl.click()
    expect(unico_cb).to_be_checked(timeout=4_000)
    desktop_page.wait_for_function(
        """(total) => {
            const el = document.querySelector('#map-filter-antennas-summary .filter-count-current');
            if (!el) return false;
            const digits = (el.textContent || '').replace(/[^\\d]/g, '');
            const val = Number(digits);
            return digits.length > 0 && val > 0 && val < total;
        }""",
        arg=fixture_catalog.total_antenas,
        timeout=10_000,
    )
    set_micros_mode(desktop_page, "exclusive", close_popover=True)
    wait_for_filter_current_count(desktop_page, 0)
    for op_key in ALL_OPERATORS:
        assert read_operator_filter_count(desktop_page, op_key) == 0

    desktop_page.locator("#map-reset-filters-btn").click()
    wait_for_filter_current_count(desktop_page, fixture_catalog.total_antenas)
    assert get_micros_mode(desktop_page) == "show"


def test_tier5_3op_micro_jump_share_roundtrip_and_non_movistar_vs_cartel5g_union(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """G5: 3-op Micro quick-jump & Share URL auto-relaxation + non-Movistar Micro vs Cartel 5G exclusive union."""
    # 1. 3-op Micro operator quick-jump & Share URL round-trip under microsMode='hide'
    shared3 = fixture_catalog.micro_shared_3op
    card = open_station(desktop_page, shared3)
    jump_bar = card.get_by_test_id("antenna-card-operator-jump")
    expect(jump_bar).to_be_visible()
    for op_key in shared3.operator_order:
        jump_btn = card.get_by_test_id(f"operator-jump-{op_key}")
        expect(jump_btn).to_be_visible()
        jump_btn.click()
        sec = card.locator(f'[data-testid="operator-section"][data-operator="{op_key}"]')
        expect(sec).to_be_visible()

    clear_clipboard_spy(desktop_page)
    card.get_by_test_id("action-share").click()
    copied_url = read_clipboard_text(desktop_page)
    assert "#/" in copied_url and f"gid={shared3.primary_gid}" in copied_url, (
        f"Unexpected share URL: {copied_url!r}"
    )
    hash_part = copied_url[copied_url.index("#") :]

    close_station(desktop_page)
    set_micros_mode(desktop_page, "hide", close_popover=True)

    card_reopened = open_station(desktop_page, hash_part)
    expect(card_reopened.get_by_test_id("operator-section")).to_have_count(3)
    expect(card_reopened.get_by_test_id("micro-badge")).to_have_count(3)
    for i in range(3):
        expect(card_reopened.get_by_test_id("micro-badge").nth(i)).to_be_visible()
    close_station(desktop_page)
    assert get_micros_mode(desktop_page) == "show"

    # 2. Non-Movistar N78+B3/B7 Micro vs Movistar Cartel 5G across Exclusive modes
    non_mov = fixture_catalog.micro_non_movistar_n78_b3_or_b7
    cartel = fixture_catalog.cartel_5g_b3

    # (carteles=exclusive, micros=show): Cartel present, Micro absent
    set_carteles_5g_mode(desktop_page, "exclusive", close_popover=False)
    set_micros_mode(desktop_page, "show", close_popover=True)
    src_c_only = wait_for_maplibre_antenas_source_state(
        desktop_page,
        expect_zero_micro=True,
        antenna_id=cartel.primary_id,
    )
    assert src_c_only["microFeatureCount"] == 0
    assert src_c_only["matches"] and src_c_only["matches"][0]["isCartel5g"] is True
    assert src_c_only["matches"][0]["isMicro"] is False
    assert not inspect_maplibre_antenas_source_features(
        desktop_page, antenna_id=non_mov.primary_id
    )["matches"]

    # (carteles=show, micros=exclusive): Micro present, Cartel absent
    set_carteles_5g_mode(desktop_page, "show", close_popover=False)
    set_micros_mode(desktop_page, "exclusive", close_popover=True)
    src_m_only = wait_for_maplibre_antenas_source_state(
        desktop_page,
        expect_all_micro=True,
        antenna_id=non_mov.primary_id,
    )
    assert src_m_only["cartelFeatureCount"] == 0
    assert src_m_only["matches"] and src_m_only["matches"][0]["isMicro"] is True
    assert src_m_only["matches"][0]["isCartel5g"] is False
    assert not inspect_maplibre_antenas_source_features(
        desktop_page, antenna_id=cartel.primary_id
    )["matches"]

    # (carteles=exclusive, micros=exclusive): Union of BOTH with disjoint flags
    set_carteles_5g_mode(desktop_page, "exclusive", close_popover=True)
    src_union = wait_for_maplibre_antenas_source_state(
        desktop_page,
        expect_union_small_cells=True,
        limit=5,
    )
    assert src_union["microFeatureCount"] + src_union["cartelFeatureCount"] == src_union["totalFeatures"]
    non_mov_union = inspect_maplibre_antenas_source_features(
        desktop_page, antenna_id=non_mov.primary_id
    )["matches"]
    cartel_union = inspect_maplibre_antenas_source_features(
        desktop_page, antenna_id=cartel.primary_id
    )["matches"]
    assert non_mov_union and non_mov_union[0]["isMicro"] is True and non_mov_union[0]["isCartel5g"] is False
    assert cartel_union and cartel_union[0]["isCartel5g"] is True and cartel_union[0]["isMicro"] is False

    set_carteles_5g_mode(desktop_page, "show", close_popover=False)
    set_micros_mode(desktop_page, "show", close_popover=True)


def test_tier5_micros_exclusive_novedades_bandcard_micro_novedad_highlight(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """Chal1 E2E #1: MICROS=Exclusivo + NOVEDADES + Mostrar bandas registers bandcard-micro:...~<hex> sprite."""
    micro_by_id = {
        fixture_catalog.antenas[i]["id"]: fixture_catalog.antenas[i]
        for i in fixture_catalog.micro_indices
    }
    novedades_data = json.loads((fixture_catalog.data_dir / "novedades.json").read_text(encoding="utf-8"))

    target_row: dict[str, Any] | None = None
    target_dt: datetime | None = None
    for row in novedades_data["novedades"]:
        ant_id = row.get("antennaId")
        if ant_id not in micro_by_id or row.get("tipo") != "frecuencia":
            continue
        freq_str = str(row.get("frecuencia") or "").strip()
        if not freq_str:
            continue
        if compute_antenna_rf_band_mask({"frecuencias": [freq_str]}) == 0:
            continue
        dt = _extract_novedad_madrid_date(row)
        if dt is None:
            continue
        if target_dt is None or dt > target_dt:
            target_row = row
            target_dt = dt
    assert target_row is not None and target_dt is not None, (
        "Expected at least one Micro frequency novedad with recognized RF band in novedades.json"
    )
    target_id = str(target_row["antennaId"])
    target_ant = micro_by_id[target_id]

    set_micros_mode(desktop_page, "exclusive", close_popover=True)
    _activate_novedades_covering_date(desktop_page, target_dt)
    set_bands_on_map(desktop_page, True)
    wait_for_maplibre_layer_visibility(desktop_page, "micro_bands", "visible")

    src = wait_for_maplibre_antenas_source_state(
        desktop_page,
        expect_all_micro=True,
        require_band_card_for_id=target_id,
        antenna_id=target_id,
    )
    assert src["matches"], f"Expected Micro novedad station {target_id!r} in antenas-source"
    band_card_key: str = src["matches"][0]["bandCardKey"]
    assert band_card_key.startswith("bandcard-micro:"), (
        f"Expected bandcard-micro: key, got {band_card_key!r}"
    )
    assert "~" in band_card_key, (
        f"Expected novedad highlight bitmask '~<hex>' in Micro bandCardKey, got {band_card_key!r}"
    )
    hex_mask = band_card_key.split("~", 1)[1].split("|", 1)[0]
    assert int(hex_mask, 16) > 0, f"Expected non-zero novedad hex mask in {band_card_key!r}"

    _jump_map_and_wait_idle(desktop_page, float(target_ant["lon"]), float(target_ant["lat"]), zoom=17.0)
    wait_for_maplibre_image(desktop_page, band_card_key)
    _wait_for_rendered_feature_in_layer(
        desktop_page,
        "antenas-unclustered-micro-bands",
        antenna_id=target_id,
    )
    snap = inspect_maplibre_layers(desktop_page)
    layers = find_micro_map_layers(snap)
    assert layers["micro_bands"] is not None and layers["micro_bands"]["visibility"] == "visible"

    # Clean teardown: disable bands & reset filters
    set_bands_on_map(desktop_page, False)
    desktop_page.locator("#map-reset-filters-btn").click()
    wait_for_filter_current_count(desktop_page, fixture_catalog.total_antenas)
    assert get_micros_mode(desktop_page) == "show"


def test_tier5_micros_exclusive_exclude_bands_hides_empty_concesiones_micros(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """Chal1 E2E #2: MICROS=Exclusivo + Excluir B3 excludes B3 Micros AND all 355 empty-concesiones Micros."""
    empty_micro_count = sum(
        1 for i in fixture_catalog.micro_indices if fixture_catalog.antenas[i].get("concesiones") == []
    )
    assert empty_micro_count > 0
    expected_excl_b3 = sum(
        1
        for i in fixture_catalog.micro_indices
        if (m := compute_antenna_rf_band_mask(fixture_catalog.antenas[i])) != 0 and (m & BIT_B3) == 0
    )
    assert 0 < expected_excl_b3 < fixture_catalog.micro_count - empty_micro_count

    set_micros_mode(desktop_page, "exclusive", close_popover=True)
    wait_for_filter_current_count(desktop_page, fixture_catalog.micro_count)
    open_filters_panel(desktop_page)

    exclude_cb = desktop_page.locator("#filter-bands-exclude-checkbox")
    exclude_lbl = desktop_page.locator('label[for="filter-bands-exclude-checkbox"]')
    exclude_lbl.scroll_into_view_if_needed()
    exclude_lbl.click()
    expect(exclude_cb).to_be_checked(timeout=4_000)

    toggle_band_filter(desktop_page, "B3", expected_pressed=True)
    wait_for_filter_current_count(desktop_page, expected_excl_b3)
    cur_count, tot_count = read_filter_counts(desktop_page)
    assert cur_count == expected_excl_b3 and tot_count == fixture_catalog.total_antenas

    src = wait_for_maplibre_antenas_source_state(
        desktop_page,
        min_features=1,
        expect_all_micro=True,
        limit=5,
    )
    assert src["totalFeatures"] <= expected_excl_b3
    assert src["microFeatureCount"] == src["totalFeatures"]

    empty_micro = fixture_catalog.micro_empty_concesiones
    empty_matches = inspect_maplibre_antenas_source_features(
        desktop_page, antenna_id=empty_micro.primary_id
    )["matches"]
    assert empty_matches == [], (
        f"Expected empty-concesiones Micro {empty_micro.primary_id!r} to be excluded when excludeBands=True"
    )

    # Reset filters -> restores full census, microsMode='show', exclude checkbox unchecked
    desktop_page.locator("#map-reset-filters-btn").click()
    wait_for_filter_current_count(desktop_page, fixture_catalog.total_antenas)
    assert get_micros_mode(desktop_page) == "show"
    expect(exclude_cb).not_to_be_checked()
