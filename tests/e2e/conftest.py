"""Pytest fixtures for WEB-DE-ANTENAS Playwright E2E suite.

Architecture (per TEST_INFRA.md):
- Session-scoped ``e2e_server_url`` (consumes ``E2E_BASE_URL`` or auto-starts
  the ephemeral static server when pytest is invoked directly).
- Session-scoped ``fixture_catalog`` (parses ``data/*.json`` ONCE per session).
- Session-scoped ``browser`` (Chromium with SwiftShader WebGL2 flags).
- Two warm session-scoped pages (desktop 1280x800, mobile 390x844 touch), each
  pre-warmed once with ``antenas.json`` + all 4 lazy datasets, wrapped in
  function-scoped fixtures with strict pre/post ``reset_app_state`` and
  zero ``pageerror``/``console.error`` enforcement.
- Function-scoped ``fresh_context_factory`` for isolated history stacks,
  manual view-mode toggles, custom viewports, cold deep-links, and targeted
  ``page.route(...)`` JSON overlays.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Callable, Iterator

import pytest
from playwright.sync_api import Browser, BrowserContext, Page, sync_playwright

from tests.e2e.fixtures import FixtureCatalog, load_fixture_catalog
from tests.e2e.helpers import (
    CLIPBOARD_SPY_INIT_SCRIPT,
    ConsoleErrorCollector,
    close_station,
    install_network_stubs,
    open_station,
    reset_app_state,
    wait_for_map_ready,
)
from tests.e2e.run_e2e import REPO_ROOT, start_static_server

CHROMIUM_LAUNCH_ARGS: list[str] = [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
]

DESKTOP_VIEWPORT = {"width": 1280, "height": 800}
MOBILE_VIEWPORT = {"width": 390, "height": 844}


@pytest.fixture(scope="session")
def e2e_server_url() -> Iterator[str]:
    env_url = os.environ.get("E2E_BASE_URL")
    if env_url:
        yield env_url if env_url.endswith("/") else f"{env_url}/"
        return

    dist_dir = Path(os.environ.get("E2E_DIST_DIR", str(REPO_ROOT / "dist"))).resolve()
    if not (dist_dir / "index.html").is_file():
        pytest.fail(
            f"Built app not found at '{dist_dir / 'index.html'}'. "
            "Run via tests/e2e/run_e2e.py or set E2E_BASE_URL / E2E_DIST_DIR."
        )
    server, base_url, _thread = start_static_server(dist_dir)
    try:
        yield base_url
    finally:
        server.shutdown()
        server.server_close()


@pytest.fixture(scope="session")
def fixture_catalog() -> FixtureCatalog:
    return load_fixture_catalog()


@pytest.fixture(scope="session")
def browser() -> Iterator[Browser]:
    headed = os.environ.get("E2E_HEADED") == "1"
    slow_mo = int(os.environ.get("E2E_SLOW_MO", "0") or "0")
    with sync_playwright() as pw:
        launched = pw.chromium.launch(
            headless=not headed,
            slow_mo=slow_mo,
            args=CHROMIUM_LAUNCH_ARGS,
        )
        try:
            yield launched
        finally:
            launched.close()


def _create_configured_context(
    browser: Browser,
    *,
    viewport: dict[str, int],
    is_mobile: bool,
    color_scheme: str = "light",
    custom_routes: list[tuple[str, Callable[..., Any]]] | None = None,
) -> tuple[BrowserContext, Page, ConsoleErrorCollector]:
    context = browser.new_context(
        viewport=viewport,
        is_mobile=is_mobile,
        has_touch=is_mobile,
        service_workers="block",
        permissions=["clipboard-read", "clipboard-write"],
        locale="es-ES",
        timezone_id="Europe/Madrid",
        color_scheme=color_scheme,  # type: ignore[arg-type]
    )
    context.add_init_script(CLIPBOARD_SPY_INIT_SCRIPT)
    install_network_stubs(context)
    # Register custom routes AFTER install_network_stubs (Playwright evaluates LIFO)
    if custom_routes:
        for pattern, handler in custom_routes:
            context.route(pattern, handler)
    page = context.new_page()
    collector = ConsoleErrorCollector(page)
    return context, page, collector


def _warm_page_session(
    page: Page,
    base_url: str,
    catalog: FixtureCatalog,
    *,
    expected_mobile: bool,
) -> None:
    """Hydrate antenas.json + all 4 lazy JSON datasets ONCE into TanStack Query."""
    page.goto(f"{base_url}#/", wait_until="domcontentloaded", timeout=30_000)
    wait_for_map_ready(page, timeout=30_000)

    # Open seed stations so all 4 lazy datasets hydrate into TanStack Query & DOM:
    # 1) eliminaciones.json (and unico-5g.json when present) via deleted_older_than_active
    open_station(page, catalog.deleted_older_than_active, timeout=20_000)
    if catalog.deleted_older_than_active.primary_section.unico_fase is None:
        open_station(page, catalog.unico_fase1, timeout=20_000)
    # 2) redes-muy-rurales-5g.json via rmr_meters (when >= 1 real station qualifies under 2026-2029)
    if catalog.rmr_matches:
        open_station(page, catalog.rmr_meters, timeout=20_000)
    # 3) novedades.json via novedad_first_seen
    nov_card = catalog.novedad_first_seen
    open_station(page, nov_card, timeout=20_000)
    nov_sec = nov_card.primary_section
    nov_row = next(
        r for r in nov_sec.frequency_rows if any(d.first_seen != "—" for d in r.declarations)
    )
    row_btn = page.locator(
        f'[data-testid="antenna-info-card"] [data-testid="frequency-row"][data-freq="{nov_row.normalized_freq}"]'
    )
    row_btn.click()
    nov_decl_idx = next(i for i, d in enumerate(nov_row.declarations) if d.first_seen != "—")
    page.locator('[data-testid="declaration-pill"]').nth(nov_decl_idx).click()
    page.wait_for_function(
        """(expectedDate) => {
            const el = document.querySelector('[data-testid="detail-first-seen"]');
            return el && (el.textContent || '').trim() === expectedDate;
        }""",
        arg=nov_row.declarations[nov_decl_idx].first_seen,
        timeout=15_000,
    )
    close_station(page)
    reset_app_state(page, expected_mobile=expected_mobile)


@pytest.fixture(scope="session")
def _desktop_warm_session(
    browser: Browser,
    e2e_server_url: str,
    fixture_catalog: FixtureCatalog,
) -> Iterator[tuple[Page, ConsoleErrorCollector]]:
    context, page, collector = _create_configured_context(
        browser,
        viewport=DESKTOP_VIEWPORT,
        is_mobile=False,
    )
    try:
        _warm_page_session(page, e2e_server_url, fixture_catalog, expected_mobile=False)
        collector.assert_clean("desktop warm-up")
        yield page, collector
    finally:
        context.close()


@pytest.fixture(scope="session")
def _mobile_warm_session(
    browser: Browser,
    e2e_server_url: str,
    fixture_catalog: FixtureCatalog,
) -> Iterator[tuple[Page, ConsoleErrorCollector]]:
    context, page, collector = _create_configured_context(
        browser,
        viewport=MOBILE_VIEWPORT,
        is_mobile=True,
    )
    try:
        _warm_page_session(page, e2e_server_url, fixture_catalog, expected_mobile=True)
        collector.assert_clean("mobile warm-up")
        yield page, collector
    finally:
        context.close()


@pytest.fixture(scope="function")
def desktop_page(
    _desktop_warm_session: tuple[Page, ConsoleErrorCollector],
    request: pytest.FixtureRequest,
) -> Iterator[Page]:
    page, collector = _desktop_warm_session
    reset_app_state(page, expected_mobile=False)
    collector.clear()
    try:
        yield page
        collector.assert_clean(request.node.name)
    finally:
        reset_app_state(page, expected_mobile=False)
        collector.clear()


@pytest.fixture(scope="function")
def mobile_page(
    _mobile_warm_session: tuple[Page, ConsoleErrorCollector],
    request: pytest.FixtureRequest,
) -> Iterator[Page]:
    page, collector = _mobile_warm_session
    reset_app_state(page, expected_mobile=True)
    collector.clear()
    try:
        yield page
        collector.assert_clean(request.node.name)
    finally:
        reset_app_state(page, expected_mobile=True)
        collector.clear()


@pytest.fixture(scope="function")
def fresh_context_factory(
    browser: Browser,
    e2e_server_url: str,
    request: pytest.FixtureRequest,
) -> Iterator[Callable[..., Page]]:
    """Create isolated BrowserContext + Page instances with auto error check & teardown."""
    created: list[tuple[BrowserContext, ConsoleErrorCollector]] = []

    def _make_page(
        *,
        viewport: dict[str, int] | None = None,
        is_mobile: bool = False,
        color_scheme: str = "light",
        custom_routes: list[tuple[str, Callable[..., Any]]] | None = None,
        initial_hash: str = "#/",
        wait_ready: bool = True,
        full_url: str | None = None,
    ) -> Page:
        vp = viewport or (MOBILE_VIEWPORT if is_mobile else DESKTOP_VIEWPORT)
        ctx, page, collector = _create_configured_context(
            browser,
            viewport=vp,
            is_mobile=is_mobile,
            color_scheme=color_scheme,
            custom_routes=custom_routes,
        )
        created.append((ctx, collector))

        target_url = full_url if full_url is not None else f"{e2e_server_url}{initial_hash}"
        page.goto(target_url, wait_until="domcontentloaded", timeout=30_000)
        if wait_ready and (
            initial_hash == "#/"
            or initial_hash.startswith("#/?")
            or (full_url is not None and "#/" in full_url and "#/novedades" not in full_url and "#/eliminaciones" not in full_url)
        ):
            wait_for_map_ready(page, timeout=60_000)
        return page

    try:
        yield _make_page
        for idx, (_ctx, collector) in enumerate(created):
            collector.assert_clean(f"{request.node.name}[fresh_ctx_{idx}]")
    finally:
        for ctx, _collector in created:
            ctx.close()
