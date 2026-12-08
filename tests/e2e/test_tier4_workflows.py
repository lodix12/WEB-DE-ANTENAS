"""Tier 4: Full End-to-End Real-World User Journey Tests (10 tests).

Executes realistic multi-step desktop and mobile workflows exercising F1–F12
together across real stations, light/dark themes, cross-route transitions,
filters, clipboard/share round-trips, browser Back history, and keyboard nav.
"""

from __future__ import annotations

import re
from typing import Callable

from playwright.sync_api import Page, expect

from tests.e2e.fixtures import FixtureCatalog, deep_link_hash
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
    assert_no_section_separator_bar,
    assert_operator_color,
    assert_orange_square_logo,
    assert_yellow_rounded_freq_header,
    clear_clipboard_spy,
    close_filters_panel_mobile,
    close_sections_drawer,
    close_station,
    get_card,
    get_computed_style_props,
    get_section,
    isolate_operator_filter,
    make_synthetic_5op_route,
    normalize_ws,
    open_filters_panel,
    open_sections_drawer,
    open_station,
    parse_coords_from_url,
    parse_deeplink_params,
    read_clipboard_text,
    reset_filters_and_highlight,
    set_theme,
    toggle_view_mode,
)


def test_t4_desktop_telecom_analyst_deep_inspection_journey(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """Analyst inspects an 8-band 26 GHz Telefónica station end-to-end."""
    expected = fixture_catalog.mmwave_26ghz_single_multi_year
    sec_exp = expected.primary_section
    dup_row = next(r for r in sec_exp.frequency_rows if len(r.declarations) >= 3)
    mm_row = next(r for r in sec_exp.frequency_rows if r.display_freq.endswith("GHz"))

    card = open_station(desktop_page, expected)
    expect(desktop_page.locator(".station-drawer")).to_have_count(0)

    sec = get_section(desktop_page, "movistar")
    expect(sec.get_by_test_id("operator-name")).to_have_text("TELEFÓNICA")
    assert_inline_svg_logo(sec)
    expect(sec.get_by_test_id("station-address")).to_contain_text(sec_exp.formatted_address)
    expect(sec.get_by_test_id("station-coords")).to_contain_text(sec_exp.formatted_coords)

    clear_clipboard_spy(desktop_page)
    sec.get_by_test_id("copy-coords-btn").click()
    assert read_clipboard_text(desktop_page).strip() == sec_exp.formatted_coords

    rows = sec.get_by_test_id("frequency-row")
    expect(rows).to_have_count(len(sec_exp.frequency_rows))
    assert [rows.nth(i).get_attribute("data-freq") for i in range(len(sec_exp.frequency_rows))] == [
        r.normalized_freq for r in sec_exp.frequency_rows
    ]
    expect(
        sec.locator(f'[data-testid="frequency-row"][data-freq="{mm_row.normalized_freq}"] [data-testid="frequency-range-value"]')
    ).to_have_text(mm_row.display_freq)

    # Expand multi-declaration row and cycle through every declaration pill
    sec.locator(f'[data-testid="frequency-row"][data-freq="{dup_row.normalized_freq}"]').click()
    pills = sec.get_by_test_id("declaration-pill")
    expect(pills).to_have_count(len(dup_row.declarations))
    for idx, decl in enumerate(dup_row.declarations):
        pills.nth(idx).click()
        expect(sec.get_by_test_id("detail-band-code")).to_have_text(decl.code)
        expect(sec.get_by_test_id("detail-last-seen")).to_have_text(decl.last_seen)

    # Verify MINETUR, Google Maps & Street View URLs
    expect(sec.get_by_test_id("station-code-link").first).to_have_attribute("href", sec_exp.antenna_codes[0][1])
    m_lat, m_lon = parse_coords_from_url(card.get_by_test_id("action-google-maps").get_attribute("href") or "")
    s_lat, s_lon = parse_coords_from_url(card.get_by_test_id("action-street-view").get_attribute("href") or "")
    assert abs(m_lat - expected.site_lat) < 1e-5 and abs(m_lon - expected.site_lon) < 1e-5
    assert abs(s_lat - expected.site_lat) < 1e-5 and abs(s_lon - expected.site_lon) < 1e-5

    # Highlight, verify banner, unhighlight, then close via Escape
    resaltar = card.get_by_test_id("action-resaltar")
    resaltar.click()
    expect(resaltar).to_have_attribute("aria-pressed", "true")
    expect(desktop_page.locator("#map-code-highlight-banner")).to_contain_text(f"#{expected.primary_gid}")
    resaltar.click()
    expect(desktop_page.locator("#map-code-highlight-banner")).to_have_count(0)

    close_station(desktop_page, method="escape")
    expect(card).to_have_count(0)


def test_t4_mobile_field_technician_highlight_radar_workflow(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    """Field technician on 390x844 inspects card, pins highlight (auto-close), then Back clears radar."""
    expected = fixture_catalog.shared_4op
    page = fresh_context_factory(is_mobile=True, initial_hash="#/")

    card = open_station(page, expected)
    expect(card).to_have_attribute("data-mobile-fullscreen", "true")
    assert_mobile_topbar_hidden_and_content_top(page, card)
    assert_no_section_separator_bar(card)

    # Scroll down to bottom action bar while topbar/close remain hidden on mobile
    bar = card.get_by_test_id("antenna-card-actions")
    bar.scroll_into_view_if_needed()
    expect(card.locator(".antenna-card-topbar")).not_to_be_visible()
    expect(page.get_by_test_id("antenna-card-close")).not_to_be_visible()

    # Tap RESALTAR -> card closes immediately so radar pulses visibly on map
    bar.get_by_test_id("action-resaltar").click()
    expect(card).to_have_count(0, timeout=5000)

    # Confirm highlight active in mobile filters drawer
    open_filters_panel(page)
    banner = page.locator("#map-code-highlight-banner")
    expect(banner).to_be_visible()
    expect(banner).to_contain_text(f"#{expected.primary_gid}")
    expect(banner).to_contain_text("Fija")
    close_filters_panel_mobile(page)

    # Single Back clears permanent highlight while keeping user on map
    page.go_back()
    expect(banner).to_have_count(0, timeout=5000)
    expect(page.locator("canvas.maplibregl-canvas")).to_be_attached()


def test_t4_mobile_5op_shared_mast_exploration_and_share_roundtrip(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    """Mobile user explores 5-op Benavente mast (synthetic B38 macro overlay) with quick-jump and shares deep-link."""
    expected = fixture_catalog.build_synthetic_5op_card()
    otros_exp = expected.section("otros")
    synthetic_routes = [make_synthetic_5op_route(fixture_catalog)]
    page = fresh_context_factory(is_mobile=True, custom_routes=synthetic_routes)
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

    for jump_op in ("digi", "vodafone", "otros"):
        card.get_by_test_id(f"operator-jump-{jump_op}").click()
        page.wait_for_function(
            """(op) => {
                const el = document.querySelector('#operator-section-' + op + ' [data-testid="operator-name"]');
                if (!el) return false;
                const r = el.getBoundingClientRect();
                return r.top >= 0 && r.bottom <= window.innerHeight;
            }""",
            arg=jump_op,
            timeout=4000,
        )

    # Expand Otros frequency row and check band code + opRaw
    otros_sec = get_section(page, "otros")
    expect(otros_sec.get_by_test_id("operator-name")).to_contain_text(otros_exp.op_raw)
    otros_row0 = otros_exp.frequency_rows[0]
    otros_sec.locator(f'[data-testid="frequency-row"][data-freq="{otros_row0.normalized_freq}"]').click()
    expect(otros_sec.get_by_test_id("detail-band-code")).to_have_text(otros_row0.declarations[0].code)

    # Copy share URL and reopen identical 5-op card in a fresh mobile tab
    clear_clipboard_spy(page)
    card.get_by_test_id("action-share").scroll_into_view_if_needed()
    card.get_by_test_id("action-share").click()
    share_url = read_clipboard_text(page).strip()

    tab2 = fresh_context_factory(
        is_mobile=True,
        full_url=share_url,
        custom_routes=synthetic_routes,
    )
    tab2_card = get_card(tab2)
    expect(tab2_card).to_be_visible(timeout=20_000)
    expect(tab2_card.get_by_test_id("operator-section")).to_have_count(5)
    expect(get_section(tab2, "otros").get_by_test_id("operator-name")).to_contain_text(otros_exp.op_raw)


def test_t4_deleted_and_mixed_history_audit_in_dark_mode(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """User audits mixed active+deleted and pure-black deleted stations in dark mode."""
    mixed_card_exp = fixture_catalog.deleted_older_than_active
    mixed_row = next(
        r for r in mixed_card_exp.primary_section.frequency_rows
        if r.has_active and any(not d.is_active for d in r.declarations)
    )
    del_idx = next(i for i, d in enumerate(mixed_row.declarations) if not d.is_active)

    black_card_exp = fixture_catalog.deleted_pure_black_vodafone
    black_row = next(r for r in black_card_exp.primary_section.frequency_rows if not r.has_active)

    set_theme(desktop_page, "dark")

    # 1. Mixed station where deleted 2007 is older than active 2016/2026
    open_station(desktop_page, mixed_card_exp)
    mov_sec = get_section(desktop_page, "movistar")
    assert_yellow_rounded_freq_header(mov_sec)
    assert_no_freq_chevrons(mov_sec)
    assert_frequency_range_mint_styling(
        mov_sec.get_by_test_id("frequency-range-value").first,
        is_dark=True,
        context="dark-mode mixed station freq value",
    )
    row_el = mov_sec.locator(f'[data-testid="frequency-row"][data-freq="{mixed_row.normalized_freq}"]')
    expect(row_el.get_by_test_id("frequency-year-pill")).to_contain_text(str(mixed_row.oldest_year))
    expect(row_el.get_by_test_id("frequency-extra-badge")).to_have_text(f"+{mixed_row.extra_count}")
    assert_operator_color(
        get_computed_style_props(row_el.get_by_test_id("frequency-year-pill"), ["backgroundColor"])["backgroundColor"],
        "movistar",
        "dark-mode mixed row",
    )
    row_el.click()
    pills = mov_sec.get_by_test_id("declaration-pill")
    expect(pills.nth(0)).to_have_attribute("aria-pressed", "true")
    expect(pills.nth(0)).to_have_attribute("data-status", "active")
    assert_dark_mode_black_pill_border(pills.nth(del_idx), "dark-mode mixed deleted pill")
    pills.nth(del_idx).click()
    expect(mov_sec.get_by_test_id("detail-band-code")).to_have_text(mixed_row.declarations[del_idx].code)
    expect(mov_sec.get_by_test_id("detail-last-seen")).to_have_text(mixed_row.declarations[del_idx].last_seen)

    # 2. Switch to pure-black Vodafone deleted row in dark mode
    open_station(desktop_page, black_card_exp)
    vf_sec = get_section(desktop_page, "vodafone")
    vf_del_row = vf_sec.locator(f'[data-testid="frequency-row"][data-freq="{black_row.normalized_freq}"]')
    vf_del_pill = vf_del_row.get_by_test_id("frequency-year-pill")
    assert_black_pill_color(
        get_computed_style_props(vf_del_pill, ["backgroundColor"])["backgroundColor"],
        "dark-mode pure-black Vodafone row",
    )
    assert_dark_mode_black_pill_border(vf_del_pill, "dark-mode pure-black Vodafone row")
    vf_del_row.click()
    expect(vf_sec.get_by_test_id("detail-last-seen")).to_have_text(black_row.declarations[0].last_seen)

    # 3. Return to light mode, verify #41FFBA dark rounded pill, and close via X
    set_theme(desktop_page, "light")
    assert_frequency_range_mint_styling(
        vf_sec.get_by_test_id("frequency-range-value").first,
        is_dark=False,
        context="light-mode restored Vodafone freq value",
    )
    close_station(desktop_page, method="button")


def test_t4_unico_rmr_and_cartel_5g_subsidy_verification_journey(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """User verifies UNICO Fase 1, UNICO Fase 2, 5G RMR (m & km), and Cartel 5G exclusion."""
    # UNICO Fase 1
    f1 = fixture_catalog.unico_fase1
    card = open_station(desktop_page, f1)
    badge = card.get_by_test_id("unico-5g-badge")
    expect(badge).to_be_visible()
    assert "FASE 1" in normalize_ws(badge.inner_text()).upper()
    expect(desktop_page.locator("#station-unico-card")).to_have_count(0)
    before = card.locator("*").count()
    badge.click()
    assert card.locator("*").count() == before

    # UNICO Fase 2
    f2 = fixture_catalog.unico_fase2
    card = open_station(desktop_page, f2)
    expect(card.get_by_test_id("unico-5g-badge")).to_be_visible()
    assert "FASE 2" in normalize_ws(card.get_by_test_id("unico-5g-badge").inner_text()).upper()

    # 5G RMR (meters + km)
    rmr_m = fixture_catalog.rmr_meters
    card = open_station(desktop_page, rmr_m)
    rmr_badge = card.get_by_test_id("rmr-5g-badge")
    expect(rmr_badge).to_be_visible()
    assert f"Distancia {rmr_m.primary_section.rmr_distance_text}" in normalize_ws(rmr_badge.inner_text())

    rmr_km = fixture_catalog.rmr_km
    card = open_station(desktop_page, rmr_km)
    assert f"Distancia {rmr_km.primary_section.rmr_distance_text}" in normalize_ws(
        card.get_by_test_id("rmr-5g-badge").inner_text()
    )

    # Cartel 5G near UNICO (must show Cartel 5G only, NO UNICO/RMR, plus novedades first_seen)
    cartel = fixture_catalog.cartel_5g_near_unico
    nov_row = next(
        r for r in cartel.primary_section.frequency_rows if any(d.first_seen != "—" for d in r.declarations)
    )
    nov_idx = next(i for i, d in enumerate(nov_row.declarations) if d.first_seen != "—")
    card = open_station(desktop_page, cartel)
    expect(card.get_by_test_id("cartel-5g-badge")).to_be_visible()
    expect(card.get_by_test_id("unico-5g-badge")).to_have_count(0)
    expect(card.get_by_test_id("rmr-5g-badge")).to_have_count(0)
    mov_sec = get_section(desktop_page, "movistar")
    mov_sec.locator(f'[data-testid="frequency-row"][data-freq="{nov_row.normalized_freq}"]').click()
    mov_sec.get_by_test_id("declaration-pill").nth(nov_idx).click()
    expect(mov_sec.get_by_test_id("detail-first-seen")).to_have_text(nov_row.declarations[nov_idx].first_seen)


def test_t4_extreme_das_stress_and_merged_gids_mobile_workflow(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    """Mobile user stress-tests +62 Valencia DAS and 6-merged-GID station, then exits via Back."""
    das = fixture_catalog.extreme_das_plus62
    big_row = max(das.primary_section.frequency_rows, key=lambda r: r.extra_count)
    merged6 = fixture_catalog.merged_6gid_orange
    ora6_exp = merged6.section("orange")

    page = fresh_context_factory(is_mobile=True, initial_hash="#/")
    card = open_station(page, das)
    assert_mobile_topbar_hidden_and_content_top(page, card)
    ora_sec = get_section(page, "orange")
    assert_orange_square_logo(ora_sec)
    ora_sec.locator(f'[data-testid="frequency-row"][data-freq="{big_row.normalized_freq}"]').click()
    pills = ora_sec.get_by_test_id("declaration-pill")
    expect(pills).to_have_count(len(big_row.declarations))
    assert_no_horizontal_overflow(page, card)
    assert_hidden_vertical_scrollbars(card)
    pills.last.scroll_into_view_if_needed()
    pills.last.click()
    expect(ora_sec.get_by_test_id("detail-band-code")).to_have_text(big_row.declarations[-1].code)

    # Switch to 6-merged-GID station and verify links + per-code copy buttons wrap cleanly & match correspondence
    card = open_station(page, merged6)
    ora6_sec = get_section(page, "orange")
    links = ora6_sec.get_by_test_id("station-code-link")
    copy_btns = ora6_sec.get_by_test_id("copy-code-btn")
    expect(links).to_have_count(len(ora6_exp.antenna_codes))
    expect(copy_btns).to_have_count(len(ora6_exp.antenna_codes))
    assert_icon_only_copy_button(copy_btns.first, "mobile merged copy-code-btn")
    clear_clipboard_spy(page)
    copy_btns.first.click()
    assert read_clipboard_text(page).strip() == ora6_exp.antenna_codes[0][0]
    assert_no_horizontal_overflow(page, card)
    ora6_sec.get_by_test_id("frequency-row").first.click()
    corr = ora6_sec.get_by_test_id("detail-antenna-correspondence").inner_text()
    for gid, _url in ora6_exp.antenna_codes:
        assert gid in corr

    page.go_back()
    expect(card).to_have_count(0, timeout=5000)


def test_t4_cross_route_novedades_to_map_card_and_back(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    """User starts on #/novedades, jumps into map AntennaInfoCard, inspects novedad, navigates to #/eliminaciones."""
    page = fresh_context_factory(is_mobile=False, initial_hash="#/novedades", wait_ready=False)
    links = page.locator('a[href*="gid="]')
    expect(links.first).to_be_visible(timeout=20_000)

    # Pick a visible link corresponding to a live station with a frequency novedad
    chosen_idx = 0
    chosen_gid = ""
    chosen_id = ""
    for idx in range(min(links.count(), 50)):
        href = links.nth(idx).get_attribute("href") or ""
        params = parse_deeplink_params(href)
        gid = params.get("gid", "")
        if gid in fixture_catalog.live_novedad_freq_gids:
            chosen_idx = idx
            chosen_gid = gid
            chosen_id = params.get("id", "")
            break
    if not chosen_gid:
        for idx in range(min(links.count(), 50)):
            href = links.nth(idx).get_attribute("href") or ""
            params = parse_deeplink_params(href)
            gid = params.get("gid", "")
            if gid in fixture_catalog.by_gid:
                chosen_idx = idx
                chosen_gid = gid
                chosen_id = params.get("id", "")
                break
    assert chosen_gid, "Expected at least one live station deep-link on #/novedades"

    links.nth(chosen_idx).click()
    card = get_card(page)
    expect(card).to_be_visible(timeout=30_000)

    # If the opened station has a frequency novedad, expand it and verify DD/MM/YYYY date
    if chosen_id and chosen_id in fixture_catalog.by_id:
        expected_opened = fixture_catalog.build_card_for_id(chosen_id)
    else:
        expected_opened = fixture_catalog.build_card_for_gid(chosen_gid)
    for sec_exp in expected_opened.sections:
        nov_row = next(
            (r for r in sec_exp.frequency_rows if any(d.first_seen != "—" for d in r.declarations)),
            None,
        )
        if nov_row is not None:
            nov_idx = next(i for i, d in enumerate(nov_row.declarations) if d.first_seen != "—")
            sec_loc = get_section(page, sec_exp.operator_key)
            sec_loc.locator(f'[data-testid="frequency-row"][data-freq="{nov_row.normalized_freq}"]').click()
            sec_loc.get_by_test_id("declaration-pill").nth(nov_idx).click()
            expect(sec_loc.get_by_test_id("detail-first-seen")).to_have_text(
                re.compile(r"^\d{2}/\d{2}/\d{4}$"),
                timeout=15_000,
            )
            break

    close_station(page, method="button")
    open_sections_drawer(page)
    page.locator('#sections-drawer a[href*="eliminaciones"]').first.click()
    page.wait_for_function("() => window.location.hash.startsWith('#/eliminaciones')", timeout=20_000)
    expect(page.locator("#eliminaciones-table")).to_be_visible(timeout=20_000)
    expect(page.locator("#eliminaciones-table tbody tr").first).to_be_visible(timeout=20_000)


def test_t4_responsive_view_mode_and_theme_switching_mid_session(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    """User switches theme and desktop<->mobile view-mode mid-session while inspecting a 3-op shared site."""
    expected = fixture_catalog.shared_3op_mov_digi_ora
    page = fresh_context_factory(viewport={"width": 1280, "height": 800}, is_mobile=False)

    card = open_station(page, expected)
    expect(card).to_have_attribute("data-mobile-fullscreen", "false")
    assert_desktop_topbar_visible(page, card)
    digi_sec = get_section(page, "digi")
    digi_sec.get_by_test_id("frequency-row").first.click()
    expect(digi_sec.get_by_test_id("frequency-detail-panel")).to_be_visible()

    # Toggle dark mode + mobile view mode while card stays open
    set_theme(page, "dark")
    toggle_view_mode(page, target_mobile=True)
    expect(card).to_have_attribute("data-mobile-fullscreen", "true")
    assert_mobile_topbar_hidden_and_content_top(page, card)
    expect(card.get_by_test_id("antenna-card-operator-jump")).to_be_visible()
    assert page.evaluate("() => document.documentElement.getAttribute('data-theme')") == "dark"
    assert_frequency_range_mint_styling(
        digi_sec.get_by_test_id("frequency-range-value").first,
        is_dark=True,
        context="dark mobile mid-session freq value",
    )

    # RESALTAR in mobile mode auto-closes card
    card.get_by_test_id("action-resaltar").scroll_into_view_if_needed()
    card.get_by_test_id("action-resaltar").click()
    expect(card).to_have_count(0, timeout=5000)

    # Switch back to desktop view, ensure sections drawer & backdrop are closed, then reopen station
    toggle_view_mode(page, target_mobile=False, close_drawer=True)
    close_sections_drawer(page)
    expect(page.locator("#sections-drawer.is-open")).to_have_count(0, timeout=4000)
    expect(page.locator(".sections-backdrop.is-open")).to_have_count(0, timeout=4000)
    reopened = open_station(page, expected)
    expect(reopened).to_have_attribute("data-mobile-fullscreen", "false")
    assert_desktop_topbar_visible(page, reopened)
    resaltar = reopened.get_by_test_id("action-resaltar")
    expect(resaltar).to_have_attribute("aria-pressed", "true")
    expect(resaltar).to_contain_text("QUITAR RESALTADO")
    resaltar.click()
    expect(resaltar).to_have_attribute("aria-pressed", "false")


def test_t4_filtered_map_shared_site_and_empty_data_resilience(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """User filters map to Vodafone-only, opens 4-op site, then navigates through edge stations cleanly."""
    shared = fixture_catalog.shared_4op
    vf_sec = shared.section("vodafone")

    isolate_operator_filter(desktop_page, "vodafone")
    card = open_station(desktop_page, deep_link_hash(vf_sec.gid, vf_sec.antenna_id))
    sections = card.get_by_test_id("operator-section")
    expect(sections).to_have_count(4)
    assert [sections.nth(i).get_attribute("data-operator") for i in range(4)] == [
        "movistar",
        "digi",
        "orange",
        "vodafone",
    ]

    # Empty dir station
    empty_dir = fixture_catalog.empty_dir_single
    open_station(desktop_page, empty_dir)
    addr = get_section(desktop_page, empty_dir.primary_section.operator_key).get_by_test_id("station-address").inner_text().strip()
    assert empty_dir.primary_section.formatted_address in addr and not addr.startswith("·")

    # Empty concesiones station
    empty_conc = fixture_catalog.empty_concesiones
    open_station(desktop_page, empty_conc)
    expect(get_section(desktop_page, empty_conc.primary_section.operator_key).get_by_test_id("frequency-row")).to_have_count(0)

    # Close and navigate to nonexistent deep-link -> stays gracefully closed
    close_station(desktop_page)
    open_station(desktop_page, "#/?gid=NOPE_999&id=NOPE_ID", expect_card=False)
    expect(get_card(desktop_page)).to_have_count(0)

    reset_filters_and_highlight(desktop_page)


def test_t4_keyboard_accessibility_full_session(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    """Keyboard-only user inspects dialog, expands row via Enter, switches pill via Tab+Enter, collapses via Space, exits via Escape."""
    expected = fixture_catalog.single_movistar
    dup_row = next(r for r in expected.primary_section.frequency_rows if len(r.declarations) >= 3)

    card = open_station(desktop_page, expected)
    expect(card).to_have_attribute("role", "dialog")
    expect(card).to_have_attribute("aria-label", "Información de la antena")

    sec = get_section(desktop_page, "movistar")
    row_btn = sec.locator(f'[data-testid="frequency-row"][data-freq="{dup_row.normalized_freq}"]')
    row_btn.focus()
    desktop_page.keyboard.press("Enter")
    expect(row_btn).to_have_attribute("aria-expanded", "true")
    expect(sec.get_by_test_id("detail-band-code")).to_have_text(dup_row.declarations[0].code)

    # Tab into declaration pills until the 2nd declaration pill receives focus, then activate with Enter
    second_pill = sec.get_by_test_id("declaration-pill").nth(1)
    focused_second = False
    for _ in range(10):
        desktop_page.keyboard.press("Tab")
        if second_pill.evaluate("el => el === document.activeElement"):
            focused_second = True
            break
    assert focused_second, "Expected keyboard Tab navigation to reach second declaration pill"

    desktop_page.keyboard.press("Enter")
    expect(second_pill).to_have_attribute("aria-pressed", "true")
    expect(sec.get_by_test_id("detail-band-code")).to_have_text(dup_row.declarations[1].code)

    # Return focus to row button, collapse via Space, then close card via Escape
    row_btn.focus()
    desktop_page.keyboard.press("Space")
    expect(row_btn).to_have_attribute("aria-expanded", "false")
    expect(sec.get_by_test_id("frequency-detail-panel")).to_have_count(0)

    desktop_page.keyboard.press("Escape")
    expect(card).to_have_count(0)


# ===========================================================================
# F16 — Micros Small Cells (Tier 4 re-export for run_e2e.py)
# ===========================================================================

from tests.e2e.test_micros_e2e import (  # noqa: E402, F401
    test_micros_t4_full_micros_analyst_workflow_filters_3op_union_search_and_reset,
)
