"""Playwright E2E Suite for Cemetery Mode (Modo Cementerio) & Compact 3D/Cemetery Row.

Covers:
1. Cartographic Layers popover bottom row layout & compact "3D" + "Cementerio"
   switch buttons across desktop & mobile viewports and light & dark themes.
2. Exclusive Cemetery mode rendering (MapLibre dark #0F172A borders, multi-cemetery
   sprites, macro band cards, FilterPanel eliminated counters, paused active-only
   filters, clean map without floating cemetery banner pill).
3. Compatible filters in Cemetery mode (operator isolation with singular/plural
   unit labels, province select, RF bands, antenna code search), filter reset
   keeping Cemetery mode active, and coexistence with UNICO 5G / 5G RMR coordinate
   pins.
4. Clicking eliminated antennas on the MapLibre canvas (colocated shared deleted
   site 2800240 DIGI + Movistar without mixing nearby active Orange MADR3820U,
   plus single-operator deleted site 150761) to open AntennaInfoCard with full
   eliminated details, expandable black deleted frequency pills, AntenasMóviles.es
   links, bottom actions, coordinate-only share URL, RESALTAR permanent highlight,
   and card closure + active census restoration on Cemetery deactivation.
5. Mobile + dark-mode eliminated AntennaInfoCard contrast, zero-archived-frequencies
   fallback, and active-census reappearance exclusion via route mock.
"""

from __future__ import annotations

import json
import re
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

from playwright.sync_api import Page, Route, expect

from tests.e2e.fixtures import (
    FixtureCatalog,
    band_codes_from_mask,
    compute_antenna_rf_band_mask,
    format_spanish_date_ddmmyyyy,
    haversine_km,
    normalize_band_code,
    normalize_frequency_range,
)
from tests.e2e.helpers import (
    _FIND_MAPLIBRE_MAP_JS,
    assert_actions_below_last_section,
    assert_antenasmoviles_card_above_first_section,
    assert_black_pill_color,
    assert_dark_mode_black_pill_border,
    assert_no_horizontal_overflow,
    clear_clipboard_spy,
    close_filters_panel_mobile,
    close_layers_popover,
    close_station,
    get_card,
    get_computed_style_props,
    get_section,
    inspect_maplibre_layers,
    isolate_operator_filter,
    locate_antenna_by_code,
    make_synthetic_antenas_dataset_route,
    normalize_ws,
    open_filters_panel,
    open_layers_popover,
    open_station,
    parse_antenasmoviles_map_coords,
    parse_deeplink_params,
    parse_rgba,
    read_clipboard_text,
    read_filter_counts,
    read_operator_filter_count,
    relative_luminance,
    set_bands_on_map,
    set_theme,
    toggle_band_filter,
    wait_for_element_transitions_settled,
    wait_for_filter_current_count,
    wait_for_maplibre_antenas_source_state,
    wait_for_maplibre_image,
    wait_for_maplibre_layer_visibility,
    wait_for_maplibre_layers_ready,
)

# ---------------------------------------------------------------------------
# Dynamic Real-Data Ground Truth for Eliminaciones / Cemetery Mode
# ---------------------------------------------------------------------------

_HEX_COLOR_RE = re.compile(r"^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$")


@dataclass(frozen=True)
class CemeteryTruth:
    total_stations: int
    grouped_site_count: int
    operator_counts: dict[str, int]
    province_counts: dict[str, int]
    band_counts: dict[str, int]
    stations_by_id: dict[str, dict[str, Any]]
    freq_rows_by_station_id: dict[str, list[dict[str, Any]]]


_CEMETERY_TRUTH_CACHE: dict[Path, CemeteryTruth] = {}


def _load_cemetery_truth(catalog: FixtureCatalog) -> CemeteryTruth:
    """Derive exact ground-truth cemetery counts & records using catalog.antenas + eliminaciones.json."""
    cached = _CEMETERY_TRUTH_CACHE.get(catalog.data_dir)
    if cached is not None:
        return cached

    active_ids: set[str] = {
        str(a.get("id") or "").strip()
        for a in catalog.antenas
        if a.get("id")
    }
    active_op_gids: set[tuple[str, str]] = {
        (str(a.get("op") or "").strip().lower(), str(a.get("gid") or "").strip().upper())
        for a in catalog.antenas
        if a.get("gid")
    }

    with (catalog.data_dir / "eliminaciones.json").open("r", encoding="utf-8") as fh:
        elim_payload = json.load(fh)
    rows: list[dict[str, Any]] = list(elim_payload.get("eliminaciones") or [])

    # Deduplicate fully eliminated tipo == 'antena' records with finite coords
    stations_by_key: dict[str, dict[str, Any]] = {}
    for row in rows:
        if row.get("tipo") != "antena" or row.get("stillExistsInCensus") is True:
            continue
        lat = row.get("lat")
        lon = row.get("lon")
        if not isinstance(lat, (int, float)) or not isinstance(lon, (int, float)):
            continue
        op = str(row.get("op") or "otros").strip().lower()
        codigo = str(row.get("codigo") or "").strip()
        aid = str(row.get("antennaId") or "").strip() or f"{row.get('opRaw', '')} - {codigo}"
        if aid in active_ids or (op, codigo.upper()) in active_op_gids:
            continue
        key = aid or f"{op}::{codigo.upper()}"
        prev = stations_by_key.get(key)
        if prev is None or str(row.get("scannedAt") or "") > str(prev.get("scannedAt") or ""):
            stations_by_key[key] = {**row, "_resolved_id": aid, "_op": op, "_codigo": codigo}

    stations = list(stations_by_key.values())
    stations_by_id = {st["_resolved_id"]: st for st in stations}

    freq_rows_by_station_id: dict[str, list[dict[str, Any]]] = {aid: [] for aid in stations_by_id}
    for row in rows:
        if row.get("tipo") != "frecuencia":
            continue
        aid = str(row.get("antennaId") or "").strip()
        if aid in freq_rows_by_station_id:
            freq_rows_by_station_id[aid].append(row)

    op_counts: dict[str, int] = {op: 0 for op in ("movistar", "digi", "orange", "vodafone", "otros")}
    prov_counts: Counter[str] = Counter()
    band_counts: Counter[str] = Counter()

    for st in stations:
        aid = st["_resolved_id"]
        op = st["_op"]
        op_counts[op] = op_counts.get(op, 0) + 1
        prov = str(st.get("prov") or "SIN PROVINCIA").strip()
        prov_counts[prov] += 1
        flist = [str(fr.get("frecuencia") or "") for fr in freq_rows_by_station_id.get(aid, [])]
        mask = compute_antenna_rf_band_mask({"frecuencias": flist})
        codes = set(band_codes_from_mask(mask))
        # In FilterPanel, N28 filter matches both N28 and N28+
        if "N28+" in codes:
            codes.add("N28")
        for b in codes:
            band_counts[b] += 1

    # Compute <18m multi-op site grouping count (union-find on <18m pairs)
    visited: set[int] = set()
    grouped_sites = 0
    for i in range(len(stations)):
        if i in visited:
            continue
        grouped_sites += 1
        stack = [i]
        visited.add(i)
        while stack:
            cur = stack.pop()
            for j in range(len(stations)):
                if j in visited:
                    continue
                d_m = haversine_km(
                    float(stations[cur]["lat"]),
                    float(stations[cur]["lon"]),
                    float(stations[j]["lat"]),
                    float(stations[j]["lon"]),
                ) * 1000.0
                if d_m <= 18.0:
                    visited.add(j)
                    stack.append(j)

    truth = CemeteryTruth(
        total_stations=len(stations),
        grouped_site_count=grouped_sites,
        operator_counts=op_counts,
        province_counts=dict(prov_counts),
        band_counts=dict(band_counts),
        stations_by_id=stations_by_id,
        freq_rows_by_station_id=freq_rows_by_station_id,
    )
    _CEMETERY_TRUTH_CACHE[catalog.data_dir] = truth
    return truth


def _parse_rgb_any(raw_color: Any) -> tuple[int, int, int]:
    if not isinstance(raw_color, str):
        raise ValueError(f"Expected color string, got {raw_color!r}")
    s = raw_color.strip()
    m = _HEX_COLOR_RE.match(s)
    if m:
        hx = m.group(1)
        if len(hx) == 3:
            hx = "".join(c * 2 for c in hx)
        return int(hx[0:2], 16), int(hx[2:4], 16), int(hx[4:6], 16)
    r, g, b, _a = parse_rgba(s)
    return r, g, b


# ---------------------------------------------------------------------------
# Local Web-First UI & MapLibre Drivers (Zero Fixed Sleeps)
# ---------------------------------------------------------------------------

def _set_cemetery_mode(
    page: Page,
    enabled: bool,
    *,
    close_popover: bool = False,
    timeout: int = 8_000,
) -> None:
    open_layers_popover(page, timeout=timeout)
    btn = page.locator("#map-cemetery-option")
    btn.scroll_into_view_if_needed()
    current = btn.get_attribute("aria-checked") == "true"
    if current != enabled:
        btn.click()
    expect(btn).to_have_attribute("aria-checked", "true" if enabled else "false", timeout=timeout)
    if enabled:
        expect(btn).to_have_class(re.compile(r"\bis-cemetery-active\b"), timeout=timeout)
    else:
        expect(btn).not_to_have_class(re.compile(r"\bis-cemetery-active\b"), timeout=timeout)
    if close_popover:
        close_layers_popover(page, timeout=timeout)


def _get_cemetery_mode(page: Page) -> bool:
    was_open = page.locator(".map-style-popover").count() > 0
    if not was_open:
        open_layers_popover(page)
    checked = page.locator("#map-cemetery-option").get_attribute("aria-checked") == "true"
    if not was_open:
        close_layers_popover(page)
    return checked


def _set_lock_3d_pitch(
    page: Page,
    locked: bool,
    *,
    close_popover: bool = False,
    timeout: int = 5_000,
) -> None:
    open_layers_popover(page, timeout=timeout)
    btn = page.locator("#map-lock-3d-option")
    btn.scroll_into_view_if_needed()
    current = btn.get_attribute("aria-checked") == "true"
    if current != locked:
        btn.click()
    expect(btn).to_have_attribute("aria-checked", "true" if locked else "false", timeout=timeout)
    if close_popover:
        close_layers_popover(page, timeout=timeout)


def _set_layer_switch(
    page: Page,
    selector: str,
    enabled: bool,
    *,
    close_popover: bool = False,
    timeout: int = 8_000,
) -> None:
    open_layers_popover(page, timeout=timeout)
    btn = page.locator(selector)
    btn.scroll_into_view_if_needed()
    current = btn.get_attribute("aria-checked") == "true"
    if current != enabled:
        btn.click()
    expect(btn).to_have_attribute("aria-checked", "true" if enabled else "false", timeout=timeout)
    if close_popover:
        close_layers_popover(page, timeout=timeout)


def _wait_for_filter_summary(
    page: Page,
    *,
    expected_current: int,
    expected_total: int,
    expected_unit: str,
    timeout: int = 12_000,
) -> None:
    page.wait_for_function(
        """(opts) => {
            const root = document.querySelector('#map-filter-antennas-summary');
            if (!root) return false;
            const curEl = root.querySelector('.filter-count-current');
            const totEl = root.querySelector('.filter-count-total');
            const unitEl = root.querySelector('.filter-count-unit');
            if (!curEl || !totEl || !unitEl) return false;
            const cur = Number((curEl.textContent || '').replace(/[^\\d]/g, ''));
            const tot = Number((totEl.textContent || '').replace(/[^\\d]/g, ''));
            const unit = (unitEl.textContent || '').trim();
            return cur === opts.cur && tot === opts.tot && unit === opts.unit;
        }""",
        arg={"cur": expected_current, "tot": expected_total, "unit": expected_unit},
        timeout=timeout,
    )


def _wait_for_unclustered_stroke_color(
    page: Page,
    expected_hex: str,
    *,
    timeout: int = 10_000,
) -> str:
    expected_rgb = _parse_rgb_any(expected_hex)
    page.wait_for_function(
        f"""(targetHex) => {{
            {_FIND_MAPLIBRE_MAP_JS}
            const map = findMapInstance();
            if (!map || !map.getLayer('antenas-unclustered')) return false;
            const val = map.getPaintProperty('antenas-unclustered', 'circle-stroke-color');
            return typeof val === 'string' && val.trim().toLowerCase() === targetHex.toLowerCase();
        }}""",
        arg=expected_hex,
        timeout=timeout,
    )
    actual = page.evaluate(
        f"""() => {{
            {_FIND_MAPLIBRE_MAP_JS}
            const map = findMapInstance();
            return map ? map.getPaintProperty('antenas-unclustered', 'circle-stroke-color') : null;
        }}"""
    )
    assert _parse_rgb_any(actual) == expected_rgb, (
        f"Expected antenas-unclustered stroke {expected_hex}, got {actual!r}"
    )
    return str(actual)


def _wait_for_geojson_source_features(
    page: Page,
    source_id: str,
    *,
    min_features: int = 1,
    timeout: int = 15_000,
) -> int:
    page.wait_for_function(
        f"""(opts) => {{
            {_FIND_MAPLIBRE_MAP_JS}
            const map = findMapInstance();
            if (!map) return false;
            const src = map.getSource(opts.sourceId);
            if (!src) return false;
            let features = [];
            if (src._data && src._data.geojson && Array.isArray(src._data.geojson.features)) {{
                features = src._data.geojson.features;
            }} else if (src._data && Array.isArray(src._data.features)) {{
                features = src._data.features;
            }} else if (typeof src.serialize === 'function') {{
                const ser = src.serialize();
                if (ser && ser.data && Array.isArray(ser.data.features)) {{
                    features = ser.data.features;
                }}
            }}
            return features.length >= opts.minFeatures;
        }}""",
        arg={"sourceId": source_id, "minFeatures": min_features},
        timeout=timeout,
    )
    return int(
        page.evaluate(
            f"""(sourceId) => {{
                {_FIND_MAPLIBRE_MAP_JS}
                const map = findMapInstance();
                const src = map && map.getSource(sourceId);
                if (!src) return 0;
                if (src._data && src._data.geojson && Array.isArray(src._data.geojson.features)) {{
                    return src._data.geojson.features.length;
                }}
                if (src._data && Array.isArray(src._data.features)) {{
                    return src._data.features.length;
                }}
                if (typeof src.serialize === 'function') {{
                    const ser = src.serialize();
                    if (ser && ser.data && Array.isArray(ser.data.features)) {{
                        return ser.data.features.length;
                    }}
                }}
                return 0;
            }}""",
            source_id,
        )
    )


def _jump_to_coords_via_search(page: Page, lat: float, lon: float) -> None:
    """Use the real user coordinate jump in #map-search-input to center the map."""
    open_filters_panel(page)
    search_input = page.locator("#map-search-input")
    search_input.fill(f"{lat:.6f}, {lon:.6f}")
    jump_btn = page.locator("#coord-jump-action-btn")
    expect(jump_btn).to_be_visible(timeout=5_000)
    jump_btn.click()
    # Clear search input so coordinate text does not filter antennas
    clear_btn = page.locator(".search-clear-btn").first
    if clear_btn.count() > 0 and clear_btn.is_visible():
        clear_btn.click()
    close_filters_panel_mobile(page)


def _click_rendered_map_station(
    page: Page,
    *,
    lat: float,
    lon: float,
    target_layers: tuple[str, ...] = ("antenas-unclustered-multi", "antenas-unclustered"),
    min_zoom: float = 14.5,
    timeout: int = 15_000,
) -> None:
    """Wait web-first until a station at (lat, lon) is rendered and click it via real canvas click."""
    close_layers_popover(page)
    close_filters_panel_mobile(page)

    # Wait until camera finishes flying and MapLibre renders a clickable hit at projected [lon, lat]
    page.wait_for_function(
        f"""(opts) => {{
            {_FIND_MAPLIBRE_MAP_JS}
            const map = findMapInstance();
            if (!map || map.isMoving() || map.isZooming()) return false;
            if (typeof map.getZoom === 'function' && map.getZoom() < opts.minZoom) return false;
            const canvas = map.getCanvas();
            if (!canvas) return false;
            const rect = canvas.getBoundingClientRect();
            const pt = map.project([opts.lon, opts.lat]);
            if (pt.x < 10 || pt.y < 10 || pt.x > rect.width - 10 || pt.y > rect.height - 10) {{
                return false;
            }}
            const layers = opts.layers.filter((id) => Boolean(map.getLayer(id)));
            if (layers.length === 0) return false;
            const hits = map.queryRenderedFeatures([pt.x, pt.y], {{ layers }});
            if (!hits || hits.length === 0) return false;
            const hitEl = document.elementFromPoint(rect.left + pt.x, rect.top + pt.y);
            return hitEl === canvas;
        }}""",
        arg={"lat": lat, "lon": lon, "layers": list(target_layers), "minZoom": min_zoom},
        timeout=timeout,
    )

    click_coords = page.evaluate(
        f"""(opts) => {{
            {_FIND_MAPLIBRE_MAP_JS}
            const map = findMapInstance();
            const canvas = map.getCanvas();
            const rect = canvas.getBoundingClientRect();
            const pt = map.project([opts.lon, opts.lat]);
            return {{ x: rect.left + pt.x, y: rect.top + pt.y }};
        }}""",
        {"lat": lat, "lon": lon},
    )
    page.mouse.click(float(click_coords["x"]), float(click_coords["y"]))


def _assert_bottom_row_geometry(page: Page, *, is_mobile: bool, dark_mode: bool) -> None:
    """Verify compact 3D + Cementerio same-row layout, ARIA, width ratio, icons & styling."""
    popover = open_layers_popover(page)
    expect(popover.locator(".map-style-popover-divider")).to_have_count(0)

    lock_btn = page.locator("#map-lock-3d-option")
    cem_btn = page.locator("#map-cemetery-option")
    micros_ctrl = page.locator("#map-micros-control")

    cem_btn.scroll_into_view_if_needed()
    expect(lock_btn).to_be_visible()
    expect(cem_btn).to_be_visible()
    expect(micros_ctrl).to_be_visible()

    # Compact "3D" button checks
    assert normalize_ws(lock_btn.inner_text()) == "3D", (
        f"Expected #map-lock-3d-option visible text to be strictly '3D', got {lock_btn.inner_text()!r}"
    )
    expect(lock_btn).to_have_attribute("role", "switch")
    expect(lock_btn).to_have_attribute("aria-checked", "true")
    expect(lock_btn).to_have_class(re.compile(r"\bis-locked\b"))
    expect(lock_btn.locator("svg")).to_have_count(1)

    # "Cementerio" button checks
    assert normalize_ws(cem_btn.inner_text()) == "Cementerio", (
        f"Expected #map-cemetery-option visible text to be 'Cementerio', got {cem_btn.inner_text()!r}"
    )
    expect(cem_btn).to_have_attribute("role", "switch")
    expect(cem_btn).to_have_attribute("aria-checked", "false")
    expect(cem_btn).not_to_have_class(re.compile(r"\bis-cemetery-active\b"))
    cem_svg = cem_btn.locator("svg.map-cemetery-icon-svg")
    expect(cem_svg).to_have_count(1)
    expect(cem_svg).to_be_visible()
    svg_shapes = cem_svg.evaluate(
        "el => el.querySelectorAll('path, rect, circle, polygon, line').length"
    )
    assert svg_shapes >= 2, f"Expected CemeteryIcon headstone SVG shapes >= 2, got {svg_shapes}"

    # DOM order & horizontal row geometry check
    geom = page.evaluate(
        """() => {
            const micros = document.querySelector('#map-micros-control');
            const lock3d = document.querySelector('#map-lock-3d-option');
            const cem = document.querySelector('#map-cemetery-option');
            if (!micros || !lock3d || !cem) return null;
            const domOrder =
                Boolean(micros.compareDocumentPosition(lock3d) & Node.DOCUMENT_POSITION_FOLLOWING) &&
                Boolean(lock3d.compareDocumentPosition(cem) & Node.DOCUMENT_POSITION_FOLLOWING);
            const mr = micros.getBoundingClientRect();
            const lr = lock3d.getBoundingClientRect();
            const cr = cem.getBoundingClientRect();
            return {
                domOrder,
                micros: { top: mr.top, bottom: mr.bottom, left: mr.left, right: mr.right },
                lock: { top: lr.top, bottom: lr.bottom, left: lr.left, right: lr.right, width: lr.width, height: lr.height },
                cem: { top: cr.top, bottom: cr.bottom, left: cr.left, right: cr.right, width: cr.width, height: cr.height },
            };
        }"""
    )
    assert geom is not None and geom["domOrder"] is True, f"Invalid DOM order: {geom}"
    assert abs(geom["lock"]["top"] - geom["cem"]["top"]) <= 3.0, (
        f"Expected 3D & Cementerio on same horizontal row (top diff <= 3px): {geom}"
    )
    assert abs(geom["lock"]["bottom"] - geom["cem"]["bottom"]) <= 3.0, (
        f"Expected 3D & Cementerio on same horizontal row (bottom diff <= 3px): {geom}"
    )
    assert geom["lock"]["right"] <= geom["cem"]["left"] + 0.5, (
        f"Expected lock3d.right <= cemetery.left (non-overlapping): {geom}"
    )
    assert geom["micros"]["bottom"] <= geom["lock"]["top"] + 1.0, (
        f"Expected 3D button below #map-micros-control: {geom}"
    )
    assert geom["micros"]["bottom"] <= geom["cem"]["top"] + 1.0, (
        f"Expected Cementerio button below #map-micros-control: {geom}"
    )
    assert geom["lock"]["width"] < geom["cem"]["width"], (
        f"Expected compact 3D width < Cementerio width: lock={geom['lock']['width']}, cem={geom['cem']['width']}"
    )
    min_h = 34.0 if not is_mobile else 34.0
    assert geom["lock"]["height"] >= min_h - 1.0 and geom["cem"]["height"] >= min_h - 1.0, (
        f"Bottom row buttons height below minimum {min_h}px: {geom}"
    )
    assert_no_horizontal_overflow(page, popover)

    # Toggle #map-lock-3d-option: true -> false -> true
    lock_btn.click()
    expect(lock_btn).to_have_attribute("aria-checked", "false")
    expect(lock_btn).not_to_have_class(re.compile(r"\bis-locked\b"))
    assert normalize_ws(lock_btn.inner_text()) == "3D"
    lock_btn.click()
    expect(lock_btn).to_have_attribute("aria-checked", "true")
    expect(lock_btn).to_have_class(re.compile(r"\bis-locked\b"))

    # Toggle #map-cemetery-option: false -> true (verify active dark charcoal palette) -> false
    cem_btn.click()
    expect(cem_btn).to_have_attribute("aria-checked", "true")
    expect(cem_btn).to_have_class(re.compile(r"\bis-cemetery-active\b"))
    wait_for_element_transitions_settled(cem_btn)
    styles = get_computed_style_props(
        cem_btn,
        ["backgroundColor", "color", "borderTopColor"],
    )
    bg_r, bg_g, bg_b, bg_a = parse_rgba(styles["backgroundColor"])
    fg_r, fg_g, fg_b, fg_a = parse_rgba(styles["color"])
    assert bg_a > 0.9 and bg_r < 45 and bg_g < 50 and bg_b < 65, (
        f"Expected high-contrast dark charcoal bg on active Cementerio button (dark={dark_mode}): {styles}"
    )
    assert fg_a > 0.9 and relative_luminance(fg_r, fg_g, fg_b) > 0.8, (
        f"Expected white/near-white label on active Cementerio button (dark={dark_mode}): {styles}"
    )
    if dark_mode:
        bd_r, bd_g, bd_b, bd_a = parse_rgba(styles["borderTopColor"])
        assert bd_a >= 0.45 and max(bd_r, bd_g, bd_b) >= 120, (
            f"Expected visible light border on active Cementerio button in dark mode: {styles}"
        )

    cem_btn.click()
    expect(cem_btn).to_have_attribute("aria-checked", "false")
    expect(cem_btn).not_to_have_class(re.compile(r"\bis-cemetery-active\b"))
    close_layers_popover(page)


# ===========================================================================
# 1. Bottom Row Layout & Compact 3D + Cementerio Buttons (Desktop & Mobile / Light & Dark)
# ===========================================================================

def test_cemetery_bottom_row_layout_desktop_light_and_dark(
    desktop_page: Page,
) -> None:
    """Compact '3D' + 'Cementerio' sit side-by-side below MICROS on desktop in both light & dark themes."""
    try:
        set_theme(desktop_page, "light")
        _assert_bottom_row_geometry(desktop_page, is_mobile=False, dark_mode=False)

        set_theme(desktop_page, "dark")
        _assert_bottom_row_geometry(desktop_page, is_mobile=False, dark_mode=True)
    finally:
        if _get_cemetery_mode(desktop_page):
            _set_cemetery_mode(desktop_page, False, close_popover=True)
        _set_lock_3d_pitch(desktop_page, True, close_popover=True)
        set_theme(desktop_page, "light")


def test_cemetery_bottom_row_layout_mobile_light_and_dark(
    mobile_page: Page,
) -> None:
    """Compact '3D' + 'Cementerio' sit side-by-side below MICROS on 390px mobile in both light & dark themes."""
    try:
        set_theme(mobile_page, "light")
        _assert_bottom_row_geometry(mobile_page, is_mobile=True, dark_mode=False)

        set_theme(mobile_page, "dark")
        _assert_bottom_row_geometry(mobile_page, is_mobile=True, dark_mode=True)
    finally:
        if _get_cemetery_mode(mobile_page):
            _set_cemetery_mode(mobile_page, False, close_popover=True)
        _set_lock_3d_pitch(mobile_page, True, close_popover=True)
        set_theme(mobile_page, "light")


# ===========================================================================
# 2. Exclusive Cemetery Mode Rendering, FilterPanel Counters & Clean Map
# ===========================================================================

def test_cemetery_exclusive_mode_counters_paused_filters_clean_map_and_maplibre_styling(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """Activating Cementerio updates FilterPanel counters, pauses active-only filters, keeps map clean & switches MapLibre borders/sprites."""
    truth = _load_cemetery_truth(fixture_catalog)
    assert truth.total_stations >= 31, f"Expected >= 31 eliminated stations in real dataset, got {truth.total_stations}"

    wait_for_maplibre_layers_ready(desktop_page)
    cur0, tot0 = read_filter_counts(desktop_page)
    assert cur0 == fixture_catalog.total_antenas and tot0 == fixture_catalog.total_antenas
    _wait_for_unclustered_stroke_color(desktop_page, "#FACC15")

    try:
        _set_cemetery_mode(desktop_page, True, close_popover=True)

        # 1. FilterPanel counter shows exact eliminated antennas count + unit + cemetery tooltip
        _wait_for_filter_summary(
            desktop_page,
            expected_current=truth.total_stations,
            expected_total=truth.total_stations,
            expected_unit="antenas eliminadas",
        )
        share_el = desktop_page.locator("#map-filter-antennas-summary .filter-count-share")
        expect(share_el).to_have_text("100%")
        share_title = share_el.get_attribute("title") or ""
        assert "del cementerio" in share_title.lower(), f"Unexpected share title: {share_title!r}"

        # 2. Active-only checkboxes & calendar trigger are paused/disabled
        nov_cb = desktop_page.locator("#filter-novedades-checkbox")
        nov_cal = desktop_page.locator("#filter-novedades-calendar-btn")
        unico_cb = desktop_page.locator("#filter-unico-declared-checkbox")
        rmr_cb = desktop_page.locator("#filter-rmr-declared-checkbox")
        expect(nov_cb).to_be_disabled()
        expect(nov_cal).to_be_disabled()
        expect(unico_cb).to_be_disabled()
        expect(rmr_cb).to_be_disabled()
        for disabled_sel in (".novedades-filter-row", ".unico-filter-row", ".rmr-filter-row"):
            row_loc = desktop_page.locator(disabled_sel).first
            expect(row_loc).to_have_class(re.compile(r"\bis-disabled\b"))
            expect(row_loc).to_have_attribute("title", "No aplicable en modo Cementerio")

        # 3. Clean map: zero extra floating cemetery banner pill on the map stage
        for forbidden_sel in (
            ".map-cemetery-banner",
            "#map-cemetery-banner",
            '[data-testid="cemetery-banner"]',
        ):
            expect(desktop_page.locator(forbidden_sel)).to_have_count(0)
        stage_text = normalize_ws(desktop_page.locator(".map-stage").inner_text())
        assert "Cementerio" not in stage_text, (
            f"Map stage must remain clean without a floating Cemetery banner pill when popover is closed; got: {stage_text!r}"
        )

        # 4. MapLibre single-op border switches to dark #0F172A & source features reflect strictly cemetery sites
        _wait_for_unclustered_stroke_color(desktop_page, "#0F172A")
        src = wait_for_maplibre_antenas_source_state(
            desktop_page,
            expected_total=truth.grouped_site_count,
            limit=100,
        )
        assert src["found"] is True
        assert src["totalFeatures"] == truth.grouped_site_count
        assert src["microFeatureCount"] == 0, f"Cemetery features must never be marked isMicro: {src}"
        assert src["cartelFeatureCount"] == 0, f"Cemetery features must never be marked isCartel5g: {src}"

        # Shared deleted site 2800240 (and any newer co-located deleted sites) uses dark-bordered multi-cemetery sprite
        shared_matches = [m for m in src["matches"] if m["isMultiOp"]]
        assert len(shared_matches) >= 1, f"Expected >= 1 multi-op cemetery site (incl. 2800240), got: {shared_matches}"
        assert all(str(m["iconKey"]).startswith("multi-cemetery:") for m in shared_matches), (
            f"Expected all multi-op cemetery sites to use multi-cemetery: icons, got: {shared_matches}"
        )
        shared_2800240 = [m for m in shared_matches if str(m["iconKey"]) == "multi-cemetery:movistar|digi"]
        assert len(shared_2800240) == 1, (
            f"Expected 1 multi-cemetery:movistar|digi site (2800240), got: {shared_matches}"
        )
        wait_for_maplibre_image(desktop_page, "multi-cemetery:movistar|digi")

        # 5. 'Mostrar bandas' in Cemetery mode renders normal macro bandcard: keys (zero bandcard-micro:)
        set_bands_on_map(desktop_page, True)
        try:
            wait_for_maplibre_layer_visibility(desktop_page, "macro_bands", "visible")
            src_bands = wait_for_maplibre_antenas_source_state(
                desktop_page,
                expected_total=truth.grouped_site_count,
                require_any_band_card=True,
                limit=100,
            )
            band_keys = [str(m["bandCardKey"]) for m in src_bands["matches"] if m["bandCardKey"]]
            assert len(band_keys) > 0
            assert all(k.startswith("bandcard:") for k in band_keys), (
                f"Expected macro bandcard: keys in Cemetery mode (never bandcard-micro:), got: {band_keys}"
            )
        finally:
            set_bands_on_map(desktop_page, False)

        # 6. Deactivating Cementerio restores active census, yellow borders, and re-enables active-only filters
        _set_cemetery_mode(desktop_page, False, close_popover=True)
        _wait_for_filter_summary(
            desktop_page,
            expected_current=fixture_catalog.total_antenas,
            expected_total=fixture_catalog.total_antenas,
            expected_unit="antenas",
        )
        _wait_for_unclustered_stroke_color(desktop_page, "#FACC15")
        expect(nov_cb).to_be_enabled()
        expect(nov_cal).to_be_enabled()
        expect(unico_cb).to_be_enabled()
        expect(rmr_cb).to_be_enabled()
    finally:
        set_bands_on_map(desktop_page, False)
        if _get_cemetery_mode(desktop_page):
            _set_cemetery_mode(desktop_page, False, close_popover=True)
            wait_for_filter_current_count(desktop_page, fixture_catalog.total_antenas)


# ===========================================================================
# 3. Compatible Filters, Reset Preserving Cemetery Mode & UNICO/RMR Pins Coexistence
# ===========================================================================

def test_cemetery_compatible_filters_code_search_reset_and_unico_rmr_pins_coexistence(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """Operator, province, RF band filters & code search work in Cemetery mode; reset keeps Cemetery active; UNICO/RMR pins coexist."""
    truth = _load_cemetery_truth(fixture_catalog)

    try:
        _set_cemetery_mode(desktop_page, True, close_popover=True)
        _wait_for_filter_summary(
            desktop_page,
            expected_current=truth.total_stations,
            expected_total=truth.total_stations,
            expected_unit="antenas eliminadas",
        )

        # 1. Per-operator facet counts match real eliminaciones.json
        for op_key, expected_cnt in truth.operator_counts.items():
            actual_cnt = read_operator_filter_count(desktop_page, op_key)
            assert actual_cnt == expected_cnt, (
                f"Cemetery operator {op_key!r} count mismatch: expected {expected_cnt}, got {actual_cnt}"
            )

        # 2. Operator filter: isolate DIGI -> singular "1 antena eliminada"
        isolate_operator_filter(desktop_page, "digi")
        _wait_for_filter_summary(
            desktop_page,
            expected_current=truth.operator_counts["digi"],
            expected_total=truth.total_stations,
            expected_unit="antena eliminada",
        )
        desktop_page.locator("#ops-select-all-btn").click()
        wait_for_filter_current_count(desktop_page, truth.total_stations)

        # 3. Province filter via RegionFilterModal: MADRID -> exact eliminated count
        region_btn = desktop_page.locator("#map-region-filter-btn")
        region_btn.click()
        region_modal = desktop_page.locator("#map-region-filter-modal")
        expect(region_modal).to_be_visible(timeout=5_000)
        madrid_option = region_modal.locator("label.region-modal-option").filter(
            has_text=re.compile(r"^\s*MADRID\b")
        ).first
        madrid_option.click()
        desktop_page.locator("#region-modal-close-btn").click()
        expect(region_modal).to_have_count(0, timeout=5_000)
        _wait_for_filter_summary(
            desktop_page,
            expected_current=truth.province_counts["MADRID"],
            expected_total=truth.total_stations,
            expected_unit="antenas eliminadas",
        )
        region_btn.click()
        expect(region_modal).to_be_visible(timeout=5_000)
        region_modal.locator("label.region-modal-option.is-master").click()
        desktop_page.locator("#region-modal-close-btn").click()
        expect(region_modal).to_have_count(0, timeout=5_000)
        wait_for_filter_current_count(desktop_page, truth.total_stations)

        # 4. RF bands filter: N78 -> exact eliminated count with N78
        expected_n78 = truth.band_counts["N78"]
        assert 0 < expected_n78 < truth.total_stations
        toggle_band_filter(desktop_page, "N78", expected_pressed=True)
        wait_for_filter_current_count(desktop_page, expected_n78)
        toggle_band_filter(desktop_page, "N78", expected_pressed=False)
        wait_for_filter_current_count(desktop_page, truth.total_stations)

        # 5. Antenna code search: '2800240' finds both deleted Movistar & DIGI entries
        code_input = desktop_page.locator("#map-code-search-input")
        code_input.fill("2800240")
        results = desktop_page.locator("#map-code-search-results")
        expect(results).to_be_visible(timeout=5_000)
        items = results.locator(".code-search-result-item")
        expect(items).to_have_count(2)
        results_text = results.inner_text()
        assert "Movistar" in results_text and "DIGI" in results_text, (
            f"Expected both Movistar and DIGI deleted 2800240 matches, got: {results_text!r}"
        )
        items.first.click()
        banner = desktop_page.locator("#map-code-highlight-banner")
        expect(banner).to_be_visible(timeout=5_000)
        expect(banner).to_contain_text("#2800240")
        assert _get_cemetery_mode(desktop_page) is True

        # 6. Reset filters (#map-reset-filters-btn) restores all eliminated antennas & KEEPS Cemetery active
        isolate_operator_filter(desktop_page, "vodafone")
        region_btn.click()
        expect(region_modal).to_be_visible(timeout=5_000)
        region_modal.locator("label.region-modal-option").filter(
            has_text=re.compile(r"^\s*MADRID\b")
        ).first.click()
        desktop_page.locator("#region-modal-close-btn").click()
        expect(region_modal).to_have_count(0, timeout=5_000)
        wait_for_filter_current_count(desktop_page, 0)

        reset_btn = desktop_page.locator("#map-reset-filters-btn")
        expect(reset_btn).to_have_class(re.compile(r"\bhas-active-filters\b"))
        reset_btn.click()
        expect(desktop_page.locator("#map-reset-filters-btn.has-active-filters")).to_have_count(0, timeout=5_000)
        expect(desktop_page.locator("#map-code-highlight-banner")).to_have_count(0, timeout=5_000)
        _wait_for_filter_summary(
            desktop_page,
            expected_current=truth.total_stations,
            expected_total=truth.total_stations,
            expected_unit="antenas eliminadas",
        )
        assert _get_cemetery_mode(desktop_page) is True, (
            "Resetting filters must keep Cemetery mode active (aria-checked='true')"
        )

        # 7. UNICO 5G & 5G RMR coordinate pins coexist alongside Cemetery antennas
        _set_layer_switch(desktop_page, "#map-unico-projects-option", True)
        _set_layer_switch(desktop_page, "#map-rmr-projects-option", True, close_popover=True)

        wait_for_maplibre_layer_visibility(desktop_page, "unico-projects-points", "visible")
        wait_for_maplibre_layer_visibility(desktop_page, "rmr-projects-points", "visible")
        unico_count = _wait_for_geojson_source_features(desktop_page, "unico-projects-source", min_features=1)
        rmr_count = _wait_for_geojson_source_features(desktop_page, "rmr-projects-source", min_features=1)
        assert unico_count > 0 and rmr_count > 0

        # Cemetery stations remain mounted simultaneously with UNICO & RMR project pins
        src_coexist = wait_for_maplibre_antenas_source_state(
            desktop_page,
            expected_total=truth.grouped_site_count,
            limit=50,
        )
        assert src_coexist["totalFeatures"] == truth.grouped_site_count
        layers_snap = inspect_maplibre_layers(desktop_page)
        assert layers_snap["layersById"]["unico-projects-points"]["visibility"] == "visible"
        assert layers_snap["layersById"]["rmr-projects-points"]["visibility"] == "visible"
        assert _get_cemetery_mode(desktop_page) is True
    finally:
        _set_layer_switch(desktop_page, "#map-unico-projects-option", False)
        _set_layer_switch(desktop_page, "#map-rmr-projects-option", False)
        if _get_cemetery_mode(desktop_page):
            _set_cemetery_mode(desktop_page, False, close_popover=True)
            wait_for_filter_current_count(desktop_page, fixture_catalog.total_antenas)
        else:
            close_layers_popover(desktop_page)


# ===========================================================================
# 4. Clicking Eliminated Antennas on the Map -> Full AntennaInfoCard & Deactivation
# ===========================================================================

def test_cemetery_click_shared_deleted_site_opens_full_card_and_deactivate_closes(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """Clicking shared deleted site 2800240 (Movistar + DIGI) opens full eliminated card without nearby active Orange, then deactivation closes it."""
    truth = _load_cemetery_truth(fixture_catalog)
    mov_id = "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800240"
    digi_id = "DS MOBILE NETWORKS, S.L. - 2800240"
    assert mov_id in truth.stations_by_id and digi_id in truth.stations_by_id
    site_lat = float(truth.stations_by_id[mov_id]["lat"])
    site_lon = float(truth.stations_by_id[mov_id]["lon"])
    expected_date = format_spanish_date_ddmmyyyy(truth.stations_by_id[mov_id]["fecha"])
    assert expected_date != "—"

    try:
        _set_cemetery_mode(desktop_page, True, close_popover=True)
        _wait_for_filter_summary(
            desktop_page,
            expected_current=truth.total_stations,
            expected_total=truth.total_stations,
            expected_unit="antenas eliminadas",
        )

        # Locate shared deleted site 2800240 via code search (flies camera to zoom 16), then click canvas marker
        locate_antenna_by_code(desktop_page, "2800240", operator_hint="Movistar")
        _click_rendered_map_station(
            desktop_page,
            lat=site_lat,
            lon=site_lon,
            target_layers=("antenas-unclustered-multi",),
        )

        card = get_card(desktop_page)
        expect(card).to_be_visible(timeout=8_000)

        # Strictly 2 operator sections (Movistar + DIGI) — active Orange MADR3820U (3.1m away) must NOT mix in!
        sections = card.get_by_test_id("operator-section")
        expect(sections).to_have_count(2)
        assert [sections.nth(i).get_attribute("data-operator") for i in range(2)] == [
            "movistar",
            "digi",
        ]

        # Zero false active badges across the entire eliminated card
        expect(card.get_by_test_id("micro-badge")).to_have_count(0)
        expect(card.get_by_test_id("cartel-5g-badge")).to_have_count(0)
        expect(card.get_by_test_id("unico-5g-badge")).to_have_count(0)
        expect(card.get_by_test_id("rmr-5g-badge")).to_have_count(0)

        # Verify both Movistar and DIGI sections in detail
        for op_key, station_id in (("movistar", mov_id), ("digi", digi_id)):
            sec = get_section(desktop_page, op_key)
            elim_badge = sec.get_by_test_id("eliminated-badge")
            expect(elim_badge).to_be_visible()
            expect(elim_badge).to_have_text("Eliminada")

            elim_date = sec.get_by_test_id("station-eliminated-date")
            expect(elim_date).to_be_visible()
            expect(elim_date).to_have_text(expected_date)

            code_link = sec.get_by_test_id("station-code-link")
            expect(code_link).to_have_count(1)
            expect(code_link).to_have_text("2800240")
            expect(code_link).to_have_attribute("target", "_blank")
            expect(code_link).to_have_attribute("rel", "noopener noreferrer")
            href = code_link.get_attribute("href") or ""
            assert "detalleEstacion.do" in href and "2800240" in href, f"Unexpected MINETUR href: {href!r}"

            # All frequency rows are deleted black pills (zero active rows)
            freq_rows = sec.get_by_test_id("frequency-row")
            expected_unique_freqs = {
                normalize_frequency_range(str(r.get("frecuencia") or ""))
                for r in truth.freq_rows_by_station_id[station_id]
                if r.get("frecuencia")
            }
            expect(freq_rows).to_have_count(len(expected_unique_freqs))
            expect(sec.locator('[data-testid="frequency-row"][data-status="active"]')).to_have_count(0)
            expect(sec.locator('[data-testid="frequency-row"][data-status="deleted"]')).to_have_count(
                len(expected_unique_freqs)
            )
            year_pills = sec.get_by_test_id("frequency-year-pill")
            for idx in range(len(expected_unique_freqs)):
                pill = year_pills.nth(idx)
                expect(pill).to_have_attribute("data-status", "deleted")
                pill_bg = get_computed_style_props(pill, ["backgroundColor"])["backgroundColor"]
                assert_black_pill_color(pill_bg, f"{op_key} deleted pill[{idx}]")

        # Expand Movistar multi-declaration deleted row (935.10 - 949.90 has 3 declarations -> +2)
        mov_sec = get_section(desktop_page, "movistar")
        mov_900_row = mov_sec.locator('[data-testid="frequency-row"][data-freq="935.10 - 949.90"]')
        expect(mov_900_row).to_be_visible()
        expect(mov_900_row.get_by_test_id("frequency-extra-badge")).to_have_text("+2")
        mov_900_row.click()
        expect(mov_900_row).to_have_attribute("aria-expanded", "true")

        mov_panel = mov_sec.get_by_test_id("frequency-detail-panel").first
        expect(mov_panel).to_be_visible()
        decl_pills = mov_panel.get_by_test_id("declaration-pill")
        expect(decl_pills).to_have_count(3)
        for i in range(3):
            expect(decl_pills.nth(i)).to_have_attribute("data-status", "deleted")
        for field_tid in (
            "detail-band-code",
            "detail-antenna-correspondence",
            "detail-first-seen",
            "detail-last-updated",
            "detail-last-seen",
        ):
            field_loc = mov_panel.get_by_test_id(field_tid)
            expect(field_loc).to_be_visible()
            assert normalize_ws(field_loc.inner_text()) != "", f"Empty {field_tid}"
        first_code = normalize_ws(mov_panel.get_by_test_id("detail-band-code").inner_text())
        unselected_pill = mov_panel.locator('[data-testid="declaration-pill"][aria-pressed="false"]').first
        expect(unselected_pill).to_be_visible()
        unselected_pill.click()
        second_code = normalize_ws(mov_panel.get_by_test_id("detail-band-code").inner_text())
        assert first_code != second_code, "Switching deleted declaration pill must update detail-band-code"

        # Expand DIGI deleted frequency row (1845.10 - 1855.10) & verify 5-field detail panel
        digi_sec = get_section(desktop_page, "digi")
        digi_b3_row = digi_sec.locator('[data-testid="frequency-row"][data-freq="1845.10 - 1855.10"]')
        digi_b3_row.scroll_into_view_if_needed()
        digi_b3_row.click()
        digi_panel = digi_sec.get_by_test_id("frequency-detail-panel").first
        expect(digi_panel).to_be_visible()
        expected_digi_code = normalize_band_code("M M -2503705")
        expect(digi_panel.get_by_test_id("detail-band-code")).to_have_text(expected_digi_code)
        expect(digi_panel.get_by_test_id("detail-antenna-correspondence")).to_have_text("2800240")
        expect(digi_panel.get_by_test_id("detail-last-seen")).to_have_text(expected_date)

        # AntenasMóviles.es block above first section
        ext_card = assert_antenasmoviles_card_above_first_section(card)
        beta_link = ext_card.get_by_test_id("action-antenasmoviles-beta")
        map_link = ext_card.get_by_test_id("action-antenasmoviles-map")
        expect(beta_link).to_be_visible()
        expect(beta_link).to_have_attribute("href", "https://beta.antenasmoviles.es/?sitio=2800240")
        expect(map_link).to_be_visible()
        am_lat, am_lon = parse_antenasmoviles_map_coords(map_link.get_attribute("href") or "")
        assert abs(am_lat - site_lat) < 1e-5 and abs(am_lon - site_lon) < 1e-5

        # Bottom action bar (RESALTAR, MAPA, Street View, Compartir)
        actions = card.get_by_test_id("antenna-card-actions")
        assert_actions_below_last_section(card, digi_sec, actions)
        expect(actions.get_by_test_id("action-resaltar")).to_contain_text("RESALTAR")
        expect(actions.get_by_test_id("action-google-maps")).to_contain_text("MAPA")
        expect(actions.get_by_test_id("action-street-view")).to_contain_text("Street View")
        share_btn = actions.get_by_test_id("action-share")
        expect(share_btn).to_contain_text("Compartir")

        # Clicking Compartir produces coordinate-only #/?lat=...&lon=... without gid/id/cementerio
        clear_clipboard_spy(desktop_page)
        share_btn.click()
        copied_url = read_clipboard_text(desktop_page)
        assert "#/?lat=" in copied_url and "&lon=" in copied_url, (
            f"Expected coordinate-only share URL '#/?lat=...&lon=...', got: {copied_url!r}"
        )
        params = parse_deeplink_params(copied_url)
        assert "lat" in params and "lon" in params, f"Missing lat/lon in share URL: {copied_url!r}"
        assert abs(float(params["lat"]) - site_lat) < 1e-5
        assert abs(float(params["lon"]) - site_lon) < 1e-5
        for forbidden_param in ("gid", "id", "cementerio"):
            assert forbidden_param not in params, (
                f"Eliminated share URL must NOT contain {forbidden_param!r}: {copied_url!r}"
            )

        # Deactivating #map-cemetery-option closes the eliminated card and restores the active census
        _set_cemetery_mode(desktop_page, False, close_popover=True)
        expect(card).to_have_count(0, timeout=5_000)
        _wait_for_filter_summary(
            desktop_page,
            expected_current=fixture_catalog.total_antenas,
            expected_total=fixture_catalog.total_antenas,
            expected_unit="antenas",
        )
    finally:
        close_station(desktop_page)
        if _get_cemetery_mode(desktop_page):
            _set_cemetery_mode(desktop_page, False, close_popover=True)
            wait_for_filter_current_count(desktop_page, fixture_catalog.total_antenas)


def test_cemetery_click_single_deleted_station_resaltar_and_deeplink_exit(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """Clicking single-op deleted Vodafone 150761 works via coord jump + canvas click, supports RESALTAR, preserves cemetery on coord hash, and exits on active deep-link."""
    truth = _load_cemetery_truth(fixture_catalog)
    vf_id = "VODAFONE ESPAÑA, S.A.U. - 150761"
    assert vf_id in truth.stations_by_id
    vf = truth.stations_by_id[vf_id]
    vf_lat, vf_lon = float(vf["lat"]), float(vf["lon"])
    vf_date = format_spanish_date_ddmmyyyy(vf["fecha"])

    try:
        _set_cemetery_mode(desktop_page, True, close_popover=True)
        wait_for_filter_current_count(desktop_page, truth.total_stations)

        # Navigate via real coordinate search jump and click single-operator circle marker
        _jump_to_coords_via_search(desktop_page, vf_lat, vf_lon)
        _click_rendered_map_station(
            desktop_page,
            lat=vf_lat,
            lon=vf_lon,
            target_layers=("antenas-unclustered",),
        )

        card = get_card(desktop_page)
        expect(card).to_be_visible(timeout=8_000)
        expect(card.get_by_test_id("operator-section")).to_have_count(1)
        vf_sec = get_section(desktop_page, "vodafone")
        expect(vf_sec.get_by_test_id("eliminated-badge")).to_have_text("Eliminada")
        expect(vf_sec.get_by_test_id("station-eliminated-date")).to_have_text(vf_date)
        expect(vf_sec.get_by_test_id("station-code-link")).to_have_text("150761")
        expect(card.get_by_test_id("micro-badge")).to_have_count(0)
        expect(card.get_by_test_id("cartel-5g-badge")).to_have_count(0)
        expect(vf_sec.locator('[data-testid="frequency-row"][data-status="deleted"]')).to_have_count(4)

        # Test permanent highlight (RESALTAR) toggle on eliminated card
        resaltar_btn = card.get_by_test_id("action-resaltar")
        resaltar_btn.scroll_into_view_if_needed()
        resaltar_btn.click()
        expect(resaltar_btn).to_have_attribute("aria-pressed", "true")
        expect(resaltar_btn).to_contain_text("QUITAR RESALTADO")
        expect(desktop_page.locator("#map-code-highlight-banner.is-permanent")).to_be_visible()
        resaltar_btn.click()
        expect(resaltar_btn).to_have_attribute("aria-pressed", "false")
        expect(desktop_page.locator("#map-code-highlight-banner")).to_have_count(0, timeout=4_000)
        close_station(desktop_page)

        # Coordinate-only share URL keeps Cemetery mode active
        open_station(desktop_page, f"#/?lat={vf_lat}&lon={vf_lon}", expect_card=False)
        assert _get_cemetery_mode(desktop_page) is True

        # Active antenna deep-link (#/?gid=...&id=...) automatically exits Cemetery mode & opens active card
        active_card = open_station(desktop_page, fixture_catalog.single_movistar)
        expect(active_card.get_by_test_id("eliminated-badge")).to_have_count(0)
        assert _get_cemetery_mode(desktop_page) is False
        _wait_for_filter_summary(
            desktop_page,
            expected_current=fixture_catalog.total_antenas,
            expected_total=fixture_catalog.total_antenas,
            expected_unit="antenas",
        )
    finally:
        close_station(desktop_page)
        if _get_cemetery_mode(desktop_page):
            _set_cemetery_mode(desktop_page, False, close_popover=True)
            wait_for_filter_current_count(desktop_page, fixture_catalog.total_antenas)


# ===========================================================================
# 5. Dark Mode + Mobile Eliminated Card Contrast, Empty Freqs & Active Exclusion
# ===========================================================================

def test_cemetery_dark_mode_mobile_eliminated_card_empty_freqs_and_active_exclusion(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    """Verify dark-mode mobile eliminated card contrast, zero-freq fallback copy & exclusion of stations present in active census."""
    active_reappeared_station = {
        "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 9900003",
        "gid": "9900003",
        "op": "movistar",
        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
        "lat": 40.4500,
        "lon": -3.6800,
        "dir": "CALLE ACTIVA 1",
        "mun": "MADRID",
        "prov": "MADRID",
        "concesiones": [{"ref": "M M -2400111", "freq": "852.00 - 862.00"}],
    }
    synthetic_eliminaciones = {
        "updatedAt": "2026-12-10T23:28:22Z",
        "scanId": "e2e-cemetery-synth",
        "previousScanAt": "2026-12-09T23:41:03Z",
        "isBaselineScan": False,
        "total": 4,
        "antenasEliminadas": 3,
        "frecuenciasEliminadas": 1,
        "eliminaciones": [
            # 1. Eliminated station WITH 1 historical frequency
            {
                "id": "del-ant:SYNTH-WITH-FREQ",
                "tipo": "antena",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "codigo": "9900001",
                "antennaId": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 9900001",
                "codigoBanda": "",
                "frecuencia": "",
                "ubicacion": "MADRID",
                "prov": "MADRID",
                "scannedAt": "2026-12-10T23:12:49Z",
                "fecha": "11/12/2026 00:12:49",
                "lat": 40.416775,
                "lon": -3.70379,
                "scanId": "e2e-cemetery-synth",
                "stillExistsInCensus": False,
            },
            {
                "id": "del-freq:SYNTH-WITH-FREQ:B3",
                "tipo": "frecuencia",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "codigo": "9900001",
                "antennaId": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 9900001",
                "codigoBanda": "M M -2409991",
                "frecuencia": "1805.10 - 1825.10 MHz",
                "ubicacion": "MADRID",
                "prov": "MADRID",
                "scannedAt": "2026-12-10T23:12:49Z",
                "fecha": "11/12/2026 00:12:49",
                "lat": 40.416775,
                "lon": -3.70379,
                "scanId": "e2e-cemetery-synth",
                "stillExistsInCensus": False,
            },
            # 2. Eliminated station WITHOUT any archived frequencies
            {
                "id": "del-ant:SYNTH-NO-FREQ",
                "tipo": "antena",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "codigo": "9900002",
                "antennaId": "ORANGE ESPAGNE, S.A.U. - 9900002",
                "codigoBanda": "",
                "frecuencia": "",
                "ubicacion": "TOLEDO",
                "prov": "TOLEDO",
                "scannedAt": "2026-12-08T23:12:49Z",
                "fecha": "09/12/2026 00:12:49",
                "lat": 39.862832,
                "lon": -4.027323,
                "scanId": "e2e-cemetery-synth",
                "stillExistsInCensus": False,
            },
            # 3. Stale deletion entry whose station exists in active antenas.json -> MUST be excluded
            {
                "id": f"del-ant:{active_reappeared_station['id']}",
                "tipo": "antena",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "codigo": "9900003",
                "antennaId": active_reappeared_station["id"],
                "codigoBanda": "",
                "frecuencia": "",
                "ubicacion": "MADRID",
                "prov": "MADRID",
                "scannedAt": "2026-12-01T23:12:49Z",
                "fecha": "02/12/2026 00:12:49",
                "lat": 40.4500,
                "lon": -3.6800,
                "scanId": "e2e-cemetery-synth",
                "stillExistsInCensus": False,
            },
        ],
    }
    elim_bytes = json.dumps(synthetic_eliminaciones, ensure_ascii=False).encode("utf-8")

    def _route_eliminaciones(route: Route) -> None:
        route.fulfill(
            status=200,
            content_type="application/json; charset=utf-8",
            body=elim_bytes,
        )

    page = fresh_context_factory(
        viewport={"width": 390, "height": 844},
        is_mobile=True,
        custom_routes=[
            make_synthetic_antenas_dataset_route(
                [active_reappeared_station],
                updated_at=fixture_catalog.antenas_updated_at,
            ),
            ("**/data/eliminaciones.json*", _route_eliminaciones),
        ],
    )
    set_theme(page, "dark")
    _set_cemetery_mode(page, True, close_popover=True)

    # Strictly 2 eliminated antennas (stale active-census station excluded!)
    open_filters_panel(page)
    _wait_for_filter_summary(
        page,
        expected_current=2,
        expected_total=2,
        expected_unit="antenas eliminadas",
    )
    close_filters_panel_mobile(page)

    # 1. Click eliminated station with 1 historical frequency on mobile dark mode
    locate_antenna_by_code(page, "9900001")
    _click_rendered_map_station(
        page,
        lat=40.416775,
        lon=-3.70379,
        target_layers=("antenas-unclustered",),
    )
    card = get_card(page)
    expect(card).to_be_visible(timeout=8_000)
    expect(card).to_have_attribute("data-mobile-fullscreen", "true")

    badge = card.get_by_test_id("eliminated-badge")
    expect(badge).to_be_visible()
    expect(badge).to_have_text("Eliminada")
    badge_styles = get_computed_style_props(badge, ["backgroundColor", "color", "borderTopColor"])
    bd_r, bd_g, bd_b, bd_a = parse_rgba(badge_styles["borderTopColor"])
    assert bd_a >= 0.35 and max(bd_r, bd_g, bd_b) >= 110, (
        f"Expected visible dark-mode border on eliminated-badge: {badge_styles}"
    )

    year_pill = card.get_by_test_id("frequency-year-pill").first
    expect(year_pill).to_have_attribute("data-status", "deleted")
    assert_dark_mode_black_pill_border(year_pill, "cemetery mobile dark deleted pill")
    assert_no_horizontal_overflow(page, card)
    close_station(page)

    # 2. Click eliminated station with ZERO historical frequencies -> empty fallback message
    locate_antenna_by_code(page, "9900002")
    _click_rendered_map_station(
        page,
        lat=39.862832,
        lon=-4.027323,
        target_layers=("antenas-unclustered",),
    )
    card2 = get_card(page)
    expect(card2).to_be_visible(timeout=8_000)
    expect(card2.get_by_test_id("eliminated-badge")).to_have_text("Eliminada")
    expect(card2.get_by_test_id("station-eliminated-date")).to_have_text("09/12/2026")
    expect(card2.get_by_test_id("frequency-row")).to_have_count(0)
    expect(card2.locator(".antenna-card-freq-empty")).to_have_text(
        "Sin frecuencias históricas registradas para esta antena eliminada."
    )
    assert_no_horizontal_overflow(page, card2)
    close_station(page)
