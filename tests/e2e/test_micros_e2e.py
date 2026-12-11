"""Comprehensive Opaque-Box Tiers 1-4 E2E Suite for Micros Small Cells (Feature F16).

Requirement-driven tests derived strictly from:
- ``.agents/teamwork/ORIGINAL_REQUEST.md`` (initial request + all 7 /grill-me decisions)
- ``.agents/teamwork/orchestrator_r1/PROJECT.md`` (§ Feature Inventory, § Interface Contracts #1-#5)
- ``.agents/teamwork/sub_orch_e2e/TEST_INFRA.md``

Each tier group (``test_micros_t1_*`` .. ``test_micros_t4_*``) is re-exported by
``test_tier1_features.py`` .. ``test_tier4_workflows.py`` so ``tests/e2e/run_e2e.py``
executes every test under its matching tier with zero duplicates and zero changes
to ``run_e2e.py``.
"""

from __future__ import annotations

import re
from typing import Any, Callable

from playwright.sync_api import Page, TimeoutError as PlaywrightTimeoutError, expect

from tests.e2e.fixtures import FixtureCatalog, deep_link_hash
from tests.e2e.helpers import (
    assert_micro_teal_color,
    assert_no_horizontal_overflow,
    close_layers_popover,
    close_station,
    extract_zoom_interpolate_stops,
    filter_excludes_prop_true,
    filter_requires_prop_eq,
    find_micro_map_layers,
    get_carteles_5g_mode,
    get_computed_style_props,
    get_micros_mode,
    get_section,
    isolate_operator_filter,
    locate_antenna_by_code,
    make_synthetic_antenas_dataset_route,
    open_filters_panel,
    open_layers_popover,
    open_station,
    parse_rgba,
    read_filter_counts,
    read_operator_filter_count,
    set_bands_on_map,
    set_carteles_5g_mode,
    set_micros_mode,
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
# Local Pure Helpers
# ---------------------------------------------------------------------------

_HEX_COLOR_RE = re.compile(r"^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$")


def _parse_style_color_rgb(raw_color: Any) -> tuple[int, int, int]:
    if not isinstance(raw_color, str):
        raise ValueError(f"Expected string CSS/MapLibre color, got {raw_color!r}")
    trimmed = raw_color.strip()
    m = _HEX_COLOR_RE.match(trimmed)
    if m:
        hex_part = m.group(1)
        if len(hex_part) == 3:
            hex_part = "".join(ch * 2 for ch in hex_part)
        return (
            int(hex_part[0:2], 16),
            int(hex_part[2:4], 16),
            int(hex_part[4:6], 16),
        )
    r, g, b, _a = parse_rgba(trimmed)
    return r, g, b


def _band_card_tokens(band_card_key: str) -> set[str]:
    """Split band card key like 'bandcard-micro:movistar:B3 1900' into uppercase band tokens."""
    if not band_card_key:
        return set()
    body = band_card_key
    for prefix in ("bandcard-micro:", "bandcard:"):
        if body.startswith(prefix):
            body = body[len(prefix):]
            break
    tokens: set[str] = set()
    for op_segment in body.split("|"):
        parts = op_segment.split(":", 1)
        codes_part = parts[1] if len(parts) == 2 else parts[0]
        codes_part = codes_part.split("~", 1)[0]
        for tok in codes_part.split():
            cleaned = tok.strip()
            if cleaned:
                tokens.add(cleaned.upper())
    return tokens


def _make_synthetic_station(
    *,
    gid: str,
    op: str,
    op_raw: str,
    lat: float,
    lon: float,
    concesiones: list[dict[str, str]] | None = None,
    include_concesiones_key: bool = True,
    dir_: str = "CALLE PRUEBA 1",
    mun: str = "MADRID",
    prov: str = "MADRID",
) -> dict[str, Any]:
    record: dict[str, Any] = {
        "id": f"{op_raw} - {gid}",
        "gid": gid,
        "op": op,
        "opRaw": op_raw,
        "lat": lat,
        "lon": lon,
        "dir": dir_,
        "mun": mun,
        "prov": prov,
    }
    if include_concesiones_key:
        record["concesiones"] = list(concesiones or [])
    return record


# ===========================================================================
# TIER 1 — Isolated Micros Feature Happy-Path Tests
# ===========================================================================

def test_micros_t1_layers_popover_control_layout_icons_keyboard_and_teal_palette(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """Layers popover renders #map-micros-control between Carteles 5G & Lock 3D with symmetrical icons, keyboard nav & teal palette."""
    _ = fixture_catalog
    open_layers_popover(desktop_page)

    control = desktop_page.locator("#map-micros-control")
    control.scroll_into_view_if_needed()
    expect(control).to_be_visible()
    expect(control).to_have_attribute("data-micros-mode", "show")

    heading = desktop_page.locator("#map-micros-heading")
    expect(heading).to_be_visible()
    expect(heading).to_contain_text("MICROS")

    # Verify strict DOM & vertical layout order: #map-carteles-5g-control < #map-micros-control < #map-lock-3d-option
    order_check = desktop_page.evaluate(
        """() => {
            const carteles = document.querySelector('#map-carteles-5g-control');
            const micros = document.querySelector('#map-micros-control');
            const lock3d = document.querySelector('#map-lock-3d-option');
            if (!carteles || !micros || !lock3d) return { ok: false };
            const domOrder =
                Boolean(carteles.compareDocumentPosition(micros) & Node.DOCUMENT_POSITION_FOLLOWING) &&
                Boolean(micros.compareDocumentPosition(lock3d) & Node.DOCUMENT_POSITION_FOLLOWING);
            const cRect = carteles.getBoundingClientRect();
            const mRect = micros.getBoundingClientRect();
            const lRect = lock3d.getBoundingClientRect();
            return {
                ok: domOrder && cRect.top < mRect.top && mRect.top < lRect.top,
                domOrder,
                tops: [cRect.top, mRect.top, lRect.top],
            };
        }"""
    )
    assert order_check["ok"], f"Expected Carteles 5G -> MICROS -> Lock 3D order, got: {order_check}"

    # Verify default radiogroup state: Mostrar selected, roving tabindex
    radiogroup = control.locator('[role="radiogroup"]')
    expect(radiogroup).to_have_count(1)
    btn_hide = desktop_page.locator("#map-micros-hide")
    btn_show = desktop_page.locator("#map-micros-show")
    btn_excl = desktop_page.locator("#map-micros-exclusive")
    expect(btn_hide).to_have_text("Ocultar")
    expect(btn_show).to_have_text("Mostrar")
    expect(btn_excl).to_have_text("Exclusivo")
    expect(btn_hide).to_have_attribute("aria-checked", "false")
    expect(btn_hide).to_have_attribute("tabindex", "-1")
    expect(btn_show).to_have_attribute("aria-checked", "true")
    expect(btn_show).to_have_attribute("tabindex", "0")
    expect(btn_excl).to_have_attribute("aria-checked", "false")
    expect(btn_excl).to_have_attribute("tabindex", "-1")

    # Verify symmetrical left & right SVG MicroCellIcon without scale(-1)
    svgs = heading.locator("svg")
    expect(svgs).to_have_count(2)
    svg_audit = svgs.evaluate_all(
        """(nodes) => nodes.map((svg) => {
            const rect = svg.getBoundingClientRect();
            const cs = window.getComputedStyle(svg);
            const rawAttr = svg.getAttribute('transform') || '';
            const innerTransforms = Array.from(svg.querySelectorAll('[transform]')).map(
                (el) => el.getAttribute('transform') || ''
            );
            const shapeCount = svg.querySelectorAll('path, circle, rect, ellipse, line, polyline, polygon').length;
            return {
                width: rect.width,
                height: rect.height,
                computedTransform: cs.transform,
                rawTransform: rawAttr,
                innerTransforms,
                shapeCount,
            };
        })"""
    )
    for idx, info in enumerate(svg_audit):
        assert info["width"] >= 16 and info["height"] >= 12, f"MicroCellIcon[{idx}] too small: {info}"
        assert info["shapeCount"] >= 3, f"MicroCellIcon[{idx}] lacks dome + wave shapes: {info}"
        assert "scale(-1" not in info["rawTransform"], f"MicroCellIcon[{idx}] must not use scale(-1): {info}"
        assert all("scale(-1" not in t for t in info["innerTransforms"]), (
            f"MicroCellIcon[{idx}] child must not use scale(-1): {info}"
        )
        assert not str(info["computedTransform"]).startswith("matrix(-1"), (
            f"MicroCellIcon[{idx}] must not horizontally mirror via matrix(-1,...): {info}"
        )

    # Verify keyboard navigation (ArrowRight -> Exclusive, Home -> Hide, End -> Exclusive, ArrowLeft -> Show)
    btn_show.focus()
    desktop_page.keyboard.press("ArrowRight")
    expect(control).to_have_attribute("data-micros-mode", "exclusive")
    expect(btn_excl).to_have_attribute("aria-checked", "true")
    expect(btn_excl).to_be_focused()

    # Verify dark teal (#0f766e family) light-mode color on Exclusivo selected button after CSS transition settles
    wait_for_element_transitions_settled(btn_excl)
    excl_color = get_computed_style_props(btn_excl, ["color"])["color"]
    assert_micro_teal_color(excl_color, dark_mode=False, context="#map-micros-exclusive light")

    desktop_page.keyboard.press("Home")
    expect(control).to_have_attribute("data-micros-mode", "hide")
    expect(btn_hide).to_have_attribute("aria-checked", "true")
    expect(btn_hide).to_be_focused()

    desktop_page.keyboard.press("End")
    expect(control).to_have_attribute("data-micros-mode", "exclusive")
    expect(btn_excl).to_have_attribute("aria-checked", "true")
    expect(btn_excl).to_be_focused()

    desktop_page.keyboard.press("ArrowLeft")
    expect(control).to_have_attribute("data-micros-mode", "show")
    expect(btn_show).to_have_attribute("aria-checked", "true")
    expect(btn_show).to_be_focused()

    close_layers_popover(desktop_page)


def test_micros_t1_visibility_modes_filter_counts_and_digi_exclusion(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """Ocultar / Mostrar / Exclusivo modes filter MapLibre source features & filter counters accurately (DIGI == 0)."""
    cur, tot = read_filter_counts(desktop_page)
    assert cur == fixture_catalog.total_antenas and tot == fixture_catalog.total_antenas

    # Exclusivo -> exact Micros count, DIGI == 0, every source feature has isMicro == True
    set_micros_mode(desktop_page, "exclusive", close_popover=True)
    wait_for_filter_current_count(desktop_page, fixture_catalog.micro_count)
    cur_ex, tot_ex = read_filter_counts(desktop_page)
    assert cur_ex == fixture_catalog.micro_count and tot_ex == fixture_catalog.total_antenas

    expected_op_counts = fixture_catalog.expected_operator_counts("show", "exclusive")
    assert expected_op_counts["digi"] == 0
    for op_key, expected_cnt in expected_op_counts.items():
        actual_cnt = read_operator_filter_count(desktop_page, op_key)
        assert actual_cnt == expected_cnt, (
            f"Operator {op_key!r} count in MICROS: Exclusivo mismatch: expected {expected_cnt}, got {actual_cnt}"
        )

    src_ex = wait_for_maplibre_antenas_source_state(
        desktop_page,
        min_features=1,
        expect_all_micro=True,
        limit=5,
    )
    assert src_ex["found"] is True
    assert src_ex["totalFeatures"] > 0
    assert src_ex["microFeatureCount"] == src_ex["totalFeatures"]
    assert src_ex["cartelFeatureCount"] == 0

    # Ocultar -> total - micros, zero Micros in source
    set_micros_mode(desktop_page, "hide", close_popover=True)
    expected_hide = fixture_catalog.total_antenas - fixture_catalog.micro_count
    wait_for_filter_current_count(desktop_page, expected_hide)
    src_hide = wait_for_maplibre_antenas_source_state(
        desktop_page,
        min_features=1,
        expect_zero_micro=True,
        limit=5,
    )
    assert src_hide["found"] is True and src_hide["microFeatureCount"] == 0

    # Mostrar -> full dataset restored
    set_micros_mode(desktop_page, "show", close_popover=True)
    wait_for_filter_current_count(desktop_page, fixture_catalog.total_antenas)


def test_micros_t1_info_card_micro_badge_on_single_empty_non_movistar_and_shared_micros(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """AntennaInfoCard displays teal 'Micro' badge on single, empty-concesiones, non-Movistar N78+B3/B7, and 2-op/3-op Micro sites."""
    # 1. Isolated single-op Micro with non-empty concesiones
    single = fixture_catalog.micro_single
    card = open_station(desktop_page, single)
    expect(card.get_by_test_id("operator-section")).to_have_count(1)
    badge = card.get_by_test_id("micro-badge")
    expect(badge).to_be_visible()
    expect(badge).to_have_text("Micro")
    expect(card.get_by_test_id("cartel-5g-badge")).to_have_count(0)
    assert_micro_teal_color(
        get_computed_style_props(badge, ["color"])["color"],
        dark_mode=False,
        context="micro-badge light",
    )

    # 2. Empty concesiones: [] Micro (1502140)
    empty_micro = fixture_catalog.micro_empty_concesiones
    card = open_station(desktop_page, empty_micro)
    expect(card.get_by_test_id("operator-section")).to_have_count(1)
    expect(card.get_by_test_id("micro-badge")).to_be_visible()
    expect(card.get_by_test_id("micro-badge")).to_have_text("Micro")
    expect(card.get_by_test_id("frequency-row")).to_have_count(0)

    # 3. Non-Movistar N78+B3 or N78+B7 -> Micro badge YES, Cartel 5G badge NO
    non_mov = fixture_catalog.micro_non_movistar_n78_b3_or_b7
    card = open_station(desktop_page, non_mov)
    expect(card.get_by_test_id("operator-section")).to_have_count(1)
    expect(card.get_by_test_id("micro-badge")).to_be_visible()
    expect(card.get_by_test_id("micro-badge")).to_have_text("Micro")
    expect(card.get_by_test_id("cartel-5g-badge")).to_have_count(0)

    # 4. 2-op Micro-Micro shared site -> BOTH sections display Micro badge
    shared2 = fixture_catalog.micro_shared_2op
    card = open_station(desktop_page, shared2)
    sections2 = card.get_by_test_id("operator-section")
    expect(sections2).to_have_count(2)
    assert [sections2.nth(i).get_attribute("data-operator") for i in range(2)] == shared2.operator_order
    for sec_exp in shared2.sections:
        sec_loc = get_section(desktop_page, sec_exp.operator_key)
        expect(sec_loc.get_by_test_id("micro-badge")).to_be_visible()
        expect(sec_loc.get_by_test_id("micro-badge")).to_have_text("Micro")
    expect(card.get_by_test_id("cartel-5g-badge")).to_have_count(0)

    # 5. 3-op Micro-Micro shared site -> ALL 3 sections display Micro badge
    shared3 = fixture_catalog.micro_shared_3op
    card = open_station(desktop_page, shared3)
    sections3 = card.get_by_test_id("operator-section")
    expect(sections3).to_have_count(3)
    assert [sections3.nth(i).get_attribute("data-operator") for i in range(3)] == shared3.operator_order
    for sec_exp in shared3.sections:
        sec_loc = get_section(desktop_page, sec_exp.operator_key)
        expect(sec_loc.get_by_test_id("micro-badge")).to_be_visible()
        expect(sec_loc.get_by_test_id("micro-badge")).to_have_text("Micro")
    expect(card.get_by_test_id("cartel-5g-badge")).to_have_count(0)


def test_micros_t1_info_card_no_micro_badge_on_macro_digi_and_cartel_5g(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """Macro, DIGI (even with B1+B3 / B3), and Movistar Carteles 5G must NEVER show [data-testid='micro-badge']."""
    # 1. Standard Macro
    card = open_station(desktop_page, fixture_catalog.single_movistar)
    expect(card.get_by_test_id("micro-badge")).to_have_count(0)

    # 2. DIGI station (B1+B3 or B3)
    card = open_station(desktop_page, fixture_catalog.digi_non_micro)
    expect(card.get_by_test_id("micro-badge")).to_have_count(0)
    expect(card.get_by_test_id("cartel-5g-badge")).to_have_count(0)

    # 3. Movistar Cartel 5G (N78+B3)
    card = open_station(desktop_page, fixture_catalog.cartel_5g_b3)
    expect(card.get_by_test_id("cartel-5g-badge")).to_be_visible()
    expect(card.get_by_test_id("micro-badge")).to_have_count(0)

    # 4. Movistar Cartel 5G (N78+B7)
    card = open_station(desktop_page, fixture_catalog.cartel_5g_b7)
    expect(card.get_by_test_id("cartel-5g-badge")).to_be_visible()
    expect(card.get_by_test_id("micro-badge")).to_have_count(0)


def test_micros_t1_maplibre_micro_layers_geometry_z_order_and_sprites(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """MapLibre mounts dedicated 0.5x black-bordered Micro layers & 0.6x Micro band-card layer strictly above Macros & Carteles 5G."""
    snapshot = wait_for_maplibre_layers_ready(desktop_page)
    assert snapshot["found"] is True
    layer_ids: list[str] = snapshot["layerIds"]
    layers = find_micro_map_layers(snapshot)

    for required_key in (
        "micro_single",
        "micro_multi",
        "micro_bands",
        "macro_single",
        "macro_multi",
        "cartel_5g",
        "macro_bands",
    ):
        assert layers[required_key] is not None, (
            f"Missing expected MapLibre layer {required_key!r}; present layers: {layer_ids}"
        )

    micro_single = layers["micro_single"]
    micro_multi = layers["micro_multi"]
    micro_bands = layers["micro_bands"]
    macro_single = layers["macro_single"]
    macro_multi = layers["macro_multi"]
    cartel_5g = layers["cartel_5g"]
    macro_bands = layers["macro_bands"]
    assert micro_single and micro_multi and micro_bands
    assert macro_single and macro_multi and cartel_5g and macro_bands

    # 1. Layer types & filter isolation (Macros exclude isMicro == true; Micros match isMicro == true)
    assert micro_single["type"] == "circle"
    assert micro_multi["type"] == "symbol"
    assert micro_bands["type"] == "symbol"
    for macro_key, macro_lyr in (
        ("macro_single", macro_single),
        ("macro_multi", macro_multi),
        ("macro_bands", macro_bands),
    ):
        assert filter_excludes_prop_true(macro_lyr.get("filter"), "isMicro"), (
            f"{macro_key} filter must explicitly exclude isMicro == true: {macro_lyr.get('filter')}"
        )
    for micro_key, micro_lyr in (
        ("micro_single", micro_single),
        ("micro_multi", micro_multi),
        ("micro_bands", micro_bands),
    ):
        assert filter_requires_prop_eq(micro_lyr.get("filter"), "isMicro", True), (
            f"{micro_key} filter must explicitly require isMicro == true: {micro_lyr.get('filter')}"
        )

    # 2. Micro single circle geometry: 0.5x outer radius of Macro, ~33% thick dark-black border (#0F172A)
    stroke_color = micro_single.get("paint", {}).get("circle-stroke-color")
    sr, sg, sb = _parse_style_color_rgb(stroke_color)
    assert sr < 35 and sg < 40 and sb < 60, f"Expected dark near-black Micro border (#0F172A), got {stroke_color!r}"

    micro_r_stops = extract_zoom_interpolate_stops(micro_single.get("paint", {}).get("circle-radius"))
    micro_w_stops = extract_zoom_interpolate_stops(micro_single.get("paint", {}).get("circle-stroke-width"))
    macro_r_stops = extract_zoom_interpolate_stops(macro_single.get("paint", {}).get("circle-radius"))
    macro_w_stops = extract_zoom_interpolate_stops(macro_single.get("paint", {}).get("circle-stroke-width"))
    shared_circle_zooms = sorted(set(micro_r_stops) & set(micro_w_stops) & set(macro_r_stops) & set(macro_w_stops))
    assert shared_circle_zooms, (
        f"Expected matching zoom stops between Micro and Macro circle layers: "
        f"micro_r={micro_r_stops}, micro_w={micro_w_stops}, macro_r={macro_r_stops}, macro_w={macro_w_stops}"
    )
    for z in shared_circle_zooms:
        mr = float(micro_r_stops[z])
        mw = float(micro_w_stops[z])
        macro_outer = float(macro_r_stops[z]) + float(macro_w_stops[z])
        micro_outer = mr + mw
        scale_ratio = micro_outer / macro_outer
        border_ratio = mw / micro_outer
        assert abs(scale_ratio - 0.625) < 0.03, (
            f"Zoom {z}: expected Micro outer radius ~0.625x Macro (0.5/0.8), got {scale_ratio:.4f} (micro={micro_outer}, macro={macro_outer})"
        )
        assert abs(border_ratio - (2.4375 / 7.35)) < 0.03, (
            f"Zoom {z}: expected Micro border ~33.2% (2.4375/7.35), got {border_ratio:.4f} (r={mr}, w={mw})"
        )

    # 3. Micro band-card layer icon-size is 0.75x Macro band-card layer icon-size (0.6 / 0.8)
    micro_band_stops = extract_zoom_interpolate_stops(micro_bands.get("layout", {}).get("icon-size"))
    macro_band_stops = extract_zoom_interpolate_stops(macro_bands.get("layout", {}).get("icon-size"))
    shared_band_zooms = sorted(set(micro_band_stops) & set(macro_band_stops))
    assert shared_band_zooms, (
        f"Expected matching zoom stops between Micro and Macro band-card layers: "
        f"micro={micro_band_stops}, macro={macro_band_stops}"
    )
    for z in shared_band_zooms:
        ratio = float(micro_band_stops[z]) / float(macro_band_stops[z])
        assert abs(ratio - 0.75) < 0.03, (
            f"Zoom {z}: expected Micro band card icon-size 0.75x Macro (0.6/0.8), got {ratio:.4f} "
            f"(micro={micro_band_stops[z]}, macro={macro_band_stops[z]})"
        )

    # 4. Z-order: Micro markers strictly ABOVE Macro & Cartel 5G; Micro band cards strictly ABOVE Macro band cards
    idx_macro_single = layer_ids.index(macro_single["id"])
    idx_macro_multi = layer_ids.index(macro_multi["id"])
    idx_cartel_5g = layer_ids.index(cartel_5g["id"])
    idx_micro_single = layer_ids.index(micro_single["id"])
    idx_micro_multi = layer_ids.index(micro_multi["id"])
    idx_macro_bands = layer_ids.index(macro_bands["id"])
    idx_micro_bands = layer_ids.index(micro_bands["id"])

    assert idx_macro_single < idx_cartel_5g < idx_micro_single, (
        f"Expected macro_single < cartel_5g < micro_single, got {(idx_macro_single, idx_cartel_5g, idx_micro_single)}"
    )
    assert idx_macro_multi < idx_cartel_5g < idx_micro_multi, (
        f"Expected macro_multi < cartel_5g < micro_multi, got {(idx_macro_multi, idx_cartel_5g, idx_micro_multi)}"
    )
    assert idx_macro_bands < idx_micro_bands, (
        f"Expected macro_bands < micro_bands, got {(idx_macro_bands, idx_micro_bands)}"
    )

    # 5. Multi-op Micro feature emits iconKey 'micro-multi:...' & bandCardKey 'bandcard-micro:...' (with bands ON) and registers sprites
    shared2 = fixture_catalog.micro_shared_2op
    set_bands_on_map(desktop_page, True)
    try:
        wait_for_maplibre_layer_visibility(desktop_page, "micro_bands", "visible")
        src = wait_for_maplibre_antenas_source_state(
            desktop_page,
            antenna_id=shared2.primary_id,
            require_band_card_for_id=shared2.primary_id,
        )
        assert src["found"] is True and len(src["matches"]) == 1, (
            f"Expected 1 source feature for {shared2.primary_id}: {src}"
        )
        feat = src["matches"][0]
        assert feat["isMicro"] is True
        assert feat["isMultiOp"] is True
        assert str(feat["iconKey"]).startswith("micro-multi:"), f"Expected micro-multi: iconKey, got {feat}"
        assert str(feat["bandCardKey"]).startswith("bandcard-micro:"), f"Expected bandcard-micro: key, got {feat}"

        open_station(desktop_page, shared2)
        wait_for_maplibre_image(desktop_page, str(feat["iconKey"]))
        wait_for_maplibre_image(desktop_page, str(feat["bandCardKey"]))
        close_station(desktop_page)
    finally:
        set_bands_on_map(desktop_page, False)


# ===========================================================================
# TIER 2 — Micros Boundary, Edge-Case & Negative Tests
# ===========================================================================

def test_micros_t2_1900_1920_mhz_and_b1_boundaries_via_route_mock(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    """Verify 1900-1920 MHz alone, +B3, +B20, straddling 1915-1925 MHz, and B1 lower bound 1920-1980 MHz."""
    op_raw = "TELEFONICA MOVILES ESPAÑA, S.A.U."
    stations = [
        _make_synthetic_station(
            gid="M1900ONLY",
            op="movistar",
            op_raw=op_raw,
            lat=40.4000,
            lon=-3.7000,
            concesiones=[{"ref": "MM-2400001", "freq": "1910.00 - 1915.00"}],
        ),
        _make_synthetic_station(
            gid="M1900B3",
            op="movistar",
            op_raw=op_raw,
            lat=40.4500,
            lon=-3.7000,
            concesiones=[
                {"ref": "MM-2400002", "freq": "1915.00 - 1920.00"},
                {"ref": "MM-2400003", "freq": "1805.10 - 1825.10"},
            ],
        ),
        _make_synthetic_station(
            gid="M1900B20",
            op="movistar",
            op_raw=op_raw,
            lat=40.5000,
            lon=-3.7000,
            concesiones=[
                {"ref": "MM-2400004", "freq": "1915.00 - 1920.00"},
                {"ref": "MM-2400005", "freq": "852.00 - 862.00"},
            ],
        ),
        _make_synthetic_station(
            gid="MSTRADDLE",
            op="movistar",
            op_raw=op_raw,
            lat=40.5500,
            lon=-3.7000,
            concesiones=[{"ref": "MM-2400006", "freq": "1915.00 - 1925.00"}],
        ),
        _make_synthetic_station(
            gid="MB1EXACT",
            op="movistar",
            op_raw=op_raw,
            lat=40.6000,
            lon=-3.7000,
            concesiones=[{"ref": "MM-2400007", "freq": "1920.00 - 1980.00"}],
        ),
    ]

    page = fresh_context_factory(
        is_mobile=False,
        custom_routes=[
            make_synthetic_antenas_dataset_route(stations, updated_at=fixture_catalog.antenas_updated_at)
        ],
    )
    wait_for_maplibre_layers_ready(page)
    cur, tot = read_filter_counts(page)
    assert cur == 5 and tot == 5

    # Enable bands on map so AntenasMap lazily computes bandCardKey for all 5 features
    id_only, id_b3, id_b20, id_straddle, id_b1 = (st["id"] for st in stations)
    set_bands_on_map(page, True)
    wait_for_maplibre_layer_visibility(page, "micro_bands", "visible")
    src = wait_for_maplibre_antenas_source_state(
        page,
        expected_total=5,
        require_band_card_for_id=id_only,
        limit=50,
    )
    by_id = {m["id"]: m for m in src["matches"]}
    assert set(by_id) == {id_only, id_b3, id_b20, id_straddle, id_b1}

    # 1. 1910-1915 alone -> Micro, band card shows '1900', NOT 'B1'
    assert by_id[id_only]["isMicro"] is True
    assert by_id[id_only]["bandCardKey"].startswith("bandcard-micro:")
    tok_only = _band_card_tokens(by_id[id_only]["bandCardKey"])
    assert "1900" in tok_only and "B1" not in tok_only, f"Unexpected tokens for 1910-1915: {by_id[id_only]}"

    # 2. 1915-1920 + B3 -> Micro, band card shows 'B3' & '1900', NOT 'B1'
    assert by_id[id_b3]["isMicro"] is True
    assert by_id[id_b3]["bandCardKey"].startswith("bandcard-micro:")
    tok_b3 = _band_card_tokens(by_id[id_b3]["bandCardKey"])
    assert "B3" in tok_b3 and "1900" in tok_b3 and "B1" not in tok_b3, f"Unexpected tokens for 1915-1920+B3: {by_id[id_b3]}"

    # 3. 1915-1920 + B20 -> NOT Micro, Macro band card (NOT bandcard-micro:)
    assert by_id[id_b20]["isMicro"] is False
    assert by_id[id_b20]["bandCardKey"].startswith("bandcard:")
    tok_b20 = _band_card_tokens(by_id[id_b20]["bandCardKey"])
    assert "B20" in tok_b20 and "B1" not in tok_b20

    # 4. Straddling 1915-1925 -> NOT Micro, NOT 'B1', NOT '1900'
    assert by_id[id_straddle]["isMicro"] is False
    assert not by_id[id_straddle]["bandCardKey"].startswith("bandcard-micro:")
    tok_straddle = _band_card_tokens(by_id[id_straddle]["bandCardKey"])
    assert "B1" not in tok_straddle and "1900" not in tok_straddle, (
        f"Straddling 1915-1925 leaked B1 or 1900 token: {by_id[id_straddle]}"
    )

    # 5. Exact B1 lower bound 1920-1980 -> Micro, band card shows 'B1', NOT '1900'
    assert by_id[id_b1]["isMicro"] is True
    assert by_id[id_b1]["bandCardKey"].startswith("bandcard-micro:")
    tok_b1 = _band_card_tokens(by_id[id_b1]["bandCardKey"])
    assert "B1" in tok_b1 and "1900" not in tok_b1, f"Unexpected tokens for 1920-1980: {by_id[id_b1]}"

    # Verify AntennaInfoCard micro-badge visibility on all 5 stations
    for gid, expect_micro in (
        ("M1900ONLY", True),
        ("M1900B3", True),
        ("M1900B20", False),
        ("MSTRADDLE", False),
        ("MB1EXACT", True),
    ):
        card = open_station(page, deep_link_hash(gid, f"{op_raw} - {gid}"))
        expect(card.get_by_test_id("micro-badge")).to_have_count(1 if expect_micro else 0)
        close_station(page)

    # MICROS: Exclusivo must select strictly the 3 Micros
    set_micros_mode(page, "exclusive", close_popover=True)
    wait_for_filter_current_count(page, 3)


def test_micros_t2_concesiones_empty_pending_and_digi_boundaries_via_route_mock(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    """Verify pending (concesiones omitted) -> NOT Micro, [] non-DIGI -> Micro (no card), [] DIGI -> NOT Micro, TELEAST DIGITAL -> Micro."""
    stations = [
        _make_synthetic_station(
            gid="PEND001",
            op="movistar",
            op_raw="TELEFONICA MOVILES ESPAÑA, S.A.U.",
            lat=40.4000,
            lon=-3.7000,
            include_concesiones_key=False,
        ),
        _make_synthetic_station(
            gid="EMPTYMOV",
            op="movistar",
            op_raw="TELEFONICA MOVILES ESPAÑA, S.A.U.",
            lat=40.4500,
            lon=-3.7000,
            concesiones=[],
        ),
        _make_synthetic_station(
            gid="EMPTYDIGI",
            op="digi",
            op_raw="DS MOBILE NETWORKS, S.L.",
            lat=40.5000,
            lon=-3.7000,
            concesiones=[],
        ),
        _make_synthetic_station(
            gid="TELEDIGB3",
            op="otros",
            op_raw="TELEAST DIGITAL, SL",
            lat=40.5500,
            lon=-3.7000,
            concesiones=[{"ref": "TD-2400001", "freq": "1805.10 - 1825.10"}],
        ),
    ]

    page = fresh_context_factory(
        is_mobile=False,
        custom_routes=[
            make_synthetic_antenas_dataset_route(stations, updated_at=fixture_catalog.antenas_updated_at)
        ],
    )
    wait_for_maplibre_layers_ready(page)
    cur, tot = read_filter_counts(page)
    assert cur == 4 and tot == 4

    pend_id, empty_mov_id, empty_digi_id, teledig_id = (st["id"] for st in stations)
    # Enable bands on map so TELEDIGB3 populates bandcard-micro: while concesiones: [] stays empty (non-vacuous)
    set_bands_on_map(page, True)
    wait_for_maplibre_layer_visibility(page, "micro_bands", "visible")
    src = wait_for_maplibre_antenas_source_state(
        page,
        expected_total=4,
        require_band_card_for_id=teledig_id,
        limit=50,
    )
    by_id = {m["id"]: m for m in src["matches"]}
    assert set(by_id) == {pend_id, empty_mov_id, empty_digi_id, teledig_id}
    assert by_id[pend_id]["isMicro"] is False and by_id[pend_id]["bandCardKey"] == ""
    assert by_id[empty_mov_id]["isMicro"] is True and by_id[empty_mov_id]["bandCardKey"] == ""
    assert by_id[empty_digi_id]["isMicro"] is False and by_id[empty_digi_id]["bandCardKey"] == ""
    assert by_id[teledig_id]["isMicro"] is True
    assert by_id[teledig_id]["bandCardKey"].startswith("bandcard-micro:"), (
        f"Expected TELEAST DIGITAL B3 Micro to emit bandcard-micro: key, got {by_id[teledig_id]}"
    )

    for st, expect_micro in (
        (stations[0], False),
        (stations[1], True),
        (stations[2], False),
        (stations[3], True),
    ):
        card = open_station(page, deep_link_hash(st["gid"], st["id"]))
        expect(card.get_by_test_id("micro-badge")).to_have_count(1 if expect_micro else 0)
        close_station(page)

    set_micros_mode(page, "exclusive", close_popover=True)
    wait_for_filter_current_count(page, 2)


def test_micros_t2_dynamic_upgrade_adding_b20_removes_micro_status(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    """When a Micro gains B20 dynamically, it loses Micro badge & moves from Micro layer to Macro layer."""
    op_raw = "ORANGE ESPAGNE, S.A.U."
    base_station = _make_synthetic_station(
        gid="UPGR001",
        op="orange",
        op_raw=op_raw,
        lat=40.4200,
        lon=-3.7000,
        concesiones=[{"ref": "OR-2400001", "freq": "1855.10 - 1879.90"}],
    )
    upgraded_station = _make_synthetic_station(
        gid="UPGR001",
        op="orange",
        op_raw=op_raw,
        lat=40.4200,
        lon=-3.7000,
        concesiones=[
            {"ref": "OR-2400001", "freq": "1855.10 - 1879.90"},
            {"ref": "OR-2600002", "freq": "832.00 - 842.00"},
        ],
    )

    # Before upgrade: classified dynamically as Micro
    page_before = fresh_context_factory(
        is_mobile=False,
        custom_routes=[
            make_synthetic_antenas_dataset_route([base_station], updated_at=fixture_catalog.antenas_updated_at)
        ],
    )
    wait_for_maplibre_layers_ready(page_before)
    set_bands_on_map(page_before, True)
    src_before = wait_for_maplibre_antenas_source_state(
        page_before,
        expected_total=1,
        antenna_id=base_station["id"],
        require_band_card_for_id=base_station["id"],
    )
    assert len(src_before["matches"]) == 1
    assert src_before["matches"][0]["isMicro"] is True
    assert src_before["matches"][0]["bandCardKey"].startswith("bandcard-micro:")
    card_before = open_station(page_before, deep_link_hash("UPGR001", base_station["id"]))
    expect(card_before.get_by_test_id("micro-badge")).to_be_visible()
    close_station(page_before)
    set_micros_mode(page_before, "exclusive", close_popover=True)
    wait_for_filter_current_count(page_before, 1)

    # After adding B20: automatically downgraded from Micro to Macro
    page_after = fresh_context_factory(
        is_mobile=False,
        custom_routes=[
            make_synthetic_antenas_dataset_route([upgraded_station], updated_at=fixture_catalog.antenas_updated_at)
        ],
    )
    wait_for_maplibre_layers_ready(page_after)
    set_bands_on_map(page_after, True)
    src_after = wait_for_maplibre_antenas_source_state(
        page_after,
        expected_total=1,
        antenna_id=upgraded_station["id"],
        require_band_card_for_id=upgraded_station["id"],
    )
    assert len(src_after["matches"]) == 1
    assert src_after["matches"][0]["isMicro"] is False
    assert src_after["matches"][0]["bandCardKey"].startswith("bandcard:")
    assert not src_after["matches"][0]["bandCardKey"].startswith("bandcard-micro:")
    card_after = open_station(page_after, deep_link_hash("UPGR001", upgraded_station["id"]))
    expect(card_after.get_by_test_id("micro-badge")).to_have_count(0)
    close_station(page_after)
    set_micros_mode(page_after, "exclusive", close_popover=True)
    wait_for_filter_current_count(page_after, 0)


def test_micros_t2_post_same_operator_fusion_prevents_false_micros(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    """Same-operator <18m partial stations (B3+B20 and B3+B7) fuse FIRST and are NOT misclassified as Micros."""
    stations = [
        # Pair A (Orange, 0 m): B3 + B20 -> fuses into Macro (B3+B20)
        _make_synthetic_station(
            gid="FUSEA1",
            op="orange",
            op_raw="ORANGE ESPAGNE, S.A.U.",
            lat=40.4200,
            lon=-3.7000,
            concesiones=[{"ref": "OR-2400101", "freq": "1855.10 - 1879.90"}],
        ),
        _make_synthetic_station(
            gid="FUSEA2",
            op="orange",
            op_raw="ORANGE ESPAGNE, S.A.U.",
            lat=40.4200,
            lon=-3.7000,
            concesiones=[{"ref": "OR-2400102", "freq": "832.00 - 842.00"}],
        ),
        # Pair B (Vodafone, ~4.5 m): B3 + B7 -> each alone is Micro, fused B3+B7 is NOT in 14 Micro sets!
        _make_synthetic_station(
            gid="FUSEB1",
            op="vodafone",
            op_raw="VODAFONE ESPAÑA, S.A.U.",
            lat=40.4800,
            lon=-3.7000,
            concesiones=[{"ref": "VF-2400201", "freq": "1825.10 - 1845.10"}],
        ),
        _make_synthetic_station(
            gid="FUSEB2",
            op="vodafone",
            op_raw="VODAFONE ESPAÑA, S.A.U.",
            lat=40.48004,
            lon=-3.7000,
            concesiones=[{"ref": "VF-2400202", "freq": "2640.00 - 2660.00"}],
        ),
        # Control isolated Micro (Movistar B3)
        _make_synthetic_station(
            gid="MCTRL1",
            op="movistar",
            op_raw="TELEFONICA MOVILES ESPAÑA, S.A.U.",
            lat=40.5400,
            lon=-3.7000,
            concesiones=[{"ref": "MV-2400301", "freq": "1805.10 - 1825.10"}],
        ),
    ]

    page = fresh_context_factory(
        is_mobile=False,
        custom_routes=[
            make_synthetic_antenas_dataset_route(stations, updated_at=fixture_catalog.antenas_updated_at)
        ],
    )
    wait_for_maplibre_layers_ready(page)

    # 5 raw stations -> 3 fused stations (Pair A fused, Pair B fused, MCTRL1 intact)
    cur, tot = read_filter_counts(page)
    assert cur == 3 and tot == 3, f"Expected 3 post-fusion stations, got cur={cur}, tot={tot}"
    src_fused = wait_for_maplibre_antenas_source_state(page, expected_total=3)
    assert src_fused["microFeatureCount"] == 1

    # Only MCTRL1 is classified as Micro
    set_micros_mode(page, "exclusive", close_popover=True)
    wait_for_filter_current_count(page, 1)
    set_micros_mode(page, "show", close_popover=True)
    wait_for_filter_current_count(page, 3)

    # Verify fused Pair A (B3+B20) shows both bands and NO Micro badge
    card_a = open_station(page, "#/?gid=FUSEA1")
    expect(card_a.get_by_test_id("micro-badge")).to_have_count(0)
    expect(get_section(page, "orange").get_by_test_id("frequency-row")).to_have_count(2)
    close_station(page)

    # Verify fused Pair B (B3+B7) shows both bands and NO Micro badge
    card_b = open_station(page, "#/?gid=FUSEB1")
    expect(card_b.get_by_test_id("micro-badge")).to_have_count(0)
    expect(get_section(page, "vodafone").get_by_test_id("frequency-row")).to_have_count(2)
    close_station(page)

    # Control Micro has Micro badge
    card_ctrl = open_station(page, "#/?gid=MCTRL1")
    expect(card_ctrl.get_by_test_id("micro-badge")).to_be_visible()
    close_station(page)


def test_micros_t2_real_4900019_micro_isolated_from_0m_4op_macro_site(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """Real-data 4900019: 'otros' B1-only Micro stays strictly separated at 0 m from the 4-op Macro site."""
    micro_card_exp = fixture_catalog.micro_colocated_macro_0m
    macro_card_exp = fixture_catalog.macro_4op_colocated_with_micro_0m

    # 1. Open 'otros' Micro -> strictly 1 section with Micro badge
    card_m = open_station(desktop_page, micro_card_exp)
    sections_m = card_m.get_by_test_id("operator-section")
    expect(sections_m).to_have_count(1)
    expect(sections_m.first).to_have_attribute("data-operator", "otros")
    expect(card_m.get_by_test_id("micro-badge")).to_be_visible()
    expect(card_m.get_by_test_id("micro-badge")).to_have_text("Micro")
    expect(card_m.get_by_test_id("cartel-5g-badge")).to_have_count(0)
    expect(get_section(desktop_page, "otros").get_by_test_id("operator-name")).to_contain_text(
        micro_card_exp.primary_section.op_raw
    )

    # 2. Open adjacent 0 m 4-op Macro site -> strictly 4 sections (no 'otros') and 0 Micro badges
    card_mac = open_station(desktop_page, macro_card_exp)
    sections_mac = card_mac.get_by_test_id("operator-section")
    expect(sections_mac).to_have_count(4)
    assert [sections_mac.nth(i).get_attribute("data-operator") for i in range(4)] == [
        "movistar",
        "digi",
        "orange",
        "vodafone",
    ]
    expect(card_mac.get_by_test_id("micro-badge")).to_have_count(0)
    close_station(desktop_page)

    # 3. MapLibre source has two separate features for 4900019: isolated Micro + 4-op Macro
    src_micro = wait_for_maplibre_antenas_source_state(desktop_page, antenna_id=micro_card_exp.primary_id)
    src_macro = wait_for_maplibre_antenas_source_state(desktop_page, antenna_id=macro_card_exp.primary_id)
    assert len(src_micro["matches"]) == 1 and src_micro["matches"][0]["isMicro"] is True
    assert src_micro["matches"][0]["isMultiOp"] is False
    assert len(src_macro["matches"]) == 1 and src_macro["matches"][0]["isMicro"] is False
    assert src_macro["matches"][0]["isMultiOp"] is True


def test_micros_t2_real_micro_excluded_from_unico_5g_and_gordoncillo_cascade(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """Real-data UNICO 5G exclusion: Micro 4400468 has NO UNICO badge; Gordoncillo CYLR1401A excluded -> CYLR0433A gets Fase 2."""
    # 1. Movistar Micro 4400468 near u5g-1518 -> Micro badge YES, UNICO/RMR badges NO
    card_44 = open_station(desktop_page, fixture_catalog.micro_near_unico)
    expect(card_44.get_by_test_id("micro-badge")).to_be_visible()
    expect(card_44.get_by_test_id("unico-5g-badge")).to_have_count(0)
    expect(card_44.get_by_test_id("rmr-5g-badge")).to_have_count(0)

    # 2. Orange Micro CYLR1401A (Gordoncillo) -> Micro badge YES, UNICO badge NO
    card_gord_micro = open_station(desktop_page, fixture_catalog.micro_gordoncillo_excluded)
    expect(card_gord_micro.get_by_test_id("micro-badge")).to_be_visible()
    expect(card_gord_micro.get_by_test_id("unico-5g-badge")).to_have_count(0)

    # 3. Orange Macro CYLR0433A (Gordoncillo cascade) -> Micro badge NO, UNICO Fase 2 badge YES
    cascade_exp = fixture_catalog.macro_gordoncillo_unico_cascade
    open_station(desktop_page, cascade_exp)
    ora_sec = get_section(desktop_page, "orange")
    expect(ora_sec.get_by_test_id("micro-badge")).to_have_count(0)
    unico_badge = ora_sec.get_by_test_id("unico-5g-badge")
    expect(unico_badge).to_be_visible()
    expect(unico_badge).to_contain_text(re.compile(r"UNICO\s*5G\s*·\s*FASE\s*2", re.IGNORECASE))


# ===========================================================================
# TIER 3 — Micros Cross-Feature Interactions (9-Cell Truth Table, Relaxation, Theme/Mobile, Band Cards)
# ===========================================================================

def test_micros_t3_full_9_cell_carteles_micros_truth_table(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """Verify exact filter counters across all 9 cells of (carteles5gMode x microsMode), including union Exclusive & double Hide."""
    modes = ("show", "hide", "exclusive")
    for c_mode in modes:
        for m_mode in modes:
            set_carteles_5g_mode(desktop_page, c_mode)
            set_micros_mode(desktop_page, m_mode)
            expected_cnt = fixture_catalog.expected_visible_count(c_mode, m_mode)
            wait_for_filter_current_count(desktop_page, expected_cnt)
            cur, tot = read_filter_counts(desktop_page)
            assert cur == expected_cnt and tot == fixture_catalog.total_antenas, (
                f"Cell (carteles={c_mode}, micros={m_mode}) expected {expected_cnt}/{fixture_catalog.total_antenas}, "
                f"got {cur}/{tot}"
            )
            if c_mode == "exclusive" and m_mode == "exclusive":
                # Union of Carteles 5G + Micros, zero Macros
                assert expected_cnt == fixture_catalog.cartel_count + fixture_catalog.micro_count
                src = wait_for_maplibre_antenas_source_state(
                    desktop_page,
                    min_features=1,
                    expect_union_small_cells=True,
                    limit=5,
                )
                assert src["cartelFeatureCount"] > 0 and src["microFeatureCount"] > 0
                assert src["cartelFeatureCount"] + src["microFeatureCount"] == src["totalFeatures"]
            elif c_mode == "hide" and m_mode == "hide":
                # Strictly Macros only
                assert expected_cnt == fixture_catalog.macro_count
                src = wait_for_maplibre_antenas_source_state(
                    desktop_page,
                    min_features=1,
                    expect_zero_small_cells=True,
                    limit=5,
                )
                assert src["cartelFeatureCount"] == 0 and src["microFeatureCount"] == 0

    close_layers_popover(desktop_page)


def test_micros_t3_auto_relaxation_across_deeplink_and_code_search(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """Verify cross-mode, minimal, and no-op auto-relaxation via both #/?gid=&id= deep-links and #map-code-search-input."""
    micro_exp = fixture_catalog.micro_single
    macro_exp = fixture_catalog.single_movistar
    cartel_exp = fixture_catalog.cartel_5g_b3

    def _dismiss_highlight_if_present() -> None:
        dismiss = desktop_page.locator("#map-code-highlight-dismiss-btn")
        if dismiss.count() > 0 and dismiss.first.is_visible():
            try:
                dismiss.first.click(timeout=2000)
            except PlaywrightTimeoutError:
                pass
            expect(desktop_page.locator("#map-code-highlight-banner")).to_have_count(0, timeout=4000)

    # Case A: Micro under (carteles=exclusive, micros=show) via deep-link -> relaxes carteles to 'show'
    set_carteles_5g_mode(desktop_page, "exclusive")
    set_micros_mode(desktop_page, "show", close_popover=True)
    card = open_station(desktop_page, micro_exp)
    expect(card.get_by_test_id("micro-badge")).to_be_visible()
    close_station(desktop_page)
    assert get_carteles_5g_mode(desktop_page) == "show"
    assert get_micros_mode(desktop_page) == "show"

    # Case B: Micro under (carteles=show, micros=hide) via code search -> relaxes micros to 'show'
    set_carteles_5g_mode(desktop_page, "show")
    set_micros_mode(desktop_page, "hide", close_popover=True)
    locate_antenna_by_code(desktop_page, micro_exp.primary_gid)
    assert get_carteles_5g_mode(desktop_page) == "show"
    assert get_micros_mode(desktop_page) == "show"
    _dismiss_highlight_if_present()

    # Case C: Micro under (carteles=hide, micros=hide) via deep-link -> MINIMAL relaxation (carteles stays 'hide'!)
    set_carteles_5g_mode(desktop_page, "hide")
    set_micros_mode(desktop_page, "hide", close_popover=True)
    card = open_station(desktop_page, micro_exp)
    expect(card.get_by_test_id("micro-badge")).to_be_visible()
    close_station(desktop_page)
    assert get_micros_mode(desktop_page) == "show"
    assert get_carteles_5g_mode(desktop_page) == "hide", (
        "Minimal relaxation must keep carteles5gMode='hide' when focusing a Micro under (hide, hide)"
    )

    # Case D: Micro under (carteles=exclusive, micros=exclusive) via code search -> NO-OP (already visible in union!)
    set_carteles_5g_mode(desktop_page, "exclusive")
    set_micros_mode(desktop_page, "exclusive", close_popover=True)
    locate_antenna_by_code(desktop_page, micro_exp.primary_gid)
    assert get_carteles_5g_mode(desktop_page) == "exclusive", (
        "Focusing a Micro in (exclusive, exclusive) union must NOT break carteles5gMode='exclusive'"
    )
    assert get_micros_mode(desktop_page) == "exclusive", (
        "Focusing a Micro in (exclusive, exclusive) union must NOT break microsMode='exclusive'"
    )
    _dismiss_highlight_if_present()

    # Case E: Macro under (carteles=show, micros=exclusive) via code search -> relaxes micros to 'show'
    set_carteles_5g_mode(desktop_page, "show")
    set_micros_mode(desktop_page, "exclusive", close_popover=True)
    locate_antenna_by_code(desktop_page, macro_exp.primary_gid)
    assert get_micros_mode(desktop_page) == "show"
    assert get_carteles_5g_mode(desktop_page) == "show"
    _dismiss_highlight_if_present()

    # Case F: Cartel 5G under (carteles=show, micros=exclusive) via deep-link -> cross-relaxes micros to 'show'
    set_carteles_5g_mode(desktop_page, "show")
    set_micros_mode(desktop_page, "exclusive", close_popover=True)
    card = open_station(desktop_page, cartel_exp)
    expect(card.get_by_test_id("cartel-5g-badge")).to_be_visible()
    close_station(desktop_page)
    assert get_micros_mode(desktop_page) == "show"
    assert get_carteles_5g_mode(desktop_page) == "show"


def test_micros_t3_dark_mode_and_mobile_375px_rendering(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    """Verify #map-micros-control, MicroCellIcon, Exclusivo button, and [data-testid='micro-badge'] in dark mode @ 375x812."""
    page = fresh_context_factory(viewport={"width": 375, "height": 812}, is_mobile=True)
    set_theme(page, "dark")
    assert page.evaluate("() => document.documentElement.getAttribute('data-theme')") == "dark"

    # 1. Layers popover in dark mode on 375px mobile
    popover = open_layers_popover(page)
    control = page.locator("#map-micros-control")
    control.scroll_into_view_if_needed()
    expect(control).to_be_visible()
    svgs = page.locator("#map-micros-heading svg")
    expect(svgs).to_have_count(2)
    for i in range(2):
        box = svgs.nth(i).bounding_box()
        assert box is not None and box["width"] >= 16 and box["height"] >= 12

    set_micros_mode(page, "exclusive")
    excl_btn = page.locator("#map-micros-exclusive")
    wait_for_element_transitions_settled(excl_btn)
    excl_color = get_computed_style_props(excl_btn, ["color"])["color"]
    assert_micro_teal_color(excl_color, dark_mode=True, context="#map-micros-exclusive dark")
    excl_box = excl_btn.bounding_box()
    assert excl_box is not None and excl_box["height"] >= 30, (
        f"Expected mobile/coarse touch target height >= 30px (32px spec), got {excl_box}"
    )
    assert_no_horizontal_overflow(page, popover)
    close_layers_popover(page)

    # 2. 3-op Micro-Micro AntennaInfoCard in dark mode on 375px mobile
    shared3 = fixture_catalog.micro_shared_3op
    card = open_station(page, shared3)
    expect(card).to_have_attribute("data-mobile-fullscreen", "true")
    expect(card.get_by_test_id("operator-section")).to_have_count(3)
    badges = card.get_by_test_id("micro-badge")
    expect(badges).to_have_count(3)
    for i in range(3):
        expect(badges.nth(i)).to_be_visible()
        badge_color = get_computed_style_props(badges.nth(i), ["color"])["color"]
        assert_micro_teal_color(badge_color, dark_mode=True, context=f"micro-badge[{i}] dark")
    assert_no_horizontal_overflow(page, card)


def test_micros_t3_band_cards_toggle_in_micros_exclusive_and_empty_concesiones(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """Band cards ON in MICROS: Exclusivo registers 'bandcard-micro:' sprite while concesiones: [] emits empty bandCardKey."""
    micro_with_bands = fixture_catalog.micro_single
    micro_empty = fixture_catalog.micro_empty_concesiones

    set_micros_mode(desktop_page, "exclusive", close_popover=True)
    wait_for_filter_current_count(desktop_page, fixture_catalog.micro_count)
    set_bands_on_map(desktop_page, True)
    try:
        micro_bands_layer = wait_for_maplibre_layer_visibility(desktop_page, "micro_bands", "visible")
        assert micro_bands_layer["visibility"] == "visible", (
            f"Expected micro_bands layer visible when showBandsOnMap=true, got {micro_bands_layer}"
        )

        # Wait web-first for bandCardKey to flush on micro_with_bands, then focus at zoom 16 for sprite resolution
        src_bands = wait_for_maplibre_antenas_source_state(
            desktop_page,
            expect_all_micro=True,
            antenna_id=micro_with_bands.primary_id,
            require_band_card_for_id=micro_with_bands.primary_id,
        )
        assert len(src_bands["matches"]) == 1
        band_key = str(src_bands["matches"][0]["bandCardKey"])
        assert band_key.startswith("bandcard-micro:"), f"Expected bandcard-micro: key, got {src_bands['matches'][0]}"

        open_station(desktop_page, micro_with_bands)
        wait_for_maplibre_image(desktop_page, band_key)
        close_station(desktop_page)

        # Empty concesiones: [] Micro (1502140) must NOT emit a band card
        src_empty = wait_for_maplibre_antenas_source_state(
            desktop_page,
            expect_all_micro=True,
            antenna_id=micro_empty.primary_id,
            require_band_card_for_id=micro_with_bands.primary_id,
        )
        assert len(src_empty["matches"]) == 1
        assert src_empty["matches"][0]["isMicro"] is True
        assert src_empty["matches"][0]["bandCardKey"] == "", (
            f"Empty concesiones Micro must emit empty bandCardKey, got {src_empty['matches'][0]}"
        )
    finally:
        set_bands_on_map(desktop_page, False)

    wait_for_maplibre_layer_visibility(desktop_page, "micro_bands", "none")


# ===========================================================================
# TIER 4 — Full End-to-End Micros User Journey
# ===========================================================================

def test_micros_t4_full_micros_analyst_workflow_filters_3op_union_search_and_reset(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """End-to-end journey: MICROS Exclusivo -> Movistar + N78 -> clear -> 3-op Micro card -> union Exclusive -> Macro code search -> Reset all."""
    # 1. Switch to MICROS: Exclusivo
    set_micros_mode(desktop_page, "exclusive", close_popover=True)
    wait_for_filter_current_count(desktop_page, fixture_catalog.micro_count)
    assert read_operator_filter_count(desktop_page, "digi") == 0

    # 2. Filter by Movistar
    mov_micro_expected = fixture_catalog.expected_operator_counts("show", "exclusive")["movistar"]
    isolate_operator_filter(desktop_page, "movistar")
    wait_for_filter_current_count(desktop_page, mov_micro_expected)

    # 3. Narrow further by N78 band (must exclude Movistar Carteles 5G!)
    mov_n78_micro_expected = fixture_catalog.expected_band_count(
        "N78",
        operator_key="movistar",
        carteles5g_mode="show",
        micros_mode="exclusive",
    )
    assert 0 < mov_n78_micro_expected < mov_micro_expected
    toggle_band_filter(desktop_page, "N78", expected_pressed=True)
    wait_for_filter_current_count(desktop_page, mov_n78_micro_expected)

    # 4. Clear band filter & restore all operators (MICROS: Exclusivo stays active)
    open_filters_panel(desktop_page)
    desktop_page.locator("#bands-select-all-btn").click()
    desktop_page.locator("#ops-select-all-btn").click()
    wait_for_filter_current_count(desktop_page, fixture_catalog.micro_count)

    # 5. Open 3-op Micro-Micro shared site & verify all 3 Micro badges + frequency rows
    shared3 = fixture_catalog.micro_shared_3op
    card = open_station(desktop_page, shared3)
    sections = card.get_by_test_id("operator-section")
    expect(sections).to_have_count(3)
    assert [sections.nth(i).get_attribute("data-operator") for i in range(3)] == shared3.operator_order
    for sec_exp in shared3.sections:
        sec_loc = get_section(desktop_page, sec_exp.operator_key)
        badge = sec_loc.get_by_test_id("micro-badge")
        expect(badge).to_be_visible()
        expect(badge).to_have_text("Micro")
        assert_micro_teal_color(
            get_computed_style_props(badge, ["color"])["color"],
            dark_mode=False,
            context=f"3-op Micro badge {sec_exp.operator_key}",
        )
        rows = sec_loc.get_by_test_id("frequency-row")
        expect(rows).to_have_count(len(sec_exp.frequency_rows))
        assert [rows.nth(i).get_attribute("data-freq") for i in range(len(sec_exp.frequency_rows))] == [
            r.normalized_freq for r in sec_exp.frequency_rows
        ]
    close_station(desktop_page)

    # 6. Combine with CARTELES 5G: Exclusivo -> exact union (Carteles 5G + Micros, 0 Macros)
    set_carteles_5g_mode(desktop_page, "exclusive", close_popover=True)
    union_expected = fixture_catalog.expected_visible_count("exclusive", "exclusive")
    assert union_expected == fixture_catalog.cartel_count + fixture_catalog.micro_count
    wait_for_filter_current_count(desktop_page, union_expected)

    # 7. Search a Macro by code -> verifies cross-category auto-relaxation of BOTH Exclusive modes
    macro_exp = fixture_catalog.single_movistar
    locate_antenna_by_code(desktop_page, macro_exp.primary_gid)
    wait_for_filter_current_count(desktop_page, fixture_catalog.total_antenas)
    assert get_carteles_5g_mode(desktop_page) == "show"
    assert get_micros_mode(desktop_page) == "show"

    # 8. Hide both small-cell classes, then Reset All Filters -> restores both modes & full census
    set_carteles_5g_mode(desktop_page, "hide")
    set_micros_mode(desktop_page, "hide", close_popover=True)
    wait_for_filter_current_count(desktop_page, fixture_catalog.macro_count)

    open_filters_panel(desktop_page)
    reset_btn = desktop_page.locator("#map-reset-filters-btn")
    expect(reset_btn).to_have_class(re.compile(r"\bhas-active-filters\b"))
    reset_btn.click()
    expect(desktop_page.locator("#map-reset-filters-btn.has-active-filters")).to_have_count(0, timeout=5000)
    wait_for_filter_current_count(desktop_page, fixture_catalog.total_antenas)
    assert get_carteles_5g_mode(desktop_page) == "show"
    assert get_micros_mode(desktop_page) == "show"
