"""Tier 3: Pairwise Cross-Feature Interaction E2E Tests (18 tests).

Verifies non-trivial interactions across feature boundaries:
- Mobile fullscreen history + RESALTAR replaceState + single Back clearing highlight
- Share deep-link clipboard -> fresh browser context round-trip
- Active operator filter lock + shared < 18 m site + mobile quick-jump
- Dark mode + mixed active/deleted accordion + visible black-pill border contrast
- Manual desktop<->mobile view-mode toggle parity with RESALTAR auto-close
- Shared site with simultaneous UNICO Fase 2 + Fase 1 + unsubsidized sections
- 4-op site combining novedades.json + eliminaciones.json on one operator section
- Independent accordions across stacked operator sections, and more.
"""

from __future__ import annotations

from typing import Callable

from playwright.sync_api import Page, expect

from tests.e2e.fixtures import FixtureCatalog, deep_link_hash, is_mmwave_26ghz_range
from tests.e2e.helpers import (
    assert_actions_below_last_section,
    assert_black_pill_color,
    assert_dark_mode_black_pill_border,
    assert_icon_only_copy_button,
    assert_no_horizontal_overflow,
    assert_no_section_separator_bar,
    assert_operator_color,
    assert_orange_square_logo,
    clear_clipboard_spy,
    close_filters_panel_mobile,
    get_card,
    get_computed_style_props,
    get_section,
    isolate_operator_filter,
    make_synthetic_5op_route,
    normalize_ws,
    open_filters_panel,
    open_station,
    parse_deeplink_params,
    parse_rgba,
    read_clipboard_text,
    relative_luminance,
    set_theme,
    toggle_view_mode,
    wait_for_lazy_signals,
)


def test_t3_mobile_resaltar_replaces_history_and_back_clears_highlight(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.single_movistar
    page = fresh_context_factory(is_mobile=True, initial_hash="#/")
    card = open_station(page, expected)
    expect(card).to_have_attribute("data-mobile-fullscreen", "true")

    # Activating RESALTAR inside mobile fullscreen upgrades top history entry in-place & closes card
    card.get_by_test_id("action-resaltar").click()
    expect(card).to_have_count(0, timeout=5000)

    open_filters_panel(page)
    banner = page.locator("#map-code-highlight-banner")
    expect(banner).to_be_visible()
    expect(banner).to_contain_text(f"#{expected.primary_gid}")
    close_filters_panel_mobile(page)

    # Single browser Back pops __webAntenasPinnedHighlight and clears highlight while staying on map
    page.go_back()
    expect(banner).to_have_count(0, timeout=5000)
    assert "#/" in page.url and "#/novedades" not in page.url
    expect(page.locator("canvas.maplibregl-canvas")).to_be_attached()


def test_t3_share_button_url_reopens_exact_card_in_fresh_tab(
    desktop_page: Page,
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.merged_2gid_vodafone
    sec_exp = expected.primary_section
    card = open_station(desktop_page, expected)
    clear_clipboard_spy(desktop_page)
    card.get_by_test_id("action-share").click()
    copied_url = read_clipboard_text(desktop_page).strip()
    assert "#/" in copied_url

    fresh_page = fresh_context_factory(is_mobile=False, full_url=copied_url)
    fresh_card = get_card(fresh_page)
    expect(fresh_card).to_be_visible(timeout=20_000)
    vf_sec = get_section(fresh_page, "vodafone")
    expect(vf_sec.get_by_test_id("operator-name")).to_have_text("VODAFONE")
    links = vf_sec.get_by_test_id("station-code-link")
    expect(links).to_have_count(len(sec_exp.antenna_codes))
    for idx, (gid, href) in enumerate(sec_exp.antenna_codes):
        expect(links.nth(idx)).to_have_text(gid)
        expect(links.nth(idx)).to_have_attribute("href", href)
    expect(vf_sec.get_by_test_id("frequency-row")).to_have_count(len(sec_exp.frequency_rows))


def test_t3_operator_filter_active_plus_shared_site_quick_jump_mobile(
    mobile_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.shared_4op
    ora_sec = expected.section("orange")

    isolate_operator_filter(mobile_page, "orange")
    card = open_station(mobile_page, deep_link_hash(ora_sec.gid, ora_sec.antenna_id))
    expect(mobile_page.locator("#filter-op-orange")).to_have_attribute("aria-pressed", "true")
    expect(mobile_page.locator("#filter-op-movistar")).to_have_attribute("aria-pressed", "false")

    sections = card.get_by_test_id("operator-section")
    expect(sections).to_have_count(4)
    assert [sections.nth(i).get_attribute("data-operator") for i in range(4)] == [
        "movistar",
        "digi",
        "orange",
        "vodafone",
    ]
    nav = card.get_by_test_id("antenna-card-operator-jump")
    expect(nav).to_be_visible()
    expect(nav.locator("button")).to_have_count(4)
    card.get_by_test_id("operator-jump-digi").click()
    mobile_page.wait_for_function(
        """() => {
            const el = document.querySelector('#operator-section-digi [data-testid="operator-name"]');
            if (!el) return false;
            const r = el.getBoundingClientRect();
            return r.top >= 0 && r.bottom <= window.innerHeight;
        }""",
        timeout=4000,
    )


def test_t3_dark_mode_plus_mixed_active_deleted_accordion(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.deleted_older_than_active
    mixed_row = next(
        r for r in expected.primary_section.frequency_rows
        if r.has_active and any(not d.is_active for d in r.declarations)
    )
    del_idx = next(i for i, d in enumerate(mixed_row.declarations) if not d.is_active)

    set_theme(desktop_page, "dark")
    open_station(desktop_page, expected)
    sec = get_section(desktop_page, "movistar")
    row_el = sec.locator(f'[data-testid="frequency-row"][data-freq="{mixed_row.normalized_freq}"]')
    collapsed_pill = row_el.get_by_test_id("frequency-year-pill")
    expect(collapsed_pill).to_have_attribute("data-status", "active")
    expect(collapsed_pill).to_contain_text(str(mixed_row.oldest_year))
    assert_operator_color(
        get_computed_style_props(collapsed_pill, ["backgroundColor"])["backgroundColor"],
        "movistar",
        "dark-mode mixed collapsed pill",
    )

    row_el.click()
    pills = sec.get_by_test_id("declaration-pill")
    for idx, decl in enumerate(mixed_row.declarations):
        bg = get_computed_style_props(pills.nth(idx), ["backgroundColor"])["backgroundColor"]
        if decl.is_active:
            assert_operator_color(bg, "movistar", f"dark-mode active decl pill {idx}")
        else:
            assert_black_pill_color(bg, f"dark-mode deleted decl pill {idx}")
            assert_dark_mode_black_pill_border(pills.nth(idx), f"dark-mode deleted decl pill {idx}")

    pills.nth(del_idx).click()
    expect(sec.get_by_test_id("detail-band-code")).to_have_text(mixed_row.declarations[del_idx].code)
    expect(sec.get_by_test_id("detail-last-seen")).to_have_text(mixed_row.declarations[del_idx].last_seen)


def test_t3_mobile_fullscreen_plus_extreme_62_declarations_and_escape(
    mobile_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.extreme_das_plus62
    big_row = max(expected.primary_section.frequency_rows, key=lambda r: r.extra_count)
    card = open_station(mobile_page, expected)
    expect(card).to_have_attribute("data-mobile-fullscreen", "true")

    sec = get_section(mobile_page, "orange")
    sec.locator(f'[data-testid="frequency-row"][data-freq="{big_row.normalized_freq}"]').click()
    pills = sec.get_by_test_id("declaration-pill")
    total = len(big_row.declarations)
    expect(pills).to_have_count(total)

    for idx in (0, total // 2, total - 1):
        pills.nth(idx).scroll_into_view_if_needed()
        pills.nth(idx).click()
        code = sec.get_by_test_id("detail-band-code").inner_text().strip()
        assert code == big_row.declarations[idx].code and " " not in code
        assert_no_horizontal_overflow(mobile_page, card)

    mobile_page.keyboard.press("Escape")
    expect(card).to_have_count(0)


def test_t3_manual_mobile_mode_on_desktop_triggers_resaltar_autoclose(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.single_movistar
    page = fresh_context_factory(viewport={"width": 1280, "height": 800}, is_mobile=False)
    toggle_view_mode(page, target_mobile=True)

    card = open_station(page, expected)
    expect(card).to_have_attribute("data-mobile-fullscreen", "true")
    card.get_by_test_id("action-resaltar").click()
    expect(card).to_have_count(0, timeout=5000)

    open_filters_panel(page)
    expect(page.locator("#map-code-highlight-banner")).to_contain_text(f"#{expected.primary_gid}")


def test_t3_manual_desktop_mode_on_mobile_keeps_card_open_on_resaltar(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.single_movistar
    page = fresh_context_factory(viewport={"width": 390, "height": 844}, is_mobile=True)
    toggle_view_mode(page, target_mobile=False)

    card = open_station(page, expected)
    expect(card).to_have_attribute("data-mobile-fullscreen", "false")
    btn = card.get_by_test_id("action-resaltar")
    btn.click()
    expect(card).to_be_visible()
    expect(btn).to_have_attribute("aria-pressed", "true")
    expect(btn).to_contain_text("QUITAR RESALTADO")


def test_t3_shared_site_independent_accordions_across_operators(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.deleted_mixed_merged_vodafone
    mov_exp = expected.section("movistar")
    vf_exp = expected.section("vodafone")
    vf_mixed = next(
        r for r in vf_exp.frequency_rows if r.has_active and any(not d.is_active for d in r.declarations)
    )
    vf_del_idx = next(i for i, d in enumerate(vf_mixed.declarations) if not d.is_active)

    open_station(desktop_page, expected)
    mov_sec = get_section(desktop_page, "movistar")
    vf_sec = get_section(desktop_page, "vodafone")

    mov_row0 = mov_exp.frequency_rows[0]
    mov_sec.locator(f'[data-testid="frequency-row"][data-freq="{mov_row0.normalized_freq}"]').click()
    expect(mov_sec.get_by_test_id("detail-band-code")).to_have_text(mov_row0.declarations[0].code)

    vf_sec.locator(f'[data-testid="frequency-row"][data-freq="{vf_mixed.normalized_freq}"]').click()
    vf_sec.get_by_test_id("declaration-pill").nth(vf_del_idx).click()
    expect(vf_sec.get_by_test_id("detail-band-code")).to_have_text(vf_mixed.declarations[vf_del_idx].code)
    expect(vf_sec.get_by_test_id("detail-last-seen")).to_have_text(vf_mixed.declarations[vf_del_idx].last_seen)

    # Movistar's expanded panel remains intact and uncorrupted
    expect(mov_sec.get_by_test_id("detail-band-code")).to_have_text(mov_row0.declarations[0].code)


def test_t3_shared_site_mixed_unico_fase2_fase1_and_none_on_one_card(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.unico_shared_mixed_fases
    open_station(desktop_page, expected)
    seen_fases: set[int] = set()
    saw_none = False
    for sec_exp in expected.sections:
        sec = get_section(desktop_page, sec_exp.operator_key)
        if sec_exp.unico_fase is not None:
            badge = sec.get_by_test_id("unico-5g-badge")
            expect(badge).to_be_visible()
            txt = normalize_ws(badge.inner_text())
            assert f"FASE {sec_exp.unico_fase}" in txt.upper(), f"Expected Fase {sec_exp.unico_fase}, got {txt!r}"
            assert sec_exp.unico_distance_text is not None
            assert f"Distancia {sec_exp.unico_distance_text}" in txt
            seen_fases.add(sec_exp.unico_fase)
        else:
            expect(sec.get_by_test_id("unico-5g-badge")).to_have_count(0)
            saw_none = True
    assert seen_fases == {1, 2} and saw_none


def test_t3_novedades_and_eliminaciones_combo_on_4op_site(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.novedad_and_deleted_combo
    ora_exp = expected.section("orange")
    nov_row = next(r for r in ora_exp.frequency_rows if any(d.first_seen != "—" for d in r.declarations))
    nov_idx = next(i for i, d in enumerate(nov_row.declarations) if d.first_seen != "—")
    del_row = next(r for r in ora_exp.frequency_rows if any(not d.is_active for d in r.declarations))
    del_idx = next(i for i, d in enumerate(del_row.declarations) if not d.is_active)

    card = open_station(desktop_page, expected)
    sections = card.get_by_test_id("operator-section")
    assert [sections.nth(i).get_attribute("data-operator") for i in range(sections.count())] == expected.operator_order

    ora_sec = get_section(desktop_page, "orange")
    # Verify novedades.json join on Orange section
    nov_el = ora_sec.locator(f'[data-testid="frequency-row"][data-freq="{nov_row.normalized_freq}"]')
    nov_el.click()
    ora_sec.get_by_test_id("declaration-pill").nth(nov_idx).click()
    expect(ora_sec.get_by_test_id("detail-first-seen")).to_have_text(nov_row.declarations[nov_idx].first_seen)
    expect(ora_sec.get_by_test_id("detail-last-seen")).to_have_text(fixture_catalog.active_last_seen_date)
    nov_el.click()

    # Verify eliminaciones.json join on same Orange section
    del_el = ora_sec.locator(f'[data-testid="frequency-row"][data-freq="{del_row.normalized_freq}"]')
    del_el.click()
    ora_sec.get_by_test_id("declaration-pill").nth(del_idx).click()
    expect(ora_sec.get_by_test_id("detail-band-code")).to_have_text(del_row.declarations[del_idx].code)
    expect(ora_sec.get_by_test_id("detail-last-seen")).to_have_text(del_row.declarations[del_idx].last_seen)


def test_t3_eliminaciones_route_and_live_black_deleted_row_parity(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.deleted_pure_black_vodafone
    black_row = next(r for r in expected.primary_section.frequency_rows if not r.has_active)

    page = fresh_context_factory(is_mobile=False, initial_hash="#/eliminaciones", wait_ready=False)
    # Wait for eliminaciones table and live data rows to render (not just loading copy)
    expect(page.locator("#eliminaciones-table")).to_be_visible(timeout=20_000)
    expect(page.locator("#eliminaciones-table tbody tr").first).to_be_visible(timeout=20_000)

    # Navigate to live deleted station on map and verify black row matches eliminaciones.json
    page.evaluate("(h) => { window.location.hash = h; }", expected.deep_link_hash)
    card = get_card(page)
    expect(card).to_be_visible(timeout=30_000)
    wait_for_lazy_signals(page, expected, timeout=20_000)

    vf_sec = get_section(page, "vodafone")
    row_el = vf_sec.locator(f'[data-testid="frequency-row"][data-freq="{black_row.normalized_freq}"]')
    expect(row_el).to_have_attribute("data-status", "deleted")
    row_el.click()
    expect(vf_sec.get_by_test_id("detail-last-seen")).to_have_text(black_row.declarations[0].last_seen)


def test_t3_26ghz_mmwave_tiebreak_plus_accordion_details_dark_mode(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.mmwave_26ghz_tiebreak_shared
    mov_exp = expected.section("movistar")
    mm_row = next(r for r in mov_exp.frequency_rows if is_mmwave_26ghz_range(r.normalized_freq))
    same_year_expected = [r.normalized_freq for r in mov_exp.frequency_rows if r.oldest_year == mm_row.oldest_year]

    set_theme(desktop_page, "dark")
    card = open_station(desktop_page, expected)
    mov_sec = get_section(desktop_page, "movistar")
    rows = mov_sec.get_by_test_id("frequency-row")
    actual_same_year = [
        rows.nth(i).get_attribute("data-freq")
        for i in range(rows.count())
        if rows.nth(i).get_attribute("data-freq") in same_year_expected
    ]
    assert actual_same_year == same_year_expected

    mm_el = mov_sec.locator(f'[data-testid="frequency-row"][data-freq="{mm_row.normalized_freq}"]')
    expect(mm_el.get_by_test_id("frequency-range-value")).to_have_text(mm_row.display_freq)
    mm_el.click()
    expect(mov_sec.get_by_test_id("detail-band-code")).to_have_text(mm_row.declarations[0].code)
    expect(mov_sec.get_by_test_id("detail-last-seen")).to_have_text(fixture_catalog.active_last_seen_date)
    bg = parse_rgba(get_computed_style_props(card, ["backgroundColor"])["backgroundColor"])
    assert relative_luminance(*bg[:3]) < 0.18


def test_t3_6_merged_gids_plus_correspondence_and_minetur_parity(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.merged_6gid_orange
    ora_exp = expected.section("orange")
    open_station(desktop_page, expected)
    ora_sec = get_section(desktop_page, "orange")
    assert_orange_square_logo(ora_sec)
    link_gids = [
        ora_sec.get_by_test_id("station-code-link").nth(i).inner_text().strip()
        for i in range(ora_sec.get_by_test_id("station-code-link").count())
    ]
    assert link_gids == [gid for gid, _url in ora_exp.antenna_codes]
    copy_code_btns = ora_sec.get_by_test_id("copy-code-btn")
    expect(copy_code_btns).to_have_count(len(ora_exp.antenna_codes))
    assert_icon_only_copy_button(copy_code_btns.first, "first merged copy-code-btn")
    clear_clipboard_spy(desktop_page)
    copy_code_btns.last.click()
    assert read_clipboard_text(desktop_page).strip() == link_gids[-1]
    ora_sec.get_by_test_id("frequency-row").first.click()
    corr_text = ora_sec.get_by_test_id("detail-antenna-correspondence").inner_text()
    for gid in link_gids:
        assert gid in corr_text, f"Merged GID {gid!r} missing from correspondence {corr_text!r}"


def test_t3_unico_and_rmr_transition_clears_previous_badge_cleanly(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    card = open_station(desktop_page, fixture_catalog.unico_fase1)
    expect(card.get_by_test_id("unico-5g-badge")).to_be_visible()
    expect(card.get_by_test_id("rmr-5g-badge")).to_have_count(0)

    card = open_station(desktop_page, fixture_catalog.rmr_meters)
    expect(card.get_by_test_id("rmr-5g-badge")).to_be_visible()
    expect(card.get_by_test_id("unico-5g-badge")).to_have_count(0)

    card = open_station(desktop_page, fixture_catalog.single_movistar)
    expect(card.get_by_test_id("unico-5g-badge")).to_have_count(0)
    expect(card.get_by_test_id("rmr-5g-badge")).to_have_count(0)


def test_t3_shared_5op_site_all_brand_colors_and_single_action_bar(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.build_synthetic_5op_card()
    page = fresh_context_factory(
        is_mobile=False,
        custom_routes=[make_synthetic_5op_route(fixture_catalog)],
    )
    card = open_station(page, expected)
    assert_no_section_separator_bar(card)
    assert_orange_square_logo(get_section(page, "orange"))
    for sec_exp in expected.sections:
        sec = get_section(page, sec_exp.operator_key)
        name = sec.get_by_test_id("operator-name")
        expect(name).to_contain_text(sec_exp.display_name)
        if sec_exp.operator_key != "otros":
            assert_operator_color(
                get_computed_style_props(name, ["color"])["color"],
                sec_exp.operator_key,
                f"5-op name color {sec_exp.operator_key}",
            )
        pill = sec.locator('[data-testid="frequency-year-pill"][data-status="active"]').first
        assert_operator_color(
            get_computed_style_props(pill, ["backgroundColor"])["backgroundColor"],
            sec_exp.operator_key,
            f"5-op active pill {sec_exp.operator_key}",
        )

    actions = card.get_by_test_id("antenna-card-actions")
    expect(actions).to_have_count(1)
    assert_actions_below_last_section(card, get_section(page, "otros"), actions)


def test_t3_highlight_switch_between_cartel_5g_and_shared_site(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    cartel = fixture_catalog.cartel_5g_b3
    shared = fixture_catalog.shared_4op

    card_c = open_station(desktop_page, cartel)
    card_c.get_by_test_id("action-resaltar").click()
    expect(desktop_page.locator("#map-code-highlight-banner")).to_contain_text(f"#{cartel.primary_gid}")

    card_s = open_station(desktop_page, shared)
    card_s.get_by_test_id("action-resaltar").click()
    expect(desktop_page.locator("#map-code-highlight-banner")).to_contain_text(f"#{shared.primary_gid}")

    card_c_again = open_station(desktop_page, cartel)
    expect(card_c_again.get_by_test_id("action-resaltar")).to_have_attribute("aria-pressed", "false")


def test_t3_desktop_copy_coords_and_share_sequential_clipboard_isolation(
    desktop_page: Page,
    fixture_catalog: FixtureCatalog,
) -> None:
    expected = fixture_catalog.single_movistar
    card = open_station(desktop_page, expected)
    mov_sec = get_section(desktop_page, "movistar")

    clear_clipboard_spy(desktop_page)
    mov_sec.get_by_test_id("copy-coords-btn").click()
    coords_clip = read_clipboard_text(desktop_page).strip()
    assert coords_clip == expected.primary_section.formatted_coords

    clear_clipboard_spy(desktop_page)
    mov_sec.get_by_test_id("copy-code-btn").first.click()
    code_clip = read_clipboard_text(desktop_page).strip()
    assert code_clip == expected.primary_gid
    assert code_clip != coords_clip

    clear_clipboard_spy(desktop_page)
    card.get_by_test_id("action-share").click()
    share_clip = read_clipboard_text(desktop_page).strip()
    params = parse_deeplink_params(share_clip)
    assert params.get("gid") == expected.primary_gid and params.get("id") == expected.primary_id
    assert share_clip != coords_clip and share_clip != code_clip


def test_t3_mobile_back_from_card_then_reopen_different_station_and_back(
    fresh_context_factory: Callable[..., Page],
    fixture_catalog: FixtureCatalog,
) -> None:
    page = fresh_context_factory(is_mobile=True, initial_hash="#/")

    card1 = open_station(page, fixture_catalog.single_movistar)
    expect(card1).to_be_visible()
    page.go_back()
    expect(card1).to_have_count(0, timeout=5000)

    card2 = open_station(page, fixture_catalog.single_orange)
    expect(card2).to_be_visible()
    expect(get_section(page, "orange")).to_have_count(1)
    page.go_back()
    expect(card2).to_have_count(0, timeout=5000)
    expect(page.locator("canvas.maplibregl-canvas")).to_be_attached()


# ===========================================================================
# F16 — Micros Small Cells (Tier 3 re-exports for run_e2e.py)
# ===========================================================================

from tests.e2e.test_micros_e2e import (  # noqa: E402, F401
    test_micros_t3_auto_relaxation_across_deeplink_and_code_search,
    test_micros_t3_band_cards_toggle_in_micros_exclusive_and_empty_concesiones,
    test_micros_t3_dark_mode_and_mobile_375px_rendering,
    test_micros_t3_full_9_cell_carteles_micros_truth_table,
)
