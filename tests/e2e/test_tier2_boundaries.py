"""Tier 2: Boundary, Edge-Case & Negative E2E Tests (72 tests: 6 per F1–F12).

Covers extremes (+62 Valencia DAS, 6 merged GIDs, 5-operator Benavente mast,
26 GHz mmWave same-year tie-break, 860/861px responsive breakpoint, 360px
narrow mobile), dark-mode black pill border contrast, malformed deep-links,
history Back-button invariants, active filter bypass on shared sites, and
targeted fresh-context ``page.route`` overlays for edge cases with 0 live rows
in the current snapshot.
"""

from __future__ import annotations

import json
import re
from typing import Callable

from playwright.sync_api import Page, Route, expect

from tests.e2e.fixtures import FixtureCatalog, deep_link_hash, is_mmwave_26ghz_range
from tests.e2e.helpers import (
    assert_black_pill_color,
    assert_dark_mode_black_pill_border,
    assert_desktop_topbar_visible,
    assert_frequency_range_mint_styling,
    assert_hidden_vertical_scrollbars,
    assert_icon_only_copy_button,
    assert_inline_svg_logo,
    assert_mobile_topbar_hidden_and_content_top,
    assert_no_freq_chevrons,
    assert_no_horizontal_overflow,
    assert_operator_color,
    assert_orange_square_logo,
    assert_yellow_rounded_freq_header,
    clear_clipboard_spy,
    close_station,
    get_card,
    get_computed_style_props,
    get_section,
    isolate_operator_filter,
    make_synthetic_5op_route,
    normalize_ws,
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
# F1 — Complete Removal of Old Card Boundaries (6 tests)
# ===========================================================================

def test_t2_f1_no_legacy_elements_on_rmr_station(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    card = open_station(desktop_page, fixture_catalog.rmr_meters)
    expect(card.get_by_test_id("rmr-5g-badge")).to_be_visible()
    for sel in ("#station-rmr-card", ".station-rmr-title", ".station-unico-entries", ".station-drawer"):
        expect(desktop_page.locator(sel)).to_have_count(0)


def test_t2_f1_no_legacy_elements_on_5op_shared_site(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    page = fresh_context_factory(
        is_mobile=True,
        custom_routes=[make_synthetic_5op_route(fixture_catalog)],
    )
    card = open_station(page, fixture_catalog.build_synthetic_5op_card())
    expect(card.get_by_test_id("operator-section")).to_have_count(5)
    for sel in (".integrated-operators-card", ".integrated-op-tabs", ".colocation-section", ".station-drawer"):
        expect(page.locator(sel)).to_have_count(0)


def test_t2_f1_no_band_tags_n78_b3_b20_in_any_frequency_row(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.mmwave_26ghz_single_multi_year
    open_station(desktop_page, expected)
    rows = get_section(desktop_page, "movistar").get_by_test_id("frequency-row")
    count = rows.count()
    assert count == len(expected.primary_section.frequency_rows)
    band_tag_re = re.compile(r"\b(?:N78|N28\+?|B20|G9|B3|B1|B7\+?|B38|N258)\b")
    for idx in range(count):
        txt = rows.nth(idx).inner_text()
        assert not band_tag_re.search(txt), f"Commercial band tag leaked into row {idx}: {txt!r}"


def test_t2_f1_no_legacy_drawer_after_reopening_different_antennas(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    open_station(desktop_page, fixture_catalog.single_movistar)
    expect(get_card(desktop_page)).to_have_count(1)
    open_station(desktop_page, fixture_catalog.single_orange)
    expect(get_card(desktop_page)).to_have_count(1)
    expect(desktop_page.locator(".station-drawer")).to_have_count(0)
    expect(get_section(desktop_page, "orange")).to_have_count(1)
    expect(get_section(desktop_page, "movistar")).to_have_count(0)


def test_t2_f1_no_opraw_on_major_operators_in_shared_site(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.shared_4op
    card = open_station(desktop_page, expected)
    card_text = card.inner_text()
    for sec in expected.sections:
        assert sec.op_raw not in card_text, f"Major operator raw legal name {sec.op_raw!r} must not appear"


def test_t2_f1_no_duplicate_id_copy_coords_btn_on_multi_op_site(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(desktop_page, fixture_catalog.shared_4op)
    expect(card.get_by_test_id("copy-coords-btn")).to_have_count(4)
    dup_id_count = desktop_page.evaluate("() => document.querySelectorAll('#copy-coords-btn').length")
    assert dup_id_count <= 1, f"Duplicate HTML id='#copy-coords-btn' found ({dup_id_count})"


# ===========================================================================
# F2 — Universal Antenna Coverage Boundaries & Negative Cases (6 tests)
# ===========================================================================

def test_t2_f2_invalid_deeplink_nonexistent_gid_graceful_no_crash(
    fresh_context_factory: Callable[..., Page],
) -> None:
    page = fresh_context_factory(
        is_mobile=False,
        initial_hash="#/?gid=NONEXISTENT_999999&id=FAKE_STATION_ID",
    )
    expect(page.locator("canvas.maplibregl-canvas")).to_be_attached()
    expect(get_card(page)).to_have_count(0)


def test_t2_f2_malformed_url_encoded_deeplink_graceful(
    fresh_context_factory: Callable[..., Page],
) -> None:
    page = fresh_context_factory(
        is_mobile=False,
        initial_hash="#/?gid=%20%20&id=",
    )
    expect(page.locator("canvas.maplibregl-canvas")).to_be_attached()
    expect(get_card(page)).to_have_count(0)


def test_t2_f2_same_gid_disambiguated_by_id_param(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.build_synthetic_5op_card()
    digi_sec = expected.section("digi")
    page = fresh_context_factory(
        is_mobile=False,
        custom_routes=[make_synthetic_5op_route(fixture_catalog)],
    )
    card = open_station(page, deep_link_hash(digi_sec.gid, digi_sec.antenna_id))
    sections = card.get_by_test_id("operator-section")
    expect(sections).to_have_count(5)
    assert [sections.nth(i).get_attribute("data-operator") for i in range(5)] == [
        "movistar",
        "digi",
        "orange",
        "vodafone",
        "otros",
    ]


def test_t2_f2_cartel_5g_not_merged_with_0m_vodafone_neighbor(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(desktop_page, fixture_catalog.cartel_5g_b3)
    sections = card.get_by_test_id("operator-section")
    expect(sections).to_have_count(1)
    expect(sections.first).to_have_attribute("data-operator", "movistar")
    expect(card.get_by_test_id("cartel-5g-badge")).to_be_visible()


def test_t2_f2_empty_concesiones_station_still_opens_new_card(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.empty_concesiones
    sec_exp = expected.primary_section
    card = open_station(desktop_page, expected)
    expect(card).to_have_count(1)
    sec = get_section(desktop_page, sec_exp.operator_key)
    expect(sec.get_by_test_id("operator-name")).to_have_text(sec_exp.display_name)
    expect(sec.get_by_test_id("station-address")).to_contain_text(sec_exp.formatted_address)
    expect(sec.get_by_test_id("station-coords")).to_contain_text(sec_exp.formatted_coords)
    expect(sec.get_by_test_id("station-code-link").first).to_have_text(sec_exp.gid)
    expect(card.get_by_test_id("antenna-card-actions")).to_be_visible()


def test_t2_f2_zero_console_and_page_errors_across_card_lifecycle(
    mobile_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.deleted_older_than_active
    mixed_row = next(
        r for r in expected.primary_section.frequency_rows
        if r.has_active and any(not d.is_active for d in r.declarations)
    )
    card = open_station(mobile_page, expected)
    sec = get_section(mobile_page, "movistar")
    sec.locator(f'[data-testid="frequency-row"][data-freq="{mixed_row.normalized_freq}"]').click()
    pills = sec.get_by_test_id("declaration-pill")
    pills.last.click()
    clear_clipboard_spy(mobile_page)
    sec.get_by_test_id("copy-coords-btn").click()
    assert read_clipboard_text(mobile_page).strip() == expected.primary_section.formatted_coords
    card.get_by_test_id("action-resaltar").click()
    expect(card).to_have_count(0)


# ===========================================================================
# F3 — Responsive & History/Keyboard Boundaries (6 tests)
# ===========================================================================

def test_t2_f3_escape_closes_card_on_desktop(desktop_page: Page, fixture_catalog: FixtureCatalog) -> None:
    card = open_station(desktop_page, fixture_catalog.single_movistar)
    expect(card).to_be_visible()
    desktop_page.keyboard.press("Escape")
    expect(card).to_have_count(0)


def test_t2_f3_escape_closes_fullscreen_card_on_mobile(mobile_page: Page, fixture_catalog: FixtureCatalog) -> None:
    card = open_station(mobile_page, fixture_catalog.single_movistar)
    expect(card).to_be_visible()
    mobile_page.keyboard.press("Escape")
    expect(card).to_have_count(0)
    expect(mobile_page.locator("#mobile-open-filters-btn")).to_be_visible()


def test_t2_f3_browser_back_closes_mobile_fullscreen_card_stays_on_map(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    page = fresh_context_factory(is_mobile=True, initial_hash="#/")
    card = open_station(page, fixture_catalog.single_movistar)
    expect(card).to_have_attribute("data-mobile-fullscreen", "true")
    page.go_back()
    expect(card).to_have_count(0, timeout=5000)
    assert "#/" in page.url and "#/novedades" not in page.url
    expect(page.locator("canvas.maplibregl-canvas")).to_be_attached()


def test_t2_f3_viewport_boundary_860px_is_mobile_fullscreen(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    page = fresh_context_factory(viewport={"width": 860, "height": 800}, is_mobile=False)
    card = open_station(page, fixture_catalog.single_movistar)
    expect(card).to_have_attribute("data-mobile-fullscreen", "true")
    box = card.bounding_box()
    assert box is not None and box["width"] >= 858, f"860px breakpoint must be fullscreen: {box}"
    assert_mobile_topbar_hidden_and_content_top(page, card)


def test_t2_f3_viewport_boundary_861px_is_desktop_panel(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    page = fresh_context_factory(viewport={"width": 861, "height": 800}, is_mobile=False)
    card = open_station(page, fixture_catalog.single_movistar)
    expect(card).to_have_attribute("data-mobile-fullscreen", "false")
    box = card.bounding_box()
    assert box is not None and box["width"] <= 500, f"861px breakpoint must be desktop side panel: {box}"
    assert_desktop_topbar_visible(page, card)


def test_t2_f3_close_via_escape_then_back_does_not_double_pop_or_leave_app(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    page = fresh_context_factory(is_mobile=True, initial_hash="#/novedades", wait_ready=False)
    links = page.locator('a[href*="gid="]')
    expect(links.first).to_be_visible(timeout=20_000)

    chosen_idx = 0
    for idx in range(min(links.count(), 40)):
        href = links.nth(idx).get_attribute("href") or ""
        if parse_deeplink_params(href).get("gid") in fixture_catalog.by_gid:
            chosen_idx = idx
            break

    links.nth(chosen_idx).click()
    card = get_card(page)
    expect(card).to_be_visible(timeout=30_000)
    expect(card).to_have_attribute("data-mobile-fullscreen", "true")
    assert_mobile_topbar_hidden_and_content_top(page, card)

    close_station(page, method="escape")
    expect(card).to_have_count(0)
    page.wait_for_function(
        "() => !window.history.state || !window.history.state.__webAntenasStationCard",
        timeout=3000,
    )
    # Single Back should cleanly return to #/novedades (not double-popped or trapped on leaked card entry)
    page.go_back()
    page.wait_for_function("() => window.location.hash.startsWith('#/novedades')", timeout=12_000)


# ===========================================================================
# F4 — Operator Header, Logos & Cartel 5G Boundaries (6 tests)
# ===========================================================================

def test_t2_f4_cartel_5g_near_unico_has_cartel_badge_only(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    # Warm page already hydrated unico-5g.json & redes-muy-rurales-5g.json
    card = open_station(desktop_page, fixture_catalog.cartel_5g_near_unico)
    expect(card.get_by_test_id("cartel-5g-badge")).to_be_visible()
    expect(card.get_by_test_id("cartel-5g-badge")).to_contain_text("Cartel 5G")
    expect(card.get_by_test_id("unico-5g-badge")).to_have_count(0)
    expect(card.get_by_test_id("rmr-5g-badge")).to_have_count(0)


def test_t2_f4_otros_on_5op_shared_site_renders_exact_opraw(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.build_synthetic_5op_card()
    otros_exp = expected.section("otros")
    page = fresh_context_factory(
        is_mobile=False,
        custom_routes=[make_synthetic_5op_route(fixture_catalog)],
    )
    open_station(page, expected)
    otros_sec = get_section(page, "otros")
    expect(otros_sec.get_by_test_id("operator-name")).to_contain_text(otros_exp.op_raw)
    assert_inline_svg_logo(otros_sec)
    pill = otros_sec.locator('[data-testid="frequency-year-pill"][data-status="active"]').first
    bg = get_computed_style_props(pill, ["backgroundColor"])["backgroundColor"]
    assert_operator_color(bg, "otros", "otros active pill")


def test_t2_f4_operator_logos_are_inline_svg_offline_safe(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    page = fresh_context_factory(
        is_mobile=False,
        custom_routes=[make_synthetic_5op_route(fixture_catalog)],
    )
    card = open_station(page, fixture_catalog.build_synthetic_5op_card())
    expect(card.locator('img[src^="http"]')).to_have_count(0)
    for op in ("movistar", "digi", "orange", "vodafone", "otros"):
        assert_inline_svg_logo(get_section(page, op))
    assert_orange_square_logo(get_section(page, "orange"))


def test_t2_f4_no_cartel_badge_on_non_movistar_two_band_station(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(desktop_page, fixture_catalog.deleted_mixed_merged_vodafone)
    expect(card.get_by_test_id("cartel-5g-badge")).to_have_count(0)


def test_t2_f4_telefonica_accent_spelling_preserved(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    open_station(desktop_page, fixture_catalog.single_movistar)
    name_text = get_section(desktop_page, "movistar").get_by_test_id("operator-name").inner_text().strip()
    assert name_text == "TELEFÓNICA", f"Must display accented TELEFÓNICA, got {name_text!r}"


def test_t2_f4_mobile_narrow_360px_header_no_logo_badge_overlap(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.unico_fase1
    page = fresh_context_factory(viewport={"width": 360, "height": 800}, is_mobile=True)
    card = open_station(page, expected)
    sec = get_section(page, expected.primary_section.operator_key)
    name_box = sec.get_by_test_id("operator-name").bounding_box()
    badge_box = sec.get_by_test_id("unico-5g-badge").bounding_box()
    assert name_box is not None and badge_box is not None
    horizontal_sep = name_box["x"] + name_box["width"] <= badge_box["x"] + 2
    vertical_sep = name_box["y"] + name_box["height"] <= badge_box["y"] + 2
    assert horizontal_sep or vertical_sep, (
        f"Operator name overlaps UNICO badge at 360px: name={name_box}, badge={badge_box}"
    )
    assert_no_horizontal_overflow(page, card)


# ===========================================================================
# F5 — UNICO 5G & 5G RMR Badge Boundaries (6 tests)
# ===========================================================================

def test_t2_f5_clicking_unico_badge_does_not_open_dropdown_or_modal(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(desktop_page, fixture_catalog.unico_fase1)
    badge = card.get_by_test_id("unico-5g-badge")
    tag = badge.evaluate("el => el.tagName.toLowerCase()")
    assert tag not in ("button", "a"), f"UNICO badge must not be a button/link, got <{tag}>"
    assert badge.get_attribute("aria-expanded") is None
    before_count = card.locator("*").count()
    badge.click()
    assert card.locator("*").count() == before_count, "Clicking UNICO badge must not expand a dropdown/modal"


def test_t2_f5_clicking_rmr_badge_does_not_open_dropdown_or_modal(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(desktop_page, fixture_catalog.rmr_meters)
    badge = card.get_by_test_id("rmr-5g-badge")
    tag = badge.evaluate("el => el.tagName.toLowerCase()")
    assert tag not in ("button", "a"), f"RMR badge must not be a button/link, got <{tag}>"
    assert badge.get_attribute("aria-expanded") is None
    before_count = card.locator("*").count()
    badge.click()
    assert card.locator("*").count() == before_count, "Clicking RMR badge must not expand a dropdown/modal"


def test_t2_f5_unico_badge_is_not_keyboard_interactive_control(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(desktop_page, fixture_catalog.unico_fase1)
    badge = card.get_by_test_id("unico-5g-badge")
    assert badge.get_attribute("role") != "button"
    tabindex = badge.get_attribute("tabindex")
    assert tabindex is None or int(tabindex) < 0, f"UNICO badge must not be tab-focusable: tabindex={tabindex!r}"


def test_t2_f5_rmr_excluded_when_unico_present(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(desktop_page, fixture_catalog.unico_fase1)
    expect(card.get_by_test_id("unico-5g-badge")).to_be_visible()
    expect(card.get_by_test_id("rmr-5g-badge")).to_have_count(0)


def test_t2_f5_rmr_km_distance_formats_comma_decimal_km(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected_km = fixture_catalog.rmr_km
    card_km = open_station(desktop_page, expected_km)
    km_text = normalize_ws(card_km.get_by_test_id("rmr-5g-badge").inner_text())
    assert expected_km.primary_section.rmr_distance_text is not None
    assert "," in expected_km.primary_section.rmr_distance_text and expected_km.primary_section.rmr_distance_text.endswith("km")
    assert f"Distancia {expected_km.primary_section.rmr_distance_text}" in km_text, (
        f"Expected km distance with Spanish comma in {km_text!r}"
    )

    expected_m = fixture_catalog.unico_fase1_shared_movistar
    open_station(desktop_page, expected_m)
    m_text = normalize_ws(get_section(desktop_page, "movistar").get_by_test_id("unico-5g-badge").inner_text())
    assert expected_m.primary_section.unico_distance_text is not None
    assert f"Distancia {expected_m.primary_section.unico_distance_text}" in m_text


def test_t2_f5_unico_badge_stays_readable_in_dark_mode(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    set_theme(desktop_page, "dark")
    card = open_station(desktop_page, fixture_catalog.unico_fase1)
    badge = card.get_by_test_id("unico-5g-badge")
    expect(badge).to_be_visible()
    styles = get_computed_style_props(badge, ["borderTopWidth", "color"])
    bw = float(re.sub(r"[^\d.]", "", styles["borderTopWidth"]) or "0")
    assert bw >= 1.0, f"UNICO badge needs visible border in dark mode: {styles}"
    r, g, b, _ = parse_rgba(styles["color"])
    assert relative_luminance(r, g, b) > 0.25, f"UNICO badge text too dim in dark mode: {styles}"


# ===========================================================================
# F6 — Metadata & MINETUR Links Boundaries (6 tests)
# ===========================================================================

def test_t2_f6_six_merged_gids_all_render_as_valid_minetur_links(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.merged_6gid_orange
    ora_exp = expected.section("orange")
    card = open_station(desktop_page, expected)
    ora_sec = get_section(desktop_page, "orange")
    links = ora_sec.get_by_test_id("station-code-link")
    copy_btns = ora_sec.get_by_test_id("copy-code-btn")
    expect(links).to_have_count(len(ora_exp.antenna_codes))
    expect(copy_btns).to_have_count(len(ora_exp.antenna_codes))
    assert len(ora_exp.antenna_codes) >= 6
    for idx, (gid, url) in enumerate(ora_exp.antenna_codes):
        expect(links.nth(idx)).to_have_text(gid)
        expect(links.nth(idx)).to_have_attribute("href", url)
        expect(copy_btns.nth(idx)).to_have_attribute("data-code", gid)
    for check_idx in (0, len(ora_exp.antenna_codes) - 1):
        btn = copy_btns.nth(check_idx)
        assert_icon_only_copy_button(btn, f"6-merged copy-code-btn[{check_idx}]")
        clear_clipboard_spy(desktop_page)
        btn.click()
        assert read_clipboard_text(desktop_page).strip() == ora_exp.antenna_codes[check_idx][0]
    assert_no_horizontal_overflow(desktop_page, card)


def test_t2_f6_empty_dir_single_op_graceful_address_fallback(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.empty_dir_single
    sec_exp = expected.primary_section
    open_station(desktop_page, expected)
    addr = get_section(desktop_page, sec_exp.operator_key).get_by_test_id("station-address").inner_text().strip()
    assert sec_exp.formatted_address in addr
    assert not addr.startswith("·"), f"Empty dir must not leave leading separator: {addr!r}"
    assert "undefined" not in addr.lower() and "null" not in addr.lower()


def test_t2_f6_empty_dir_on_shared_site_graceful_address_fallback(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.empty_dir_shared
    sec_exp = expected.primary_section
    open_station(desktop_page, expected)
    addr = get_section(desktop_page, sec_exp.operator_key).get_by_test_id("station-address").inner_text().strip()
    assert sec_exp.formatted_address in addr
    assert not addr.startswith("·"), f"Empty dir on shared site left leading separator: {addr!r}"


def test_t2_f6_copy_coords_scoped_independently_in_shared_site(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.shared_4op
    vf_exp = expected.section("vodafone")
    open_station(desktop_page, expected)
    clear_clipboard_spy(desktop_page)
    get_section(desktop_page, "vodafone").get_by_test_id("copy-coords-btn").click()
    copied = read_clipboard_text(desktop_page).strip()
    assert copied == vf_exp.formatted_coords, f"Expected Vodafone coords {vf_exp.formatted_coords!r}, got {copied!r}"


def test_t2_f6_minetur_links_never_navigate_current_tab(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.merged_6gid_orange
    open_station(desktop_page, expected)
    links = get_section(desktop_page, "orange").get_by_test_id("station-code-link")
    count = links.count()
    assert count >= 6
    for i in range(count):
        link = links.nth(i)
        expect(link).to_have_attribute("target", "_blank")
        rel = (link.get_attribute("rel") or "").lower()
        assert "noopener" in rel and "noreferrer" in rel


def test_t2_f6_long_merged_gids_wrap_without_overflow_on_mobile(
    mobile_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.merged_6gid_orange
    card = open_station(mobile_page, expected)
    links = get_section(mobile_page, "orange").get_by_test_id("station-code-link")
    count = links.count()
    assert count >= 6
    for i in range(count):
        box = links.nth(i).bounding_box()
        assert box is not None and box["x"] + box["width"] <= 391, (
            f"Merged GID link {i} overflows mobile viewport: {box}"
        )
    assert_no_horizontal_overflow(mobile_page, card)


# ===========================================================================
# F7 — Year Extraction & Normalization Boundaries (6 tests)
# ===========================================================================

def test_t2_f7_mmwave_26ghz_sorts_last_within_same_year_2025(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.mmwave_26ghz_orange
    sec_exp = expected.primary_section
    mm_row = next(r for r in sec_exp.frequency_rows if is_mmwave_26ghz_range(r.normalized_freq))
    same_year_expected = [r.normalized_freq for r in sec_exp.frequency_rows if r.oldest_year == mm_row.oldest_year]
    assert len(same_year_expected) >= 2 and same_year_expected[-1] == mm_row.normalized_freq

    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "orange")
    rows = sec.get_by_test_id("frequency-row")
    actual_all = [rows.nth(i).get_attribute("data-freq") for i in range(rows.count())]
    actual_same_year = [f for f in actual_all if f in same_year_expected]
    assert actual_same_year == same_year_expected, (
        f"26 GHz must sort LAST as 26000+ MHz among {mm_row.oldest_year} rows: "
        f"expected {same_year_expected}, got {actual_same_year}"
    )


def test_t2_f7_nineties_year_and_unparseable_ref_fallback(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    target = fixture_catalog.single_movistar
    target_id = target.primary_id

    def _patch_antenas(route: Route) -> None:
        resp = route.fetch()
        payload = json.loads(resp.text())
        for ant in payload.get("antenas", []):
            if ant.get("id") == target_id:
                ant["concesiones"] = [
                    {"ref": "M M -9800123", "freq": "935.10 - 949.90"},
                    {"ref": "C C -2100425", "freq": "2620.00 - 2640.00"},
                    {"ref": "CUSTOMREF", "freq": "778.00 - 788.00"},
                ]
                break
        route.fulfill(
            response=resp,
            body=json.dumps(payload, separators=(",", ":"), ensure_ascii=False),
            content_type="application/json; charset=utf-8",
        )

    page = fresh_context_factory(
        is_mobile=False,
        custom_routes=[("**/data/antenas.json*", _patch_antenas)],
    )
    card = open_station(page, target.deep_link_hash)
    rows = get_section(page, "movistar").get_by_test_id("frequency-row")
    expect(rows).to_have_count(3)
    assert [rows.nth(i).get_attribute("data-freq") for i in range(3)] == [
        "935.10 - 949.90",
        "2620.00 - 2640.00",
        "778.00 - 788.00",
    ]
    expect(rows.nth(0).get_by_test_id("frequency-year-pill")).to_contain_text("1998")
    expect(rows.nth(1).get_by_test_id("frequency-year-pill")).to_contain_text("2021")
    unparseable_text = rows.nth(2).get_by_test_id("frequency-year-pill").inner_text()
    assert "NaN" not in unparseable_text and "undefined" not in unparseable_text.lower()
    assert "NaN" not in card.inner_text()


def test_t2_f7_europe_madrid_utc_midnight_rollover_date(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.single_movistar
    first_row = expected.primary_section.frequency_rows[0]
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    sec.locator(f'[data-testid="frequency-row"][data-freq="{first_row.normalized_freq}"]').click()
    # Dynamically derived in Europe/Madrid (catches UTC-vs-CET off-by-1 day bugs!)
    expect(sec.get_by_test_id("detail-last-seen")).to_have_text(fixture_catalog.active_last_seen_date)


def test_t2_f7_band_code_normalization_on_all_63_das_refs(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.extreme_das_plus62
    big_row = max(expected.primary_section.frequency_rows, key=lambda r: r.extra_count)
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "orange")
    sec.locator(f'[data-testid="frequency-row"][data-freq="{big_row.normalized_freq}"]').click()
    pills = sec.get_by_test_id("declaration-pill")
    expect(pills).to_have_count(len(big_row.declarations))

    first_code = sec.get_by_test_id("detail-band-code").inner_text().strip()
    assert first_code == big_row.declarations[0].code and " " not in first_code

    pills.last.click()
    last_code = sec.get_by_test_id("detail-band-code").inner_text().strip()
    assert last_code == big_row.declarations[-1].code and " " not in last_code


def test_t2_f7_two_digit_year_04_maps_to_2004_not_1904(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.empty_dir_vodafone
    row_2004 = next(r for r in expected.primary_section.frequency_rows if r.oldest_year == 2004)
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "vodafone")
    row_el = sec.locator(f'[data-testid="frequency-row"][data-freq="{row_2004.normalized_freq}"]')
    pill_text = row_el.get_by_test_id("frequency-year-pill").inner_text()
    assert "2004" in pill_text and "1904" not in pill_text


def test_t2_f7_no_nan_or_undefined_in_any_parsed_field(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.mmwave_26ghz_tiebreak_shared
    card = open_station(desktop_page, expected)
    mov_sec = get_section(desktop_page, "movistar")
    mov_sec.get_by_test_id("frequency-row").first.click()
    text = card.inner_text()
    for bad in ("NaN", "undefined", "Invalid Date"):
        assert bad not in text, f"Invalid parsed token {bad!r} appeared in card text"


# ===========================================================================
# F8 — Frequency Table Boundaries (6 tests)
# ===========================================================================

def test_t2_f8_extreme_plus62_no_horizontal_overflow_desktop(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.extreme_das_plus62
    big_row = max(expected.primary_section.frequency_rows, key=lambda r: r.extra_count)
    card = open_station(desktop_page, expected)
    sec = get_section(desktop_page, "orange")
    row_el = sec.locator(f'[data-testid="frequency-row"][data-freq="{big_row.normalized_freq}"]')
    expect(row_el.get_by_test_id("frequency-extra-badge")).to_have_text(f"+{big_row.extra_count}")
    row_el.click()
    expect(sec.get_by_test_id("declaration-pill")).to_have_count(len(big_row.declarations))
    assert_no_horizontal_overflow(desktop_page, card)


def test_t2_f8_extreme_plus62_no_horizontal_overflow_mobile(
    mobile_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.extreme_das_plus62
    big_row = max(expected.primary_section.frequency_rows, key=lambda r: r.extra_count)
    card = open_station(mobile_page, expected)
    sec = get_section(mobile_page, "orange")
    sec.locator(f'[data-testid="frequency-row"][data-freq="{big_row.normalized_freq}"]').click()
    pills = sec.get_by_test_id("declaration-pill")
    expect(pills).to_have_count(len(big_row.declarations))
    assert_no_horizontal_overflow(mobile_page, card)
    pills.last.scroll_into_view_if_needed()
    pills.last.click()
    expect(sec.get_by_test_id("detail-band-code")).to_have_text(big_row.declarations[-1].code)
    assert_no_horizontal_overflow(mobile_page, card)


def test_t2_f8_mixed_active_deleted_with_older_deleted_stays_operator_blue(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.deleted_older_than_active
    mixed_row = next(
        r for r in expected.primary_section.frequency_rows
        if r.has_active and any(not d.is_active for d in r.declarations)
    )
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    row_el = sec.locator(f'[data-testid="frequency-row"][data-freq="{mixed_row.normalized_freq}"]')
    expect(row_el).to_have_attribute("data-status", "active")
    pill = row_el.get_by_test_id("frequency-year-pill")
    expect(pill).to_have_attribute("data-status", "active")
    expect(pill).to_contain_text(str(mixed_row.oldest_year))
    expect(row_el.get_by_test_id("frequency-extra-badge")).to_have_text(f"+{mixed_row.extra_count}")
    bg = get_computed_style_props(pill, ["backgroundColor"])["backgroundColor"]
    assert_operator_color(bg, "movistar", "mixed row with older deleted decl must stay Telefónica blue")


def test_t2_f8_multi_deleted_rows_turn_black_while_active_rows_stay_operator_color(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.deleted_mixed_and_black
    sec_exp = expected.primary_section
    black_rows = [r for r in sec_exp.frequency_rows if not r.has_active]
    active_rows = [r for r in sec_exp.frequency_rows if r.has_active]
    assert len(black_rows) >= 2 and len(active_rows) >= 1

    open_station(desktop_page, expected)
    sec = get_section(desktop_page, sec_exp.operator_key)
    for br in black_rows:
        pill = sec.locator(
            f'[data-testid="frequency-row"][data-freq="{br.normalized_freq}"] [data-testid="frequency-year-pill"]'
        )
        expect(pill).to_have_attribute("data-status", "deleted")
        assert_black_pill_color(
            get_computed_style_props(pill, ["backgroundColor"])["backgroundColor"],
            f"black deleted row {br.normalized_freq}",
        )
    for ar in active_rows:
        pill = sec.locator(
            f'[data-testid="frequency-row"][data-freq="{ar.normalized_freq}"] [data-testid="frequency-year-pill"]'
        )
        expect(pill).to_have_attribute("data-status", "active")
        assert_operator_color(
            get_computed_style_props(pill, ["backgroundColor"])["backgroundColor"],
            sec_exp.operator_key,
            f"active row {ar.normalized_freq}",
        )


def test_t2_f8_empty_concesiones_graceful_fallback_no_rows(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.empty_concesiones
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, expected.primary_section.operator_key)
    expect(sec.get_by_test_id("frequency-row")).to_have_count(0)
    sec_text = normalize_ws(sec.inner_text()).lower()
    assert any(
        hint in sec_text
        for hint in ("sin frecuencias", "sin concesiones", "no hay frecuencias", "ninguna frecuencia", "no constan")
    ), f"Expected readable Spanish empty-concesiones fallback copy, got: {sec_text!r}"


def test_t2_f8_pending_concesiones_undefined_fallback(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    target = fixture_catalog.empty_concesiones
    target_id = target.primary_id

    def _patch_pending(route: Route) -> None:
        resp = route.fetch()
        payload = json.loads(resp.text())
        for ant in payload.get("antenas", []):
            if ant.get("id") == target_id:
                ant.pop("concesiones", None)
                break
        route.fulfill(
            response=resp,
            body=json.dumps(payload, separators=(",", ":"), ensure_ascii=False),
            content_type="application/json; charset=utf-8",
        )

    page = fresh_context_factory(
        is_mobile=False,
        custom_routes=[("**/data/antenas.json*", _patch_pending)],
    )
    open_station(page, target.deep_link_hash)
    sec = get_section(page, target.primary_section.operator_key)
    expect(sec.get_by_test_id("frequency-row")).to_have_count(0)
    sec_text = normalize_ws(sec.inner_text()).lower()
    assert any(
        hint in sec_text
        for hint in ("pendiente", "sin frecuencias", "sin concesiones", "sincroniz", "no disponibles", "no constan")
    ), f"Expected graceful Spanish pending fallback copy, got: {sec_text!r}"


# ===========================================================================
# F9 — Accordion & History Join Boundaries (6 tests)
# ===========================================================================

def test_t2_f9_mixed_row_defaults_to_first_active_and_orders_active_before_deleted(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.deleted_older_than_active
    mixed_row = next(
        r for r in expected.primary_section.frequency_rows
        if r.has_active and any(not d.is_active for d in r.declarations)
    )
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    sec.locator(f'[data-testid="frequency-row"][data-freq="{mixed_row.normalized_freq}"]').click()

    pills = sec.get_by_test_id("declaration-pill")
    expect(pills).to_have_count(len(mixed_row.declarations))

    # Active pills precede deleted pills; pill 0 is default selected
    expected_statuses = ["active" if d.is_active else "deleted" for d in mixed_row.declarations]
    actual_statuses = [pills.nth(i).get_attribute("data-status") for i in range(len(mixed_row.declarations))]
    assert actual_statuses == expected_statuses, f"Expected pill status order {expected_statuses}, got {actual_statuses}"
    expect(pills.nth(0)).to_have_attribute("aria-pressed", "true")
    expect(sec.get_by_test_id("detail-band-code")).to_have_text(mixed_row.declarations[0].code)
    expect(sec.get_by_test_id("detail-last-seen")).to_have_text(mixed_row.declarations[0].last_seen)

    del_idx = expected_statuses.index("deleted")
    del_pill = pills.nth(del_idx)
    assert_black_pill_color(
        get_computed_style_props(del_pill, ["backgroundColor"])["backgroundColor"],
        "deleted declaration selector pill",
    )
    del_pill.click()
    expect(del_pill).to_have_attribute("aria-pressed", "true")
    expect(sec.get_by_test_id("detail-band-code")).to_have_text(mixed_row.declarations[del_idx].code)
    expect(sec.get_by_test_id("detail-last-seen")).to_have_text(mixed_row.declarations[del_idx].last_seen)


def test_t2_f9_reappeared_active_ref_suppressed_no_duplicate_deleted(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    target = fixture_catalog.single_movistar
    single_row = next(r for r in target.primary_section.frequency_rows if r.extra_count == 0)
    active_decl = single_row.declarations[0]

    def _patch_elims(route: Route) -> None:
        resp = route.fetch()
        payload = json.loads(resp.text())
        payload.setdefault("eliminaciones", []).append(
            {
                "id": f"del-freq:synthetic:{target.primary_gid}:{active_decl.code}",
                "tipo": "frecuencia",
                "op": target.primary_section.operator_key,
                "opRaw": target.primary_section.op_raw,
                "codigo": target.primary_gid,
                "antennaId": target.primary_id,
                "codigoBanda": active_decl.raw_code,
                "frecuencia": f"{single_row.normalized_freq} MHz",
                "ubicacion": "TEST",
                "prov": "TEST",
                "scannedAt": "2026-11-28T10:00:00Z",
                "fecha": "28/11/2026 11:00:00",
                "stillExistsInCensus": True,
            }
        )
        route.fulfill(
            response=resp,
            body=json.dumps(payload, separators=(",", ":"), ensure_ascii=False),
            content_type="application/json; charset=utf-8",
        )

    page = fresh_context_factory(
        is_mobile=False,
        custom_routes=[("**/data/eliminaciones.json*", _patch_elims)],
    )
    # Hydrate patched eliminaciones.json first on a station known to display a real deleted row
    open_station(page, fixture_catalog.deleted_pure_black_vodafone)
    # Now inspect target: the synthetic deleted copy of active_decl MUST be suppressed!
    open_station(page, target)
    sec = get_section(page, "movistar")
    row_el = sec.locator(f'[data-testid="frequency-row"][data-freq="{single_row.normalized_freq}"]')
    expect(row_el).to_have_attribute("data-status", "active")
    expect(row_el.get_by_test_id("frequency-extra-badge")).to_have_count(0)
    row_el.click()
    expect(sec.get_by_test_id("frequency-detail-panel")).to_be_visible()
    # AntennaInfoCard hides the redundant declaration selector list when a row has only 1 declaration
    expect(sec.get_by_test_id("declaration-pill")).to_have_count(0)
    expect(sec.get_by_test_id("detail-band-code")).to_contain_text(active_decl.code)
    expect(sec.get_by_test_id("detail-band-code")).not_to_contain_text("eliminada")


def test_t2_f9_multi_deleted_all_black_row_plus1_pill_switching(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    target = fixture_catalog.deleted_pure_black_vodafone
    black_row = next(r for r in target.primary_section.frequency_rows if not r.has_active)
    orig_decl = black_row.declarations[0]
    older_year = (orig_decl.year or 2022) - 4
    older_yy = older_year % 100
    synthetic_ref = f"C C -{older_yy:02d}99999"
    synthetic_clean = f"CC-{older_yy:02d}99999"

    def _patch_elims(route: Route) -> None:
        resp = route.fetch()
        payload = json.loads(resp.text())
        payload.setdefault("eliminaciones", []).append(
            {
                "id": f"del-freq:synthetic-black:{target.primary_gid}:{synthetic_clean}",
                "tipo": "frecuencia",
                "op": target.primary_section.operator_key,
                "opRaw": target.primary_section.op_raw,
                "codigo": target.primary_gid,
                "antennaId": target.primary_id,
                "codigoBanda": synthetic_ref,
                "frecuencia": f"{black_row.normalized_freq} MHz",
                "ubicacion": "TEST",
                "prov": "TEST",
                "scannedAt": "2026-11-20T10:00:00Z",
                "fecha": "20/11/2026 11:00:00",
                "stillExistsInCensus": True,
            }
        )
        route.fulfill(
            response=resp,
            body=json.dumps(payload, separators=(",", ":"), ensure_ascii=False),
            content_type="application/json; charset=utf-8",
        )

    page = fresh_context_factory(
        is_mobile=False,
        custom_routes=[("**/data/eliminaciones.json*", _patch_elims)],
    )
    open_station(page, target)
    sec = get_section(page, "vodafone")
    row_el = sec.locator(f'[data-testid="frequency-row"][data-freq="{black_row.normalized_freq}"]')
    expect(row_el).to_have_attribute("data-status", "deleted")
    expect(row_el.get_by_test_id("frequency-year-pill")).to_contain_text(str(older_year))
    expect(row_el.get_by_test_id("frequency-extra-badge")).to_have_text("+1")
    assert_black_pill_color(
        get_computed_style_props(row_el.get_by_test_id("frequency-year-pill"), ["backgroundColor"])["backgroundColor"],
        "all-deleted +1 black row pill",
    )

    row_el.click()
    pills = sec.get_by_test_id("declaration-pill")
    expect(pills).to_have_count(2)
    expect(pills.nth(0)).to_have_attribute("data-status", "deleted")
    expect(pills.nth(0)).to_have_attribute("aria-pressed", "true")
    expect(sec.get_by_test_id("detail-band-code")).to_have_text(synthetic_clean)
    expect(sec.get_by_test_id("detail-last-seen")).to_have_text("20/11/2026")

    pills.nth(1).click()
    expect(pills.nth(1)).to_have_attribute("data-status", "deleted")
    expect(sec.get_by_test_id("detail-band-code")).to_have_text(orig_decl.code)
    expect(sec.get_by_test_id("detail-last-seen")).to_have_text(orig_decl.last_seen)


def test_t2_f9_missing_novedades_entry_renders_emdash(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.single_movistar
    single_row = next(r for r in expected.primary_section.frequency_rows if r.extra_count == 0)
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    sec.locator(f'[data-testid="frequency-row"][data-freq="{single_row.normalized_freq}"]').click()
    expect(sec.get_by_test_id("detail-first-seen")).to_have_text("—")
    expect(sec.get_by_test_id("detail-last-updated")).to_have_text("—")


def test_t2_f9_switching_expanded_row_no_stale_detail_leak(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.deleted_mixed_and_black_secondary
    sec_exp = expected.primary_section
    mixed_row = next(
        r for r in sec_exp.frequency_rows if r.has_active and any(not d.is_active for d in r.declarations)
    )
    black_row = next(r for r in sec_exp.frequency_rows if not r.has_active)
    del_idx = next(i for i, d in enumerate(mixed_row.declarations) if not d.is_active)

    open_station(desktop_page, expected)
    sec = get_section(desktop_page, sec_exp.operator_key)

    mixed_el = sec.locator(f'[data-testid="frequency-row"][data-freq="{mixed_row.normalized_freq}"]')
    mixed_el.click()
    sec.get_by_test_id("declaration-pill").nth(del_idx).click()
    expect(sec.get_by_test_id("detail-band-code").first).to_have_text(mixed_row.declarations[del_idx].code)

    # Collapse mixed row and expand black row — verify zero stale band code / date carry-over
    mixed_el.click()
    black_el = sec.locator(f'[data-testid="frequency-row"][data-freq="{black_row.normalized_freq}"]')
    black_el.click()
    expect(sec.get_by_test_id("detail-band-code")).to_have_text(black_row.declarations[0].code)
    expect(sec.get_by_test_id("detail-last-seen")).to_have_text(black_row.declarations[0].last_seen)


def test_t2_f9_keyboard_enter_and_space_toggle_frequency_row(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.single_movistar
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    first_row = sec.get_by_test_id("frequency-row").first
    first_row.focus()
    desktop_page.keyboard.press("Enter")
    expect(first_row).to_have_attribute("aria-expanded", "true")
    expect(sec.get_by_test_id("frequency-detail-panel")).to_be_visible()

    desktop_page.keyboard.press("Space")
    expect(first_row).to_have_attribute("aria-expanded", "false")
    expect(sec.get_by_test_id("frequency-detail-panel")).to_have_count(0)


# ===========================================================================
# F10 — Multi-Operator Shared Site Boundaries (6 tests)
# ===========================================================================

def test_t2_f10_five_op_unique_site_exact_order_and_5_jump_pills(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.build_synthetic_5op_card()
    page = fresh_context_factory(
        is_mobile=True,
        custom_routes=[make_synthetic_5op_route(fixture_catalog)],
    )
    card = open_station(page, expected)
    sections = card.get_by_test_id("operator-section")
    expect(sections).to_have_count(5)
    assert [sections.nth(i).get_attribute("data-operator") for i in range(5)] == [
        "movistar",
        "digi",
        "orange",
        "vodafone",
        "otros",
    ]
    nav = card.get_by_test_id("antenna-card-operator-jump")
    expect(nav).to_be_visible()
    jump_btns = nav.locator("button")
    expect(jump_btns).to_have_count(5)
    assert [jump_btns.nth(i).get_attribute("data-testid") for i in range(5)] == [
        "operator-jump-movistar",
        "operator-jump-digi",
        "operator-jump-orange",
        "operator-jump-vodafone",
        "operator-jump-otros",
    ]
    card.get_by_test_id("operator-jump-otros").click()
    page.wait_for_function(
        """() => {
            const el = document.querySelector('#operator-section-otros [data-testid="operator-name"]');
            if (!el) return false;
            const r = el.getBoundingClientRect();
            return r.top >= 0 && r.bottom <= window.innerHeight;
        }""",
        timeout=4000,
    )


def test_t2_f10_two_op_site_hides_quick_jump_nav(
    mobile_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(mobile_page, fixture_catalog.shared_2op_mov_digi)
    sections = card.get_by_test_id("operator-section")
    expect(sections).to_have_count(2)
    assert [sections.nth(i).get_attribute("data-operator") for i in range(2)] == ["movistar", "digi"]
    expect(card.get_by_test_id("antenna-card-operator-jump")).to_have_count(0)


def test_t2_f10_single_op_site_hides_quick_jump_nav(
    mobile_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(mobile_page, fixture_catalog.single_movistar)
    expect(card.get_by_test_id("operator-section")).to_have_count(1)
    expect(card.get_by_test_id("antenna-card-operator-jump")).to_have_count(0)


def test_t2_f10_active_operator_filter_still_shows_all_physical_site_ops(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.shared_4op
    vf_sec = expected.section("vodafone")
    isolate_operator_filter(desktop_page, "vodafone")
    # Opening via the active-filter operator keeps filter strictly locked to Vodafone
    card = open_station(desktop_page, deep_link_hash(vf_sec.gid, vf_sec.antenna_id))
    assert desktop_page.locator("#filter-op-vodafone").get_attribute("aria-pressed") == "true"
    assert desktop_page.locator("#filter-op-movistar").get_attribute("aria-pressed") == "false"
    sections = card.get_by_test_id("operator-section")
    expect(sections).to_have_count(4)
    assert [sections.nth(i).get_attribute("data-operator") for i in range(4)] == [
        "movistar",
        "digi",
        "orange",
        "vodafone",
    ]


def test_t2_f10_digi_always_precedes_orange_and_vodafone(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(desktop_page, fixture_catalog.shared_3op_mov_digi_ora)
    sections = card.get_by_test_id("operator-section")
    ops = [sections.nth(i).get_attribute("data-operator") for i in range(sections.count())]
    assert ops.index("movistar") < ops.index("digi") < ops.index("orange"), f"Wrong operator order: {ops}"


def test_t2_f10_shared_site_maps_and_streetview_use_site_coords(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.shared_4op
    card = open_station(desktop_page, expected)
    maps_href = card.get_by_test_id("action-google-maps").get_attribute("href") or ""
    sv_href = card.get_by_test_id("action-street-view").get_attribute("href") or ""
    m_lat, m_lon = parse_coords_from_url(maps_href)
    s_lat, s_lon = parse_coords_from_url(sv_href)
    assert abs(m_lat - expected.site_lat) < 0.0005 and abs(m_lon - expected.site_lon) < 0.0005
    assert abs(s_lat - expected.site_lat) < 0.0005 and abs(s_lon - expected.site_lon) < 0.0005


# ===========================================================================
# F11 — Bottom Action Bar Boundaries (6 tests)
# ===========================================================================

def test_t2_f11_only_one_site_highlighted_at_a_time(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    first = fixture_catalog.single_movistar
    second = fixture_catalog.single_orange

    card1 = open_station(desktop_page, first)
    card1.get_by_test_id("action-resaltar").click()
    expect(card1.get_by_test_id("action-resaltar")).to_have_attribute("aria-pressed", "true")
    expect(desktop_page.locator("#map-code-highlight-banner")).to_contain_text(f"#{first.primary_gid}")

    card2 = open_station(desktop_page, second)
    expect(card2.get_by_test_id("action-resaltar")).to_have_attribute("aria-pressed", "false")
    card2.get_by_test_id("action-resaltar").click()
    expect(card2.get_by_test_id("action-resaltar")).to_have_attribute("aria-pressed", "true")
    expect(desktop_page.locator("#map-code-highlight-banner")).to_contain_text(f"#{second.primary_gid}")

    # Reopen first station — must NO LONGER be highlighted
    reopened = open_station(desktop_page, first)
    expect(reopened.get_by_test_id("action-resaltar")).to_have_attribute("aria-pressed", "false")


def test_t2_f11_unhighlight_via_filter_banner_syncs_card_button(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(desktop_page, fixture_catalog.single_movistar)
    btn = card.get_by_test_id("action-resaltar")
    btn.click()
    expect(btn).to_have_attribute("aria-pressed", "true")
    desktop_page.locator("#map-code-highlight-dismiss-btn").click()
    expect(btn).to_have_attribute("aria-pressed", "false")
    expect(btn).to_contain_text("RESALTAR")


def test_t2_f11_reopening_highlighted_station_in_mobile_shows_quitar_resaltado(
    mobile_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.single_movistar
    card = open_station(mobile_page, expected)
    card.get_by_test_id("action-resaltar").click()
    expect(card).to_have_count(0)

    reopened = open_station(mobile_page, expected)
    btn = reopened.get_by_test_id("action-resaltar")
    expect(btn).to_have_attribute("aria-pressed", "true")
    expect(btn).to_contain_text("QUITAR RESALTADO")
    btn.click()
    expect(mobile_page.locator("#map-code-highlight-banner")).to_have_count(0)


def test_t2_f11_shared_site_highlight_synced_across_members(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.shared_4op
    vf_sec = expected.section("vodafone")

    card = open_station(desktop_page, expected)
    card.get_by_test_id("action-resaltar").click()
    expect(card.get_by_test_id("action-resaltar")).to_have_attribute("aria-pressed", "true")
    close_station(desktop_page)

    reopened_vf = open_station(desktop_page, deep_link_hash(vf_sec.gid, vf_sec.antenna_id))
    expect(reopened_vf.get_by_test_id("action-resaltar")).to_have_attribute("aria-pressed", "true")


def test_t2_f11_action_bar_buttons_no_overflow_on_360px_mobile(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    page = fresh_context_factory(viewport={"width": 360, "height": 800}, is_mobile=True)
    card = open_station(page, fixture_catalog.single_movistar)
    bar = card.get_by_test_id("antenna-card-actions")
    bar.scroll_into_view_if_needed()
    for testid in ("action-resaltar", "action-google-maps", "action-street-view", "action-share"):
        ctrl = bar.get_by_test_id(testid)
        expect(ctrl).to_be_visible()
        box = ctrl.bounding_box()
        assert box is not None
        assert box["width"] >= 32 and box["height"] >= 32, f"{testid} tap target too small: {box}"
        assert box["x"] >= -1 and box["x"] + box["width"] <= 361, f"{testid} clipped at 360px: {box}"
    assert_no_horizontal_overflow(page, card)


def test_t2_f11_share_deeplink_encodes_special_spanish_characters(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.single_movistar
    assert "Ñ" in expected.primary_id, f"Expected Ñ in primary_id for encoding check: {expected.primary_id!r}"
    card = open_station(desktop_page, expected)
    clear_clipboard_spy(desktop_page)
    card.get_by_test_id("action-share").click()
    copied = read_clipboard_text(desktop_page)
    assert " " not in copied, f"Share URL must percent-encode spaces: {copied!r}"
    params = parse_deeplink_params(copied)
    assert params.get("gid") == expected.primary_gid
    assert params.get("id") == expected.primary_id


# ===========================================================================
# F12 — Theme, View-Mode & Scrollbar Boundaries (6 tests)
# ===========================================================================

def test_t2_f12_dark_mode_black_deleted_pill_has_visible_border_contrast(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.deleted_pure_black_vodafone
    black_row = next(r for r in expected.primary_section.frequency_rows if not r.has_active)
    set_theme(desktop_page, "dark")
    open_station(desktop_page, expected)
    pill = get_section(desktop_page, "vodafone").locator(
        f'[data-testid="frequency-row"][data-freq="{black_row.normalized_freq}"] [data-testid="frequency-year-pill"]'
    )
    expect(pill).to_have_attribute("data-status", "deleted")
    assert_black_pill_color(
        get_computed_style_props(pill, ["backgroundColor"])["backgroundColor"],
        "dark-mode collapsed black pill",
    )
    assert_dark_mode_black_pill_border(pill, "dark-mode collapsed black pill")


def test_t2_f12_dark_mode_expanded_deleted_selector_pill_has_visible_border(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.deleted_older_than_active
    mixed_row = next(
        r for r in expected.primary_section.frequency_rows
        if r.has_active and any(not d.is_active for d in r.declarations)
    )
    set_theme(desktop_page, "dark")
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    sec.locator(f'[data-testid="frequency-row"][data-freq="{mixed_row.normalized_freq}"]').click()
    del_pill = sec.locator('[data-testid="declaration-pill"][data-status="deleted"]').first
    expect(del_pill).to_be_visible()
    assert_black_pill_color(
        get_computed_style_props(del_pill, ["backgroundColor"])["backgroundColor"],
        "dark-mode expanded deleted declaration pill",
    )
    assert_dark_mode_black_pill_border(del_pill, "dark-mode expanded deleted declaration pill")


def test_t2_f12_scrollbar_hidden_on_extreme_plus62_selector_list(
    mobile_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.extreme_das_plus62
    big_row = max(expected.primary_section.frequency_rows, key=lambda r: r.extra_count)
    card = open_station(mobile_page, expected)
    sec = get_section(mobile_page, "orange")
    sec.locator(f'[data-testid="frequency-row"][data-freq="{big_row.normalized_freq}"]').click()
    expect(sec.get_by_test_id("declaration-selector-list")).to_be_visible()
    assert_hidden_vertical_scrollbars(card)


def test_t2_f12_theme_toggle_while_card_open_updates_styles_live(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.single_movistar
    first_row = expected.primary_section.frequency_rows[0]
    card = open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    sec.locator(f'[data-testid="frequency-row"][data-freq="{first_row.normalized_freq}"]').click()
    expect(sec.get_by_test_id("frequency-detail-panel")).to_be_visible()
    assert_yellow_rounded_freq_header(sec)
    assert_no_freq_chevrons(sec)
    assert_frequency_range_mint_styling(
        sec.get_by_test_id("frequency-range-value").first,
        is_dark=False,
        context="live toggle light",
    )

    light_bg = parse_rgba(get_computed_style_props(card, ["backgroundColor"])["backgroundColor"])
    set_theme(desktop_page, "dark")
    expect(card).to_be_visible()
    expect(sec.get_by_test_id("frequency-detail-panel")).to_be_visible()
    dark_bg = parse_rgba(get_computed_style_props(card, ["backgroundColor"])["backgroundColor"])

    assert relative_luminance(*light_bg[:3]) > 0.65
    assert relative_luminance(*dark_bg[:3]) < 0.18
    assert_yellow_rounded_freq_header(sec)
    assert_frequency_range_mint_styling(
        sec.get_by_test_id("frequency-range-value").first,
        is_dark=True,
        context="live toggle dark",
    )

    set_theme(desktop_page, "light")
    restored_bg = parse_rgba(get_computed_style_props(card, ["backgroundColor"])["backgroundColor"])
    assert relative_luminance(*restored_bg[:3]) > 0.65
    assert_frequency_range_mint_styling(
        sec.get_by_test_id("frequency-range-value").first,
        is_dark=False,
        context="live toggle restored light",
    )


def test_t2_f12_view_mode_toggle_while_card_open_preserves_selected_antenna(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    page = fresh_context_factory(viewport={"width": 1280, "height": 800}, is_mobile=False)
    expected = fixture_catalog.shared_3op_mov_digi_ora
    card = open_station(page, expected)
    expect(card).to_have_attribute("data-mobile-fullscreen", "false")
    assert_desktop_topbar_visible(page, card)

    toggle_view_mode(page, target_mobile=True)
    expect(card).to_be_visible()
    expect(card).to_have_attribute("data-mobile-fullscreen", "true")
    assert_mobile_topbar_hidden_and_content_top(page, card)
    expect(card.get_by_test_id("antenna-card-operator-jump")).to_be_visible()
    expect(card.get_by_test_id("operator-section")).to_have_count(3)


def test_t2_f12_dark_mode_persists_across_antenna_switches(
    mobile_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    set_theme(mobile_page, "dark")
    open_station(mobile_page, fixture_catalog.single_movistar)
    expected_del = fixture_catalog.deleted_pure_black_vodafone
    black_row = next(r for r in expected_del.primary_section.frequency_rows if not r.has_active)
    open_station(mobile_page, expected_del)
    assert mobile_page.evaluate("() => document.documentElement.getAttribute('data-theme')") == "dark"
    pill = get_section(mobile_page, "vodafone").locator(
        f'[data-testid="frequency-row"][data-freq="{black_row.normalized_freq}"] [data-testid="frequency-year-pill"]'
    )
    assert_dark_mode_black_pill_border(pill, "persisted dark-mode black pill")


# ===========================================================================
# F16 — Micros Small Cells (Tier 2 re-exports for run_e2e.py)
# ===========================================================================

from tests.e2e.test_micros_e2e import (  # noqa: E402, F401
    test_micros_t2_1900_1920_mhz_and_b1_boundaries_via_route_mock,
    test_micros_t2_concesiones_empty_pending_and_digi_boundaries_via_route_mock,
    test_micros_t2_dynamic_upgrade_adding_b20_removes_micro_status,
    test_micros_t2_post_same_operator_fusion_prevents_false_micros,
    test_micros_t2_real_4900019_micro_isolated_from_0m_4op_macro_site,
    test_micros_t2_real_micro_excluded_from_unico_5g_and_gordoncillo_cascade,
)
