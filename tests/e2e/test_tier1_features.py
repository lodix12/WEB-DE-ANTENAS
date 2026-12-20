"""Tier 1: Isolated Feature Happy-Path E2E Tests (72 tests: 6 per F1–F12).

Strictly opaque-box tests derived from ORIGINAL_REQUEST.md, the 4 attached
reference images, PROJECT.md § Feature Inventory (F1–F12), and PROJECT.md
§ Interface Contracts #4. All expected values are derived dynamically from
real ``data/*.json`` via ``fixture_catalog``.
"""

from __future__ import annotations

import re
from typing import Callable

from playwright.sync_api import Page, expect

from tests.e2e.fixtures import FixtureCatalog, deep_link_hash
from tests.e2e.helpers import (
    assert_actions_below_last_section,
    assert_amber_maps_color,
    assert_antenasmoviles_links_valid,
    assert_black_pill_color,
    assert_copy_coords_tight_left,
    assert_desktop_topbar_visible,
    assert_frequency_range_mint_styling,
    assert_hidden_vertical_scrollbars,
    assert_icon_only_copy_button,
    assert_inline_svg_logo,
    assert_mobile_topbar_hidden_and_content_top,
    assert_no_freq_chevrons,
    assert_no_horizontal_overflow,
    assert_no_section_separator_bar,
    assert_operator_color,
    assert_operator_header_scaled_50pct,
    assert_orange_square_logo,
    assert_yellow_rounded_freq_header,
    clear_clipboard_spy,
    close_filters_panel_mobile,
    get_card,
    get_computed_style_props,
    get_section,
    is_rmr_brown_color,
    is_unico_green_color,
    normalize_ws,
    open_filters_panel,
    open_station,
    parse_coords_from_url,
    parse_deeplink_params,
    parse_rgba,
    read_clipboard_text,
    relative_luminance,
    set_theme,
    toggle_view_mode,
)


# ===========================================================================
# F1 — Complete Removal of Old Card (6 tests)
# ===========================================================================

def test_t1_f1_no_legacy_station_drawer_dom(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    card = open_station(desktop_page, fixture_catalog.single_movistar)
    expect(card).to_be_visible()
    for legacy_sel in (
        ".station-drawer",
        "#drawer-close-btn",
        "#minetur-official-cta",
        ".station-bands-card",
    ):
        expect(desktop_page.locator(legacy_sel)).to_have_count(0)


def test_t1_f1_no_opraw_subtitle_on_major_mno(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.single_movistar
    sec = expected.primary_section
    card = open_station(desktop_page, expected)
    expect(card.locator(".drawer-legal-name")).to_have_count(0)
    expect(get_section(desktop_page, "movistar").get_by_test_id("operator-name")).to_have_text("TELEFÓNICA")
    card_text = card.inner_text()
    assert sec.op_raw not in card_text, f"Legacy opRaw {sec.op_raw!r} must not appear on major MNO card"


def test_t1_f1_no_commercial_band_chips_or_bloque_col(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    card = open_station(desktop_page, fixture_catalog.single_movistar)
    expect(desktop_page.locator(".station-band-chips")).to_have_count(0)
    expect(desktop_page.locator(".station-band-chip")).to_have_count(0)
    text = card.inner_text()
    for forbidden in ("Bloque", "Rango Asignado", "700 MHz", "3500 MHz"):
        assert forbidden not in text, f"Legacy label {forbidden!r} leaked into redesigned card"


def test_t1_f1_no_long_unico_rmr_text_cards(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    card = open_station(desktop_page, fixture_catalog.unico_fase1)
    expect(card.get_by_test_id("unico-5g-badge")).to_be_visible()
    for legacy_sel in ("#station-unico-card", "#station-rmr-card", ".station-unico-desc"):
        expect(desktop_page.locator(legacy_sel)).to_have_count(0)
    assert "prioridad N78/N28+" not in card.inner_text()


def test_t1_f1_no_colocation_100m_or_integrated_tabs(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    card = open_station(desktop_page, fixture_catalog.shared_3op_mov_digi_ora)
    for legacy_sel in (".colocation-section", ".integrated-operators-card", ".nearest-list"):
        expect(desktop_page.locator(legacy_sel)).to_have_count(0)
    text = card.inner_text()
    assert "Co-emplazamiento (< 100 m)" not in text
    assert "Operadores integrados" not in text


def test_t1_f1_no_osm_or_medir_links_anywhere(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    card = open_station(desktop_page, fixture_catalog.single_movistar)
    expect(card.locator('a[href*="openstreetmap.org"]')).to_have_count(0)
    expect(desktop_page.locator("#drawer-osm-link")).to_have_count(0)
    text = card.inner_text()
    assert "OpenStreetMap" not in text
    assert "Medir desde aquí" not in text


# ===========================================================================
# F2 — Universal Antenna Coverage (6 tests)
# ===========================================================================

def test_t1_f2_standard_macro_opens_via_deeplink(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.single_movistar
    card = open_station(desktop_page, expected)
    expect(card).to_have_attribute("role", "dialog")
    link = get_section(desktop_page, "movistar").get_by_test_id("station-code-link").first
    expect(link).to_have_text(expected.primary_gid)


def test_t1_f2_cartel_5g_opens_new_card(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.cartel_5g_b3
    sec = expected.primary_section
    card = open_station(desktop_page, expected)
    expect(card.get_by_test_id("cartel-5g-badge")).to_be_visible()
    rows = get_section(desktop_page, "movistar").get_by_test_id("frequency-row")
    expect(rows).to_have_count(len(sec.frequency_rows))
    actual_freqs = [
        rows.nth(i).get_attribute("data-freq") for i in range(len(sec.frequency_rows))
    ]
    assert actual_freqs == [r.normalized_freq for r in sec.frequency_rows]


def test_t1_f2_shared_site_opens_via_any_member_deeplink(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.shared_4op
    vf_sec = expected.section("vodafone")
    vf_hash = deep_link_hash(vf_sec.gid, vf_sec.antenna_id)
    card = open_station(desktop_page, vf_hash)
    sections = card.get_by_test_id("operator-section")
    expect(sections).to_have_count(4)
    ops = [sections.nth(i).get_attribute("data-operator") for i in range(4)]
    assert ops == ["movistar", "digi", "orange", "vodafone"]


def test_t1_f2_indoor_das_station_opens_new_card(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.extreme_das_plus62
    sec = expected.primary_section
    card = open_station(desktop_page, expected)
    orange_sec = get_section(desktop_page, "orange")
    expect(orange_sec.get_by_test_id("operator-name")).to_have_text("ORANGE")
    expect(orange_sec.get_by_test_id("station-code-link").first).to_have_text(sec.gid)
    expect(orange_sec.get_by_test_id("frequency-row")).to_have_count(len(sec.frequency_rows))


def test_t1_f2_cartel_5g_b7_opens_new_card(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.cartel_5g_b7
    sec = expected.primary_section
    card = open_station(desktop_page, expected)
    mov_sec = get_section(desktop_page, "movistar")
    expect(mov_sec.get_by_test_id("cartel-5g-badge")).to_be_visible()
    expect(mov_sec.get_by_test_id("cartel-5g-badge")).to_contain_text("Cartel 5G")
    expect(mov_sec.get_by_test_id("station-code-link").first).to_have_text(sec.gid)
    rows = mov_sec.get_by_test_id("frequency-row")
    expect(rows).to_have_count(len(sec.frequency_rows))
    assert [rows.nth(i).get_attribute("data-freq") for i in range(len(sec.frequency_rows))] == [
        r.normalized_freq for r in sec.frequency_rows
    ]


def test_t1_f2_novedades_route_link_opens_new_card_on_map(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    page = fresh_context_factory(is_mobile=False, initial_hash="#/novedades", wait_ready=False)
    links = page.locator('a[href*="gid="]')
    expect(links.first).to_be_visible(timeout=20_000)

    # Prefer clicking a link whose gid belongs to a live station in antenas.json
    chosen_idx = 0
    count = min(links.count(), 40)
    for idx in range(count):
        href = links.nth(idx).get_attribute("href") or ""
        params = parse_deeplink_params(href)
        if params.get("gid") in fixture_catalog.by_gid:
            chosen_idx = idx
            break

    links.nth(chosen_idx).click()
    card = get_card(page)
    expect(card).to_be_visible(timeout=30_000)
    expect(card.get_by_test_id("operator-section").first).to_be_visible()
    assert "#/" in page.url


# ===========================================================================
# F3 — Responsive Mobile Fullscreen & Desktop Panel (6 tests)
# ===========================================================================

def test_t1_f3_desktop_panel_right_docked_geometry(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    card = open_station(desktop_page, fixture_catalog.single_movistar)
    expect(card).to_have_attribute("data-mobile-fullscreen", "false")
    box = card.bounding_box()
    assert box is not None
    assert 340 <= box["width"] <= 500, f"Expected desktop side panel width ~420px, got {box}"
    right_edge = box["x"] + box["width"]
    assert abs(right_edge - 1280) <= 32, f"Expected right-docked desktop panel, got {box}"
    assert box["x"] > 740, f"Desktop panel should not cover left map workspace: {box}"


def test_t1_f3_mobile_fullscreen_geometry_and_zindex(mobile_page: Page, fixture_catalog: FixtureCatalog) -> None:
    card = open_station(mobile_page, fixture_catalog.single_movistar)
    expect(card).to_have_attribute("data-mobile-fullscreen", "true")
    box = card.bounding_box()
    assert box is not None
    assert box["x"] <= 2 and box["y"] <= 2, f"Mobile fullscreen must start at viewport origin: {box}"
    assert box["width"] >= 388 and box["height"] >= 840, f"Mobile fullscreen must span 390x844: {box}"
    z_index = int(card.evaluate("el => Number.parseInt(getComputedStyle(el).zIndex, 10) || 0"))
    assert z_index >= 90, f"Expected mobile fullscreen z-index >= 90, got {z_index}"
    assert_mobile_topbar_hidden_and_content_top(mobile_page, card)


def test_t1_f3_mobile_hides_topbar_and_scrolls_content_from_top(
    mobile_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(mobile_page, fixture_catalog.shared_4op)
    assert_mobile_topbar_hidden_and_content_top(mobile_page, card)
    # Scroll the deepest scrollable element inside the card (or the card itself) by >= 600px
    scrolled = card.evaluate(
        """el => {
            const candidates = [el, ...el.querySelectorAll('*')];
            for (const c of candidates) {
                if (c.scrollHeight > c.clientHeight + 200) {
                    const cs = getComputedStyle(c);
                    if (cs.overflowY === 'auto' || cs.overflowY === 'scroll') {
                        c.scrollTop = 650;
                        if (c.scrollTop >= 200) return c.scrollTop;
                    }
                }
            }
            el.scrollTop = 650;
            return el.scrollTop;
        }"""
    )
    assert scrolled >= 200, f"Expected card to scroll vertically on 4-op site, scrolled={scrolled}"
    expect(card.locator(".antenna-card-topbar")).not_to_be_visible()
    expect(mobile_page.get_by_test_id("antenna-card-close")).not_to_be_visible()
    jump_nav = card.get_by_test_id("antenna-card-operator-jump")
    expect(jump_nav).to_be_visible()
    jump_box = jump_nav.bounding_box()
    assert jump_box is not None and 0 <= jump_box["y"] <= 20, (
        f"Mobile operator quick-jump bar should stay pinned at top without topbar gap: {jump_box}"
    )


def test_t1_f3_close_button_closes_card_desktop(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    card = open_station(desktop_page, fixture_catalog.single_movistar)
    assert_desktop_topbar_visible(desktop_page, card)
    desktop_page.get_by_test_id("antenna-card-close").click()
    expect(card).to_have_count(0)


def test_t1_f3_close_card_mobile_without_topbar(mobile_page: Page, fixture_catalog: FixtureCatalog) -> None:
    card = open_station(mobile_page, fixture_catalog.single_movistar)
    assert_mobile_topbar_hidden_and_content_top(mobile_page, card)
    mobile_page.keyboard.press("Escape")
    expect(card).to_have_count(0)
    expect(mobile_page.locator("#mobile-open-filters-btn")).to_be_visible()


def test_t1_f3_card_dialog_aria_contract(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    card = open_station(desktop_page, fixture_catalog.single_movistar)
    expect(card).to_have_attribute("role", "dialog")
    expect(card).to_have_attribute("aria-label", "Información de la antena")
    assert_desktop_topbar_visible(desktop_page, card)
    close_btn = desktop_page.get_by_test_id("antenna-card-close")
    expect(close_btn).to_have_attribute("id", "antenna-card-close-btn")
    expect(close_btn).to_have_attribute("aria-label", "Cerrar ficha de antena")


# ===========================================================================
# F4 — Operator Header, Brand Logos & Cartel 5G Badge (6 tests)
# ===========================================================================

def test_t1_f4_telefonica_name_logo_and_blue_brand(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    open_station(desktop_page, fixture_catalog.single_movistar)
    sec = get_section(desktop_page, "movistar")
    name = sec.get_by_test_id("operator-name")
    expect(name).to_have_text("TELEFÓNICA")
    color = get_computed_style_props(name, ["color"])["color"]
    assert_operator_color(color, "movistar", "operator-name")
    assert_inline_svg_logo(sec)
    assert_operator_header_scaled_50pct(sec, "movistar")


def test_t1_f4_orange_name_logo_and_orange_brand(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    open_station(desktop_page, fixture_catalog.single_orange)
    sec = get_section(desktop_page, "orange")
    name = sec.get_by_test_id("operator-name")
    expect(name).to_have_text("ORANGE")
    color = get_computed_style_props(name, ["color"])["color"]
    assert_operator_color(color, "orange", "operator-name")
    assert_inline_svg_logo(sec)
    assert_orange_square_logo(sec)
    assert_operator_header_scaled_50pct(sec, "orange")


def test_t1_f4_vodafone_name_logo_and_red_brand(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    open_station(desktop_page, fixture_catalog.single_vodafone)
    sec = get_section(desktop_page, "vodafone")
    name = sec.get_by_test_id("operator-name")
    expect(name).to_have_text("VODAFONE")
    color = get_computed_style_props(name, ["color"])["color"]
    assert_operator_color(color, "vodafone", "operator-name")
    assert_inline_svg_logo(sec)
    assert_operator_header_scaled_50pct(sec, "vodafone")


def test_t1_f4_digi_name_logo_and_purple_brand(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    open_station(desktop_page, fixture_catalog.single_digi)
    sec = get_section(desktop_page, "digi")
    name = sec.get_by_test_id("operator-name")
    expect(name).to_have_text("DIGI")
    color = get_computed_style_props(name, ["color"])["color"]
    assert_operator_color(color, "digi", "operator-name")
    assert_inline_svg_logo(sec)
    assert_operator_header_scaled_50pct(sec, "digi")


def test_t1_f4_otros_shows_opraw_and_generic_icon(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.single_otros
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "otros")
    name = sec.get_by_test_id("operator-name")
    expect(name).to_contain_text(expected.primary_section.op_raw)
    assert_inline_svg_logo(sec)
    assert_operator_header_scaled_50pct(sec, "otros")


def test_t1_f4_cartel_5g_badge_present_only_on_cartel(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    card_cartel = open_station(desktop_page, fixture_catalog.cartel_5g_b3)
    badge = card_cartel.get_by_test_id("cartel-5g-badge")
    expect(badge).to_be_visible()
    expect(badge).to_contain_text("Cartel 5G")

    card_macro = open_station(desktop_page, fixture_catalog.single_movistar)
    expect(card_macro.get_by_test_id("cartel-5g-badge")).to_have_count(0)


# ===========================================================================
# F5 — Compact UNICO 5G & 5G RMR Right Badge (6 tests)
# ===========================================================================

def test_t1_f5_unico_fase1_badge_text_and_green_styling(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.unico_fase1
    sec_exp = expected.primary_section
    card = open_station(desktop_page, expected)
    badge = card.get_by_test_id("unico-5g-badge")
    expect(badge).to_be_visible()
    text = normalize_ws(badge.inner_text())
    assert re.search(r"UNICO\s*5G.*FASE\s*1", text, re.IGNORECASE), f"Unexpected UNICO F1 badge text: {text!r}"
    assert sec_exp.unico_distance_text is not None
    assert f"Distancia {sec_exp.unico_distance_text}" in text, f"Expected distance in {text!r}"
    styles = get_computed_style_props(badge, ["color", "borderTopColor"])
    assert is_unico_green_color(styles["borderTopColor"]) or is_unico_green_color(styles["color"]), (
        f"Expected UNICO 5G green border or text color, got {styles}"
    )


def test_t1_f5_unico_fase2_badge_text_and_distance(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.unico_fase2
    sec_exp = expected.primary_section
    card = open_station(desktop_page, expected)
    badge = card.get_by_test_id("unico-5g-badge")
    expect(badge).to_be_visible()
    text = normalize_ws(badge.inner_text())
    assert re.search(r"UNICO\s*5G.*FASE\s*2", text, re.IGNORECASE), f"Unexpected UNICO F2 badge text: {text!r}"
    assert sec_exp.unico_distance_text is not None
    assert f"Distancia {sec_exp.unico_distance_text}" in text, f"Expected distance in {text!r}"
    expect(card.get_by_test_id("rmr-5g-badge")).to_have_count(0)


def test_t1_f5_rmr_badge_text_and_brown_styling(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.rmr_meters
    sec_exp = expected.primary_section
    card = open_station(desktop_page, expected)
    badge = card.get_by_test_id("rmr-5g-badge")
    expect(badge).to_be_visible()
    text = normalize_ws(badge.inner_text())
    assert re.search(r"5G\s+REDES\s+MUY\s+RURALES", text, re.IGNORECASE), f"Unexpected RMR badge text: {text!r}"
    assert sec_exp.rmr_distance_text is not None
    assert f"Distancia {sec_exp.rmr_distance_text}" in text, f"Expected distance in {text!r}"
    expect(card.get_by_test_id("unico-5g-badge")).to_have_count(0)
    styles = get_computed_style_props(badge, ["color", "borderTopColor"])
    assert is_rmr_brown_color(styles["borderTopColor"]) or is_rmr_brown_color(styles["color"]), (
        f"Expected 5G RMR warm brown/amber border or text color, got {styles}"
    )


def test_t1_f5_badge_positioned_top_right_of_operator_header(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.unico_fase1
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, expected.primary_section.operator_key)
    name_box = sec.get_by_test_id("operator-name").bounding_box()
    badge_box = sec.get_by_test_id("unico-5g-badge").bounding_box()
    assert name_box is not None and badge_box is not None
    assert badge_box["x"] > name_box["x"], f"Badge should be to the right of operator name: {name_box} vs {badge_box}"
    assert abs(badge_box["y"] - name_box["y"]) < 50, f"Badge should align in top header row: {name_box} vs {badge_box}"


def test_t1_f5_non_subsidized_station_renders_no_unico_or_rmr_badge(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(desktop_page, fixture_catalog.single_movistar)
    expect(card.get_by_test_id("unico-5g-badge")).to_have_count(0)
    expect(card.get_by_test_id("rmr-5g-badge")).to_have_count(0)


def test_t1_f5_unico_badge_scoped_to_matched_operator_on_shared_site(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.unico_fase1_shared_movistar
    open_station(desktop_page, expected)
    for sec_exp in expected.sections:
        sec = get_section(desktop_page, sec_exp.operator_key)
        if sec_exp.unico_fase is not None:
            badge = sec.get_by_test_id("unico-5g-badge")
            expect(badge).to_be_visible()
            text = normalize_ws(badge.inner_text())
            assert f"FASE {sec_exp.unico_fase}" in text.upper()
            assert sec_exp.unico_distance_text is not None
            assert f"Distancia {sec_exp.unico_distance_text}" in text
        else:
            expect(sec.get_by_test_id("unico-5g-badge")).to_have_count(0)


# ===========================================================================
# F6 — Metadata Block & MINETUR Links (6 tests)
# ===========================================================================

def test_t1_f6_address_format_calle_municipio_provincia(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.single_movistar
    sec_exp = expected.primary_section
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    expect(sec).to_contain_text("Dirección:")
    expect(sec.get_by_test_id("station-address")).to_contain_text(sec_exp.formatted_address)


def test_t1_f6_coords_format_6_decimals_wgs84(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.single_movistar
    sec_exp = expected.primary_section
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    expect(sec).to_contain_text("Coordenadas:")
    expect(sec.get_by_test_id("station-coords")).to_contain_text(sec_exp.formatted_coords)


def test_t1_f6_copy_coords_button_copies_exact_wgs84(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.single_movistar
    sec_exp = expected.primary_section
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    copy_btn = sec.get_by_test_id("copy-coords-btn")
    assert_copy_coords_tight_left(sec)
    expect(copy_btn).to_have_attribute("aria-label", "Copiar coordenadas")
    clear_clipboard_spy(desktop_page)
    copy_btn.click()
    copied = read_clipboard_text(desktop_page)
    assert copied.strip() == sec_exp.formatted_coords, f"Expected {sec_exp.formatted_coords!r}, got {copied!r}"


def test_t1_f6_single_antenna_code_minetur_link(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.single_movistar
    sec_exp = expected.primary_section
    gid, expected_href = sec_exp.antenna_codes[0]
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    expect(sec).to_contain_text("Código de Antena:")
    links = sec.get_by_test_id("station-code-link")
    expect(links).to_have_count(1)
    link = links.first
    expect(link).to_have_text(gid)
    expect(link).to_have_attribute("href", expected_href)
    expect(link).to_have_attribute("target", "_blank")
    rel = (link.get_attribute("rel") or "").lower()
    assert "noopener" in rel and "noreferrer" in rel, f"Expected rel noopener noreferrer, got {rel!r}"
    copy_code_btns = sec.get_by_test_id("copy-code-btn")
    expect(copy_code_btns).to_have_count(1)
    assert_icon_only_copy_button(copy_code_btns.first, "single station copy-code-btn")
    expect(copy_code_btns.first).to_have_attribute("data-code", gid)
    clear_clipboard_spy(desktop_page)
    copy_code_btns.first.click()
    assert read_clipboard_text(desktop_page).strip() == gid


def test_t1_f6_merged_antenna_codes_all_minetur_links(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.merged_2gid_vodafone
    sec_exp = expected.primary_section
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "vodafone")
    links = sec.get_by_test_id("station-code-link")
    copy_btns = sec.get_by_test_id("copy-code-btn")
    expect(links).to_have_count(len(sec_exp.antenna_codes))
    expect(copy_btns).to_have_count(len(sec_exp.antenna_codes))
    for idx, (gid, expected_href) in enumerate(sec_exp.antenna_codes):
        link = links.nth(idx)
        expect(link).to_have_text(gid)
        expect(link).to_have_attribute("href", expected_href)
        expect(link).to_have_attribute("target", "_blank")
        btn = copy_btns.nth(idx)
        assert_icon_only_copy_button(btn, f"merged copy-code-btn[{idx}]")
        expect(btn).to_have_attribute("data-code", gid)
        clear_clipboard_spy(desktop_page)
        btn.click()
        assert read_clipboard_text(desktop_page).strip() == gid


def test_t1_f6_metadata_vertical_order_matches_sketch(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    open_station(desktop_page, fixture_catalog.single_movistar)
    sec = get_section(desktop_page, "movistar")
    addr_box = sec.get_by_test_id("station-address").bounding_box()
    coords_box = sec.get_by_test_id("station-coords").bounding_box()
    codes_box = sec.get_by_test_id("station-codes").bounding_box()
    table_box = sec.get_by_test_id("frequency-table").bounding_box()
    assert all(b is not None for b in (addr_box, coords_box, codes_box, table_box))
    assert addr_box["y"] < coords_box["y"] < codes_box["y"] < table_box["y"], (  # type: ignore[index]
        f"Expected top-to-bottom sketch order address < coords < codes < table: "
        f"{addr_box}, {coords_box}, {codes_box}, {table_box}"
    )


# ===========================================================================
# F7 — Code Year Extraction & Normalization (6 tests)
# ===========================================================================

def test_t1_f7_year_extraction_2004_and_2025(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.single_movistar
    sec_exp = expected.primary_section
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")

    row_oldest = sec_exp.frequency_rows[0]
    row_newest = next(r for r in sec_exp.frequency_rows if r.oldest_year in (2025, 2026))
    pill_oldest = sec.locator(
        f'[data-testid="frequency-row"][data-freq="{row_oldest.normalized_freq}"] [data-testid="frequency-year-pill"]'
    )
    pill_newest = sec.locator(
        f'[data-testid="frequency-row"][data-freq="{row_newest.normalized_freq}"] [data-testid="frequency-year-pill"]'
    )
    expect(pill_oldest).to_contain_text(str(row_oldest.oldest_year))
    expect(pill_newest).to_contain_text(str(row_newest.oldest_year))


def test_t1_f7_band_code_internal_spaces_stripped(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.single_movistar
    sec_exp = expected.primary_section
    space_row = next(
        r for r in sec_exp.frequency_rows if r.extra_count == 0 and " " in r.declarations[0].raw_code
    )
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    sec.locator(f'[data-testid="frequency-row"][data-freq="{space_row.normalized_freq}"]').click()
    code_el = sec.get_by_test_id("detail-band-code")
    expect(code_el).to_have_text(space_row.declarations[0].code)
    assert " " not in code_el.inner_text()


def test_t1_f7_sub6_frequency_clean_range_no_mhz_suffix(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.single_movistar
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    vals = sec.get_by_test_id("frequency-range-value")
    count = vals.count()
    assert count == len(expected.primary_section.frequency_rows)
    for i in range(count):
        txt = vals.nth(i).inner_text().strip()
        assert re.fullmatch(r"\d+\.\d+\s-\s\d+\.\d+", txt), f"Unexpected sub-6 frequency cell: {txt!r}"
        assert "MHz" not in txt


def test_t1_f7_mmwave_26ghz_explicit_ghz_suffix(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.mmwave_26ghz_single_multi_year
    sec_exp = expected.primary_section
    mm_row = next(r for r in sec_exp.frequency_rows if r.display_freq.endswith("GHz"))
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    row_el = sec.locator(f'[data-testid="frequency-row"][data-freq="{mm_row.normalized_freq}"]')
    expect(row_el.get_by_test_id("frequency-range-value")).to_have_text(mm_row.display_freq)


def test_t1_f7_eliminaciones_mhz_normalized_to_join_active_row(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.deleted_mixed_merged_vodafone
    vf_exp = expected.section("vodafone")
    mixed_row = next(
        r for r in vf_exp.frequency_rows if r.has_active and any(not d.is_active for d in r.declarations)
    )
    open_station(desktop_page, expected)
    vf_sec = get_section(desktop_page, "vodafone")
    matching_rows = vf_sec.locator(f'[data-testid="frequency-row"][data-freq="{mixed_row.normalized_freq}"]')
    # Must merge into ONE grouped row, NOT two separate rows!
    expect(matching_rows).to_have_count(1)
    expect(matching_rows.get_by_test_id("frequency-extra-badge")).to_have_text(f"+{mixed_row.extra_count}")


def test_t1_f7_space_noisy_deleted_ref_cleaned_in_detail(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.deleted_older_than_active
    sec_exp = expected.primary_section
    mixed_row = next(
        r for r in sec_exp.frequency_rows if r.has_active and any(not d.is_active for d in r.declarations)
    )
    del_idx = next(i for i, d in enumerate(mixed_row.declarations) if not d.is_active)
    del_decl = mixed_row.declarations[del_idx]

    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    sec.locator(f'[data-testid="frequency-row"][data-freq="{mixed_row.normalized_freq}"]').click()
    sec.get_by_test_id("declaration-pill").nth(del_idx).click()
    expect(sec.get_by_test_id("detail-band-code")).to_have_text(del_decl.code)
    assert " " not in sec.get_by_test_id("detail-band-code").inner_text()


# ===========================================================================
# F8 — Frequency Table: Operator/Black Pills, +N, Year Ordering (6 tests)
# ===========================================================================

def test_t1_f8_table_two_column_headers_exact(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    open_station(desktop_page, fixture_catalog.single_movistar)
    sec = get_section(desktop_page, "movistar")
    table = sec.get_by_test_id("frequency-table")
    expect(table).to_be_visible()
    headers = [
        normalize_ws(table.locator("th, [role='columnheader']").nth(i).inner_text())
        for i in range(table.locator("th, [role='columnheader']").count())
    ]
    if headers:
        assert headers == ["Fecha", "Frecuencia (MHz)"], f"Expected 2 exact column headers, got {headers}"
    else:
        # Support flex/div table header structure while strictly checking exact labels and absence of Bloque
        text = normalize_ws(table.inner_text())
        assert "Fecha" in text and "Frecuencia (MHz)" in text
        assert "Bloque" not in text
    assert_yellow_rounded_freq_header(sec)
    assert_no_freq_chevrons(sec)
    assert_frequency_range_mint_styling(
        sec.get_by_test_id("frequency-range-value").first,
        is_dark=False,
        context="light-mode frequency value",
    )


def test_t1_f8_plus_n_badge_for_duplicates_and_absent_for_single(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.single_movistar
    sec_exp = expected.primary_section
    dup_row = next(r for r in sec_exp.frequency_rows if r.extra_count >= 2)
    single_row = next(r for r in sec_exp.frequency_rows if r.extra_count == 0)

    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    dup_el = sec.locator(f'[data-testid="frequency-row"][data-freq="{dup_row.normalized_freq}"]')
    single_el = sec.locator(f'[data-testid="frequency-row"][data-freq="{single_row.normalized_freq}"]')
    expect(dup_el.get_by_test_id("frequency-extra-badge")).to_have_text(f"+{dup_row.extra_count}")
    expect(single_el.get_by_test_id("frequency-extra-badge")).to_have_count(0)


def test_t1_f8_rows_ordered_by_oldest_year_not_mhz(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.mmwave_26ghz_single_multi_year
    sec_exp = expected.primary_section
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    rows = sec.get_by_test_id("frequency-row")
    expect(rows).to_have_count(len(sec_exp.frequency_rows))
    actual_order = [rows.nth(i).get_attribute("data-freq") for i in range(len(sec_exp.frequency_rows))]
    expected_order = [r.normalized_freq for r in sec_exp.frequency_rows]
    assert actual_order == expected_order, f"Expected year-asc row order {expected_order}, got {actual_order}"


def test_t1_f8_same_year_tiebreak_by_mhz_ascending(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.single_movistar
    sec_exp = expected.primary_section
    # Find a year with >= 2 rows
    by_year: dict[int, list[str]] = {}
    for r in sec_exp.frequency_rows:
        if r.oldest_year is not None:
            by_year.setdefault(r.oldest_year, []).append(r.normalized_freq)
    tie_year, expected_tie_freqs = next((y, fs) for y, fs in by_year.items() if len(fs) >= 2)

    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    rows = sec.get_by_test_id("frequency-row")
    actual_all = [rows.nth(i).get_attribute("data-freq") for i in range(rows.count())]
    actual_tie = [f for f in actual_all if f in expected_tie_freqs]
    assert actual_tie == expected_tie_freqs, (
        f"Year {tie_year} tie-break must sort MHz ascending: expected {expected_tie_freqs}, got {actual_tie}"
    )


def test_t1_f8_active_year_pill_uses_operator_brand_colors(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.shared_4op
    open_station(desktop_page, expected)
    for op in ("movistar", "digi", "orange", "vodafone"):
        pill = get_section(desktop_page, op).locator(
            '[data-testid="frequency-year-pill"][data-status="active"]'
        ).first
        expect(pill).to_be_visible()
        bg = get_computed_style_props(pill, ["backgroundColor"])["backgroundColor"]
        assert_operator_color(bg, op, f"active year pill for {op}")


def test_t1_f8_all_deleted_row_pill_is_black(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.deleted_pure_black_vodafone
    sec_exp = expected.primary_section
    black_row = next(r for r in sec_exp.frequency_rows if not r.has_active)
    active_row = next(r for r in sec_exp.frequency_rows if r.has_active)

    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "vodafone")
    del_el = sec.locator(f'[data-testid="frequency-row"][data-freq="{black_row.normalized_freq}"]')
    act_el = sec.locator(f'[data-testid="frequency-row"][data-freq="{active_row.normalized_freq}"]')
    expect(del_el).to_have_attribute("data-status", "deleted")
    del_pill = del_el.get_by_test_id("frequency-year-pill")
    expect(del_pill).to_have_attribute("data-status", "deleted")
    assert_black_pill_color(
        get_computed_style_props(del_pill, ["backgroundColor"])["backgroundColor"],
        "all-deleted row pill",
    )
    act_pill = act_el.get_by_test_id("frequency-year-pill")
    assert_operator_color(
        get_computed_style_props(act_pill, ["backgroundColor"])["backgroundColor"],
        "vodafone",
        "active Vodafone row pill",
    )


# ===========================================================================
# F9 — Expandable Frequency Accordion & History Join (6 tests)
# ===========================================================================

def test_t1_f9_click_row_expands_and_collapses_accordion(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.single_movistar
    first_row = expected.primary_section.frequency_rows[0]
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    row_btn = sec.locator(f'[data-testid="frequency-row"][data-freq="{first_row.normalized_freq}"]')
    expect(row_btn).to_have_attribute("aria-expanded", "false")
    expect(sec.get_by_test_id("frequency-detail-panel")).to_have_count(0)

    row_btn.click()
    expect(row_btn).to_have_attribute("aria-expanded", "true")
    expect(sec.get_by_test_id("frequency-detail-panel")).to_be_visible()

    row_btn.click()
    expect(row_btn).to_have_attribute("aria-expanded", "false")
    expect(sec.get_by_test_id("frequency-detail-panel")).to_have_count(0)


def test_t1_f9_expanded_panel_renders_all_5_spanish_labels(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.single_movistar
    first_row = expected.primary_section.frequency_rows[0]
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    sec.locator(f'[data-testid="frequency-row"][data-freq="{first_row.normalized_freq}"]').click()
    panel = sec.get_by_test_id("frequency-detail-panel")
    expect(panel).to_be_visible()
    text = panel.inner_text()
    for label in (
        "Código de banda:",
        "Correspondencia antena:",
        "Primera vez vista:",
        "Última vez actualizada:",
        "Última vez vista:",
    ):
        assert label in text, f"Missing required Spanish detail label {label!r} in panel:\n{text}"


def test_t1_f9_switching_declaration_pills_updates_detail_values(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.single_movistar
    dup_row = next(r for r in expected.primary_section.frequency_rows if len(r.declarations) >= 3)
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    sec.locator(f'[data-testid="frequency-row"][data-freq="{dup_row.normalized_freq}"]').click()

    pills = sec.get_by_test_id("declaration-pill")
    expect(pills).to_have_count(len(dup_row.declarations))
    expect(pills.nth(0)).to_have_attribute("aria-pressed", "true")
    expect(sec.get_by_test_id("detail-band-code")).to_have_text(dup_row.declarations[0].code)

    for idx, decl in enumerate(dup_row.declarations):
        pills.nth(idx).click()
        expect(pills.nth(idx)).to_have_attribute("aria-pressed", "true")
        expect(sec.get_by_test_id("detail-band-code")).to_have_text(decl.code)
        expect(sec.get_by_test_id("detail-last-seen")).to_have_text(decl.last_seen)


def test_t1_f9_novedades_populates_primera_vez_vista_and_emdash_updated(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.cartel_5g_near_unico
    sec_exp = expected.primary_section
    nov_row = next(
        r for r in sec_exp.frequency_rows if any(d.first_seen != "—" for d in r.declarations)
    )
    nov_idx = next(i for i, d in enumerate(nov_row.declarations) if d.first_seen != "—")
    nov_decl = nov_row.declarations[nov_idx]

    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    sec.locator(f'[data-testid="frequency-row"][data-freq="{nov_row.normalized_freq}"]').click()
    if len(nov_row.declarations) > 1:
        sec.get_by_test_id("declaration-pill").nth(nov_idx).click()
    expect(sec.get_by_test_id("detail-band-code")).to_have_text(nov_decl.code)
    expect(sec.get_by_test_id("detail-antenna-correspondence")).to_have_text(nov_decl.antenna_correspondence)
    expect(sec.get_by_test_id("detail-first-seen")).to_have_text(nov_decl.first_seen)
    expect(sec.get_by_test_id("detail-last-updated")).to_have_text("—")
    expect(sec.get_by_test_id("detail-last-seen")).to_have_text(fixture_catalog.active_last_seen_date)


def test_t1_f9_deleted_declaration_shows_deletion_date_under_ultima_vez_vista(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.deleted_pure_black_vodafone
    sec_exp = expected.primary_section
    black_row = next(r for r in sec_exp.frequency_rows if not r.has_active)
    del_decl = black_row.declarations[0]

    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "vodafone")
    sec.locator(f'[data-testid="frequency-row"][data-freq="{black_row.normalized_freq}"]').click()
    panel = sec.get_by_test_id("frequency-detail-panel")
    expect(panel).to_contain_text("Última vez vista:")
    expect(sec.get_by_test_id("detail-last-seen")).to_have_text(del_decl.last_seen)
    expect(sec.get_by_test_id("detail-band-code")).to_have_text(del_decl.code)
    expect(sec.get_by_test_id("detail-first-seen")).to_have_text("—")


def test_t1_f9_merged_station_correspondence_lists_all_merged_gids(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.deleted_mixed_merged_vodafone
    vf_exp = expected.section("vodafone")
    active_row = next(r for r in vf_exp.frequency_rows if r.has_active)
    open_station(desktop_page, expected)
    vf_sec = get_section(desktop_page, "vodafone")
    vf_sec.locator(f'[data-testid="frequency-row"][data-freq="{active_row.normalized_freq}"]').click()
    corr_text = vf_sec.get_by_test_id("detail-antenna-correspondence").inner_text()
    for gid, _url in vf_exp.antenna_codes:
        assert gid in corr_text, f"Expected merged GID {gid!r} in correspondence {corr_text!r}"


# ===========================================================================
# F10 — Multi-Operator Stacked Sites (< 18 m) & Mobile Quick-Jump (6 tests)
# ===========================================================================

def test_t1_f10_four_op_shared_site_exact_fixed_order_digi_second(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(desktop_page, fixture_catalog.shared_4op)
    sections = card.get_by_test_id("operator-section")
    expect(sections).to_have_count(4)
    actual_ops = [sections.nth(i).get_attribute("data-operator") for i in range(4)]
    assert actual_ops == ["movistar", "digi", "orange", "vodafone"], (
        f"Expected fixed order movistar->digi->orange->vodafone, got {actual_ops}"
    )


def test_t1_f10_stacked_sections_vertical_dom_and_visual_order(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(desktop_page, fixture_catalog.shared_4op)
    sections = card.get_by_test_id("operator-section")
    ys = [sections.nth(i).bounding_box()["y"] for i in range(4)]  # type: ignore[index]
    assert ys[0] < ys[1] < ys[2] < ys[3], f"Sections must stack vertically top-to-bottom: {ys}"
    assert_no_section_separator_bar(card)


def test_t1_f10_each_shared_section_has_complete_metadata_and_table(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.shared_4op
    open_station(desktop_page, expected)
    for sec_exp in expected.sections:
        sec = get_section(desktop_page, sec_exp.operator_key)
        expect(sec.get_by_test_id("operator-name")).to_have_text(sec_exp.display_name)
        assert_inline_svg_logo(sec)
        expect(sec.get_by_test_id("station-address")).to_contain_text(sec_exp.formatted_address)
        expect(sec.get_by_test_id("station-coords")).to_contain_text(sec_exp.formatted_coords)
        expect(sec.get_by_test_id("station-code-link").first).to_be_visible()
        expect(sec.get_by_test_id("frequency-table")).to_be_visible()


def test_t1_f10_single_bottom_action_bar_after_all_stacked_sections(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(desktop_page, fixture_catalog.shared_4op)
    actions = card.get_by_test_id("antenna-card-actions")
    expect(actions).to_have_count(1)
    last_sec = card.get_by_test_id("operator-section").last
    assert_actions_below_last_section(card, last_sec, actions)


def test_t1_f10_mobile_quick_jump_nav_appears_for_3op_site(
    mobile_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.shared_3op_mov_digi_ora
    card = open_station(mobile_page, expected)
    nav = card.get_by_test_id("antenna-card-operator-jump")
    expect(nav).to_be_visible()
    expected_ops = expected.operator_order
    buttons = nav.locator("button")
    expect(buttons).to_have_count(len(expected_ops))
    actual_testids = [buttons.nth(i).get_attribute("data-testid") for i in range(len(expected_ops))]
    assert actual_testids == [f"operator-jump-{op}" for op in expected_ops]


def test_t1_f10_mobile_quick_jump_scrolls_target_operator_into_view(
    mobile_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(mobile_page, fixture_catalog.shared_4op)
    jump_vf = card.get_by_test_id("operator-jump-vodafone")
    expect(jump_vf).to_be_visible()
    jump_vf.click()
    mobile_page.wait_for_function(
        """() => {
            const el = document.querySelector('#operator-section-vodafone [data-testid="operator-name"]');
            if (!el) return false;
            const r = el.getBoundingClientRect();
            return r.top >= 0 && r.bottom <= window.innerHeight;
        }""",
        timeout=4000,
    )


# ===========================================================================
# F11 — Bottom Action Bar (6 tests)
# ===========================================================================

def test_t1_f11_bottom_bar_contains_exact_four_actions(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    card = open_station(desktop_page, fixture_catalog.single_movistar)
    bar = card.get_by_test_id("antenna-card-actions")
    expect(bar).to_be_visible()
    expect(bar.get_by_test_id("action-resaltar")).to_be_visible()
    expect(bar.get_by_test_id("action-google-maps")).to_be_visible()
    expect(bar.get_by_test_id("action-street-view")).to_be_visible()
    expect(bar.get_by_test_id("action-share")).to_be_visible()
    bar_text = normalize_ws(bar.inner_text()).upper()
    assert "RESALTAR" in bar_text
    assert "MAPA" in bar_text
    assert "STREET VIEW" in bar_text
    assert "COMPARTIR" in bar_text
    assert "OPENSTREETMAP" not in bar_text
    assert "MEDIR" not in bar_text


def test_t1_f11_resaltar_toggles_active_state_and_highlight_banner_desktop(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.single_movistar
    card = open_station(desktop_page, expected)
    btn = card.get_by_test_id("action-resaltar")
    expect(btn).to_have_attribute("aria-pressed", "false")
    expect(btn).to_contain_text("RESALTAR")

    btn.click()
    expect(btn).to_have_attribute("aria-pressed", "true")
    expect(btn).to_contain_text("QUITAR RESALTADO")
    banner = desktop_page.locator("#map-code-highlight-banner")
    expect(banner).to_be_visible()
    expect(banner).to_contain_text(f"#{expected.primary_gid}")
    expect(banner).to_contain_text("Fija")

    btn.click()
    expect(btn).to_have_attribute("aria-pressed", "false")
    expect(btn).to_contain_text("RESALTAR")
    expect(banner).to_have_count(0)


def test_t1_f11_google_maps_button_amber_and_exact_pin_url(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.single_movistar
    card = open_station(desktop_page, expected)
    maps_link = card.get_by_test_id("action-google-maps")
    expect(maps_link).to_have_attribute("target", "_blank")
    rel = (maps_link.get_attribute("rel") or "").lower()
    assert "noopener" in rel
    href = maps_link.get_attribute("href") or ""
    assert href.startswith("https://www.google.com/maps/search/?api=1&query="), f"Unexpected Maps URL: {href!r}"
    lat, lon = parse_coords_from_url(href)
    assert abs(lat - expected.site_lat) < 1e-5 and abs(lon - expected.site_lon) < 1e-5
    bg = get_computed_style_props(maps_link, ["backgroundColor"])["backgroundColor"]
    assert_amber_maps_color(bg, "action-google-maps")


def test_t1_f11_street_view_exact_pano_url(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.single_movistar
    card = open_station(desktop_page, expected)
    sv_link = card.get_by_test_id("action-street-view")
    expect(sv_link).to_have_attribute("target", "_blank")
    rel = (sv_link.get_attribute("rel") or "").lower()
    assert "noopener" in rel
    href = sv_link.get_attribute("href") or ""
    assert "map_action=pano" in href and "viewpoint=" in href, f"Unexpected Street View URL: {href!r}"
    lat, lon = parse_coords_from_url(href)
    assert abs(lat - expected.site_lat) < 1e-5 and abs(lon - expected.site_lon) < 1e-5


def test_t1_f11_share_button_copies_valid_deeplink_url(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    expected = fixture_catalog.single_movistar
    card = open_station(desktop_page, expected)
    clear_clipboard_spy(desktop_page)
    card.get_by_test_id("action-share").click()
    copied = read_clipboard_text(desktop_page)
    assert "#/" in copied, f"Share URL missing hash route: {copied!r}"
    params = parse_deeplink_params(copied)
    assert params.get("gid") == expected.primary_gid, f"Share URL gid mismatch: {params}"
    assert params.get("id") == expected.primary_id, f"Share URL id mismatch: {params}"


def test_t1_f11_resaltar_mobile_auto_closes_card_and_activates_highlight(
    mobile_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.single_movistar
    card = open_station(mobile_page, expected)
    card.get_by_test_id("action-resaltar").click()
    expect(card).to_have_count(0, timeout=5000)

    open_filters_panel(mobile_page)
    banner = mobile_page.locator("#map-code-highlight-banner")
    expect(banner).to_be_visible()
    expect(banner).to_contain_text(f"#{expected.primary_gid}")
    expect(banner).to_contain_text("Fija")
    close_filters_panel_mobile(mobile_page)


# ===========================================================================
# F12 — Theme, View-Mode & Scrollbar CSS Compliance (6 tests)
# ===========================================================================

def test_t1_f12_light_mode_surface_and_readable_contrast(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    set_theme(desktop_page, "light")
    card = open_station(desktop_page, fixture_catalog.single_movistar)
    styles = get_computed_style_props(card, ["backgroundColor", "color"])
    bg_r, bg_g, bg_b, _ = parse_rgba(styles["backgroundColor"])
    fg_r, fg_g, fg_b, _ = parse_rgba(styles["color"])
    assert relative_luminance(bg_r, bg_g, bg_b) > 0.65, f"Expected light surface in light mode: {styles}"
    assert relative_luminance(fg_r, fg_g, fg_b) < 0.30, f"Expected dark readable text in light mode: {styles}"
    sec = get_section(desktop_page, "movistar")
    assert_yellow_rounded_freq_header(sec)
    assert_no_freq_chevrons(sec)
    assert_frequency_range_mint_styling(
        sec.get_by_test_id("frequency-range-value").first,
        is_dark=False,
        context="light-mode surface test",
    )


def test_t1_f12_dark_mode_surface_and_readable_contrast(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    set_theme(desktop_page, "dark")
    card = open_station(desktop_page, fixture_catalog.single_movistar)
    styles = get_computed_style_props(card, ["backgroundColor", "color"])
    bg_r, bg_g, bg_b, _ = parse_rgba(styles["backgroundColor"])
    fg_r, fg_g, fg_b, _ = parse_rgba(styles["color"])
    assert relative_luminance(bg_r, bg_g, bg_b) < 0.18, f"Expected dark surface in dark mode: {styles}"
    assert relative_luminance(fg_r, fg_g, fg_b) > 0.55, f"Expected light readable text in dark mode: {styles}"
    sec = get_section(desktop_page, "movistar")
    assert_yellow_rounded_freq_header(sec)
    assert_no_freq_chevrons(sec)
    assert_frequency_range_mint_styling(
        sec.get_by_test_id("frequency-range-value").first,
        is_dark=True,
        context="dark-mode surface test",
    )


def test_t1_f12_manual_view_mode_desktop_to_mobile_fullscreen(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    page = fresh_context_factory(viewport={"width": 1280, "height": 800}, is_mobile=False)
    toggle_view_mode(page, target_mobile=True)
    card = open_station(page, fixture_catalog.single_movistar)
    expect(card).to_have_attribute("data-mobile-fullscreen", "true")
    box = card.bounding_box()
    assert box is not None
    assert box["width"] >= 1276 and box["height"] >= 796, f"Manual mobile mode must be fullscreen: {box}"
    assert_mobile_topbar_hidden_and_content_top(page, card)


def test_t1_f12_manual_view_mode_mobile_to_desktop_side_panel(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    page = fresh_context_factory(viewport={"width": 390, "height": 844}, is_mobile=True)
    toggle_view_mode(page, target_mobile=False)
    card = open_station(page, fixture_catalog.single_movistar)
    expect(card).to_have_attribute("data-mobile-fullscreen", "false")
    assert_desktop_topbar_visible(page, card)


def test_t1_f12_scrollbar_hidden_invariant_on_card_scrollables(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(desktop_page, fixture_catalog.shared_4op)
    assert_hidden_vertical_scrollbars(card)


def test_t1_f12_zero_horizontal_page_overflow_desktop_and_mobile(
    desktop_page: Page,
    mobile_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    d_card = open_station(desktop_page, fixture_catalog.single_movistar)
    assert_no_horizontal_overflow(desktop_page, d_card)
    m_card = open_station(mobile_page, fixture_catalog.single_movistar)
    assert_no_horizontal_overflow(mobile_page, m_card)


# ===========================================================================
# AntenasMóviles.es External-Links Mini-Block (3 tests)
# ===========================================================================

def test_t1_antenasmoviles_card_desktop_position_links_and_layout(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    for expected in (
        fixture_catalog.single_movistar,
        fixture_catalog.single_orange,
        fixture_catalog.shared_4op,
    ):
        card = open_station(desktop_page, expected)
        assert_antenasmoviles_links_valid(card, expected)
        assert_no_horizontal_overflow(desktop_page, card)
        assert_hidden_vertical_scrollbars(card)


def test_t1_antenasmoviles_card_mobile_single_and_multi_op_layout(
    mobile_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    for expected in (fixture_catalog.single_movistar, fixture_catalog.shared_4op):
        card = open_station(mobile_page, expected)
        assert_mobile_topbar_hidden_and_content_top(mobile_page, card)
        assert_antenasmoviles_links_valid(card, expected)
        assert_no_horizontal_overflow(mobile_page, card)
        assert_hidden_vertical_scrollbars(card)


def test_t1_antenasmoviles_card_narrow_mobile_360px_no_overflow(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    page = fresh_context_factory(viewport={"width": 360, "height": 800}, is_mobile=True)
    for expected in (fixture_catalog.single_movistar, fixture_catalog.shared_4op):
        card = open_station(page, expected)
        assert_mobile_topbar_hidden_and_content_top(page, card)
        ext_card = assert_antenasmoviles_links_valid(card, expected)
        for testid in ("action-antenasmoviles-beta", "action-antenasmoviles-map"):
            link = ext_card.get_by_test_id(testid)
            box = link.bounding_box()
            assert box is not None, f"Missing bounding box for {testid} at 360px"
            assert box["width"] >= 60 and box["height"] >= 32, (
                f"{testid} tap target too small at 360px: {box}"
            )
            assert box["x"] >= -1 and box["x"] + box["width"] <= 361, (
                f"{testid} clipped horizontally at 360px: {box}"
            )
        assert_no_horizontal_overflow(page, card)
        assert_hidden_vertical_scrollbars(card)


# ===========================================================================
# F16 — Micros Small Cells (Tier 1 re-exports for run_e2e.py)
# ===========================================================================

from tests.e2e.test_micros_e2e import (  # noqa: E402, F401
    test_micros_t1_info_card_micro_badge_on_single_empty_non_movistar_and_shared_micros,
    test_micros_t1_info_card_no_micro_badge_on_macro_digi_and_cartel_5g,
    test_micros_t1_layers_popover_control_layout_icons_keyboard_and_teal_palette,
    test_micros_t1_maplibre_micro_layers_geometry_z_order_and_sprites,
    test_micros_t1_visibility_modes_filter_counts_and_digi_exclusion,
)
