"""Shared Playwright helpers, network stubs, visual/color assertions, and app drivers.

Strictly opaque-box: interacts only through user-visible semantics, stable
public ``data-testid`` attributes from ``PROJECT.md § Interface Contracts #4``,
and pre-existing public shell controls, using strictly web-first Playwright waits.
"""

from __future__ import annotations

import json
import math
import re
from typing import Any
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import BrowserContext, Locator, Page, Route, expect

from tests.e2e.fixtures import ExpectedCard

# Valid 67-byte 1x1 transparent PNG (prevents MapLibre raster decode console errors)
TRANSPARENT_PNG_1X1: bytes = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01"
    b"\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
)

IDLE_SCAN_STATUS_JSON: str = json.dumps(
    {
        "schemaVersion": 1,
        "state": "idle",
        "scanId": "",
        "deltaSeq": 0,
        "updatedAt": "",
    }
)

MINIMAL_MAPLIBRE_STYLE_JSON: str = json.dumps(
    {
        "version": 8,
        "name": "e2e-stub",
        "sources": {},
        "layers": [
            {
                "id": "bg",
                "type": "background",
                "paint": {"background-color": "#e5e3df"},
            }
        ],
    }
)

CLIPBOARD_SPY_INIT_SCRIPT: str = """
(() => {
  window.__e2eLastCopiedText = null;
  const navClip = navigator.clipboard;
  if (navClip && typeof navClip.writeText === 'function') {
    const origWriteText = navClip.writeText.bind(navClip);
    const wrappedWriteText = async (text) => {
      window.__e2eLastCopiedText = String(text ?? '');
      try {
        return await origWriteText(text);
      } catch (_err) {
        return undefined;
      }
    };
    try {
      Object.defineProperty(navClip, 'writeText', {
        value: wrappedWriteText,
        configurable: true,
        writable: true,
      });
    } catch (_err) {
      try {
        navClip.writeText = wrappedWriteText;
      } catch (_err2) {
        // Ignore non-writable clipboard proxy
      }
    }
  }
  const origExecCommand = document.execCommand ? document.execCommand.bind(document) : null;
  if (origExecCommand) {
    document.execCommand = (cmd, showUI, value) => {
      if (String(cmd).toLowerCase() === 'copy') {
        const sel = window.getSelection ? String(window.getSelection() || '') : '';
        if (sel) {
          window.__e2eLastCopiedText = sel;
        } else if (document.activeElement && 'value' in document.activeElement) {
          const v = String(document.activeElement.value || '');
          if (v) window.__e2eLastCopiedText = v;
        }
      }
      return origExecCommand(cmd, showUI, value);
    };
  }
})();
"""

ALL_OPERATORS: tuple[str, ...] = ("movistar", "digi", "orange", "vodafone", "otros")

RGBA_RE = re.compile(
    r"rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)"
    r"(?:\s*[,/]\s*([\d.]+%?))?\s*\)"
)


# ---------------------------------------------------------------------------
# Offline External Network Stubs & Console Error Guard
# ---------------------------------------------------------------------------

def install_network_stubs(
    context: BrowserContext,
    *,
    blocked_urls: list[str] | None = None,
) -> list[str]:
    """Stub external origins deterministically while passing localhost through untouched."""
    blocked = blocked_urls if blocked_urls is not None else []

    def _handle_route(route: Route) -> None:
        url = route.request.url
        parsed = urlparse(url)
        host = (parsed.hostname or "").lower()
        path = parsed.path or ""

        if parsed.scheme in ("data", "blob", "about") or host in ("127.0.0.1", "localhost", "::1"):
            route.continue_()
            return

        # Google raster tiles & OSM raster tiles
        if re.match(r"^mt\d*\.google\.com$", host) or host == "tile.openstreetmap.org":
            route.fulfill(
                status=200,
                content_type="image/png",
                body=TRANSPARENT_PNG_1X1,
            )
            return

        # Google Fonts CSS / WOFF2
        if host == "fonts.googleapis.com":
            route.fulfill(
                status=200,
                content_type="text/css; charset=utf-8",
                body="",
            )
            return
        if host == "fonts.gstatic.com":
            route.fulfill(
                status=200,
                content_type="font/woff2",
                body=b"",
            )
            return

        # OpenFreeMap glyphs & vector styles
        if host == "tiles.openfreemap.org":
            if "/fonts/" in path:
                route.fulfill(
                    status=200,
                    content_type="application/x-protobuf",
                    body=b"",
                )
                return
            if "/styles/" in path:
                route.fulfill(
                    status=200,
                    content_type="application/json; charset=utf-8",
                    body=MINIMAL_MAPLIBRE_STYLE_JSON,
                )
                return
            route.fulfill(
                status=200,
                content_type="application/octet-stream",
                body=b"",
            )
            return

        # Live scan status endpoint (prevents api.github.com fallback & live delta polling)
        if host == "raw.githubusercontent.com" and "scan-status" in path:
            route.fulfill(
                status=200,
                content_type="application/json; charset=utf-8",
                body=IDLE_SCAN_STATUS_JSON,
            )
            return

        blocked.append(url)
        route.abort("blockedbyclient")

    context.route("**/*", _handle_route)
    return blocked


class ConsoleErrorCollector:
    """Captures uncaught pageerror and console.error events on a Playwright Page."""

    def __init__(self, page: Page) -> None:
        self.page = page
        self.page_errors: list[str] = []
        self.console_errors: list[str] = []
        self._attached = True
        page.on("pageerror", self._on_page_error)
        page.on("console", self._on_console)

    def _on_page_error(self, error: Any) -> None:
        self.page_errors.append(str(error))

    def _on_console(self, msg: Any) -> None:
        if getattr(msg, "type", None) == "error":
            self.console_errors.append(str(msg.text))

    def clear(self) -> None:
        self.page_errors.clear()
        self.console_errors.clear()

    def assert_clean(self, label: str = "") -> None:
        prefix = f"[{label}] " if label else ""
        assert not self.page_errors, f"{prefix}Uncaught pageerror(s): {self.page_errors}"
        assert not self.console_errors, f"{prefix}Unexpected console.error(s): {self.console_errors}"


# ---------------------------------------------------------------------------
# Clipboard Helpers
# ---------------------------------------------------------------------------

def clear_clipboard_spy(page: Page) -> None:
    page.evaluate(
        """async () => {
            try {
                if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                    await navigator.clipboard.writeText('');
                }
            } catch (_err) {
                // Best-effort native clipboard clear
            }
            window.__e2eLastCopiedText = null;
        }"""
    )


def read_clipboard_text(page: Page, *, timeout_ms: int = 4000) -> str:
    """Read last copied text, preferring the spy value captured after clear_clipboard_spy."""
    page.wait_for_function(
        "() => typeof window.__e2eLastCopiedText === 'string' && window.__e2eLastCopiedText.length > 0",
        timeout=timeout_ms,
    )
    spy_val = page.evaluate("() => window.__e2eLastCopiedText || ''")
    if isinstance(spy_val, str) and spy_val.strip():
        return spy_val
    real_val = page.evaluate(
        """async () => {
            try {
                if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
                    return await navigator.clipboard.readText();
                }
            } catch (_err) {
                return '';
            }
            return '';
        }"""
    )
    if isinstance(real_val, str) and real_val.strip():
        return real_val
    return str(spy_val)


# ---------------------------------------------------------------------------
# Color, Luminance & Contrast Helpers
# ---------------------------------------------------------------------------

def parse_rgba(css_color: str) -> tuple[int, int, int, float]:
    """Parse CSS rgb()/rgba() string (comma or space/slash syntax) into (r, g, b, a)."""
    match = RGBA_RE.search(css_color or "")
    if not match:
        raise ValueError(f"Unable to parse CSS color string: {css_color!r}")
    r = int(round(float(match.group(1))))
    g = int(round(float(match.group(2))))
    b = int(round(float(match.group(3))))
    raw_a = match.group(4)
    if raw_a is None:
        a = 1.0
    elif raw_a.endswith("%"):
        a = float(raw_a[:-1]) / 100.0
    else:
        a = float(raw_a)
    return r, g, b, a


def relative_luminance(r: int, g: int, b: int) -> float:
    """Compute WCAG 2.1 relative luminance in [0.0, 1.0]."""
    def _linear(ch: int) -> float:
        c = ch / 255.0
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4

    return 0.2126 * _linear(r) + 0.7152 * _linear(g) + 0.0722 * _linear(b)


def rgb_distance(c1: tuple[int, int, int], c2: tuple[int, int, int]) -> float:
    return math.sqrt(
        (c1[0] - c2[0]) ** 2 + (c1[1] - c2[1]) ** 2 + (c1[2] - c2[2]) ** 2
    )


def composite_over(fg: tuple[int, int, int, float], bg: tuple[int, int, int]) -> tuple[int, int, int]:
    a = max(0.0, min(1.0, fg[3]))
    return (
        int(round(fg[0] * a + bg[0] * (1.0 - a))),
        int(round(fg[1] * a + bg[1] * (1.0 - a))),
        int(round(fg[2] * a + bg[2] * (1.0 - a))),
    )


def get_computed_style_props(locator: Locator, props: list[str]) -> dict[str, str]:
    return locator.evaluate(
        """(el, names) => {
            const cs = window.getComputedStyle(el);
            const out = {};
            for (const name of names) {
                out[name] = cs[name];
            }
            return out;
        }""",
        props,
    )


def assert_operator_color(css_color: str, operator_key: str, context: str = "") -> None:
    r, g, b, a = parse_rgba(css_color)
    msg = f"{context} operator={operator_key!r} got color={css_color!r} (r={r}, g={g}, b={b}, a={a:.2f})"
    assert a > 0.8, f"Expected opaque operator color: {msg}"
    if operator_key == "movistar":
        assert b > r + 45 and b > g + 5 and b >= 120 and g >= r, f"Expected Telefónica blue: {msg}"
    elif operator_key == "digi":
        assert b > 130 and r > 55 and b > g + 35 and r > g + 15, f"Expected DIGI purple: {msg}"
    elif operator_key == "orange":
        assert r > 170 and 40 <= g <= 180 and b < 95 and g > b + 30 and r > g + 45, (
            f"Expected Orange hue: {msg}"
        )
    elif operator_key == "vodafone":
        assert r > 155 and r > g + 60 and r > b + 60 and g < b + 30, f"Expected Vodafone red: {msg}"
    elif operator_key == "otros":
        assert (
            abs(r - g) < 42 and abs(g - b) < 48 and abs(r - b) <= 60 and 50 <= r <= 200
        ), f"Expected neutral slate for otros: {msg}"
    else:
        raise ValueError(f"Unknown operator_key: {operator_key!r}")


def assert_black_pill_color(css_color: str, context: str = "") -> None:
    r, g, b, a = parse_rgba(css_color)
    msg = f"{context} got color={css_color!r} (r={r}, g={g}, b={b}, a={a:.2f})"
    assert a > 0.8 and r < 55 and g < 55 and b < 55, f"Expected dark/black deleted pill: {msg}"


def assert_dark_mode_black_pill_border(locator: Locator, context: str = "") -> None:
    styles = get_computed_style_props(
        locator,
        ["backgroundColor", "borderTopWidth", "borderTopStyle", "borderTopColor"],
    )
    width_px = float(re.sub(r"[^\d.]", "", styles["borderTopWidth"]) or "0")
    assert width_px >= 1.0, f"{context} expected borderTopWidth >= 1px, got {styles}"
    assert styles["borderTopStyle"] != "none", f"{context} expected visible borderTopStyle, got {styles}"
    bg = parse_rgba(styles["backgroundColor"])
    bd = parse_rgba(styles["borderTopColor"])
    assert bd[3] > 0.15, f"{context} expected non-transparent border color, got {styles}"
    # Check both raw RGB distance and alpha-composited distance against pill fill
    eff_bd = composite_over(bd, (bg[0], bg[1], bg[2]))
    raw_dist = rgb_distance((bg[0], bg[1], bg[2]), (bd[0], bd[1], bd[2]))
    eff_dist = rgb_distance((bg[0], bg[1], bg[2]), eff_bd)
    assert raw_dist >= 35.0 and eff_dist >= 22.0, (
        f"{context} black pill border lacks contrast in dark mode: "
        f"bg={bg}, bd={bd}, eff_bd={eff_bd}, raw_dist={raw_dist:.1f}, eff_dist={eff_dist:.1f}"
    )


def assert_amber_maps_color(css_color: str, context: str = "") -> None:
    r, g, b, a = parse_rgba(css_color)
    msg = f"{context} got color={css_color!r} (r={r}, g={g}, b={b}, a={a:.2f})"
    assert a > 0.8 and r > 180 and g > 115 and b < 110 and r >= g, (
        f"Expected amber/yellow Google Maps color: {msg}"
    )


def is_unico_green_color(css_color: str) -> bool:
    try:
        r, g, b, a = parse_rgba(css_color)
    except ValueError:
        return False
    return a > 0.5 and g > r + 12 and g > b


def assert_unico_green_color(css_color: str, context: str = "") -> None:
    r, g, b, a = parse_rgba(css_color)
    msg = f"{context} got color={css_color!r} (r={r}, g={g}, b={b}, a={a:.2f})"
    assert is_unico_green_color(css_color), f"Expected UNICO 5G green color: {msg}"


def is_rmr_brown_color(css_color: str) -> bool:
    try:
        r, g, b, a = parse_rgba(css_color)
    except ValueError:
        return False
    return a > 0.5 and r > b + 20 and r >= g - 10 and g > b + 15


def assert_rmr_brown_color(css_color: str, context: str = "") -> None:
    r, g, b, a = parse_rgba(css_color)
    msg = f"{context} got color={css_color!r} (r={r}, g={g}, b={b}, a={a:.2f})"
    assert is_rmr_brown_color(css_color), f"Expected 5G RMR warm brown/amber color: {msg}"


def assert_inline_svg_logo(section_locator: Locator) -> None:
    logo = section_locator.get_by_test_id("operator-logo")
    expect(logo).to_be_visible()
    is_svg = logo.evaluate("el => el.tagName.toLowerCase() === 'svg'")
    svg = logo if is_svg else logo.locator("svg").first
    expect(svg).to_be_visible()
    box = svg.bounding_box()
    assert box is not None and box["width"] >= 12 and box["height"] >= 12, (
        f"Inline SVG logo bounding box too small or missing: {box}"
    )
    has_shapes = svg.evaluate(
        "el => el.querySelectorAll('path, circle, rect, polygon, polyline, line, ellipse, text, use').length > 0"
    )
    assert has_shapes, "Inline SVG logo must contain at least one rendered SVG graphic primitive"


def assert_orange_square_logo(section_locator: Locator) -> None:
    """Assert Orange logo is the new solid #FF7900 square + white bottom bar SVG (0 circles)."""
    logo = section_locator.get_by_test_id("operator-logo")
    expect(logo).to_be_visible()
    expect(logo).to_have_attribute("data-operator", "orange")
    shape_info = logo.evaluate(
        """el => {
            const rects = Array.from(el.querySelectorAll('rect')).map(r => ({
                x: r.getAttribute('x'),
                y: r.getAttribute('y'),
                w: r.getAttribute('width'),
                h: r.getAttribute('height'),
                fill: (r.getAttribute('fill') || '').toLowerCase(),
            }));
            const circles = el.querySelectorAll('circle').length;
            return { rects, circles };
        }"""
    )
    assert shape_info["circles"] == 0, f"Orange logo must not use a circle: {shape_info}"
    assert len(shape_info["rects"]) == 2, f"Orange logo must have exactly 2 rects: {shape_info}"
    fills = [r["fill"] for r in shape_info["rects"]]
    assert "#ff7900" in fills and "#ffffff" in fills, f"Expected #FF7900 + #ffffff rects, got {shape_info}"


def assert_operator_header_scaled_50pct(section_locator: Locator, operator_key: str) -> None:
    """Assert operator logo is ~36x36 and operator name is ~32px (+50%, or ~26px for otros)."""
    logo_box = section_locator.get_by_test_id("operator-logo").bounding_box()
    assert logo_box is not None, "Missing operator-logo bounding box"
    assert 34 <= logo_box["width"] <= 38 and 34 <= logo_box["height"] <= 38, (
        f"Expected 36x36 operator logo (+50%), got {logo_box}"
    )
    name = section_locator.get_by_test_id("operator-name")
    font_size_raw = get_computed_style_props(name, ["fontSize"])["fontSize"]
    font_px = float(re.sub(r"[^\d.]", "", font_size_raw) or "0")
    if operator_key == "otros":
        assert 24.0 <= font_px <= 28.0, f"Expected otros operator name ~26px, got {font_px}px"
    else:
        assert 30.0 <= font_px <= 34.0, f"Expected {operator_key} operator name ~32px (+50%), got {font_px}px"


def assert_icon_only_copy_button(btn_locator: Locator, context: str = "") -> None:
    """Assert a copy button renders strictly an inline SVG icon with zero visible label text."""
    expect(btn_locator).to_be_visible()
    text = normalize_ws(btn_locator.inner_text())
    assert text == "", f"{context} copy button must be icon-only (empty inner text), got {text!r}"
    expect(btn_locator.locator("svg")).to_have_count(1)


def assert_copy_coords_tight_left(section_locator: Locator) -> None:
    """Assert copy-coords-btn is icon-only and sits tightly next to station-coords on the left."""
    coords = section_locator.get_by_test_id("station-coords")
    btn = section_locator.get_by_test_id("copy-coords-btn")
    assert_icon_only_copy_button(btn, "copy-coords-btn")
    coords_box = coords.bounding_box()
    btn_box = btn.bounding_box()
    assert coords_box is not None and btn_box is not None
    # Same row alignment & tight horizontal gap right next to coords value (not pushed to right edge)
    assert abs(btn_box["y"] - coords_box["y"]) <= 14, (
        f"copy-coords-btn should align vertically with coords: coords={coords_box}, btn={btn_box}"
    )
    gap_px = btn_box["x"] - (coords_box["x"] + coords_box["width"])
    assert -2 <= gap_px <= 24, (
        f"copy-coords-btn should sit tightly right next to coords (<=24px gap), got gap={gap_px:.1f}px "
        f"(coords={coords_box}, btn={btn_box})"
    )


def assert_no_freq_chevrons(section_locator: Locator) -> None:
    """Assert zero chevron icons exist in any frequency row."""
    expect(section_locator.locator(".antenna-card-freq-chevron")).to_have_count(0)
    expect(section_locator.locator('[data-testid="frequency-row"] svg')).to_have_count(0)


def assert_frequency_range_mint_styling(
    range_locator: Locator,
    *,
    is_dark: bool,
    context: str = "",
) -> None:
    """Assert frequency range value is exact rgb(65, 255, 186) (#41FFBA) with proper light/dark pill bg."""
    styles = get_computed_style_props(
        range_locator,
        ["color", "backgroundColor", "borderTopLeftRadius"],
    )
    fg = parse_rgba(styles["color"])
    assert fg[:3] == (65, 255, 186) and fg[3] > 0.95, (
        f"{context} expected exact #41FFBA rgb(65, 255, 186), got {styles}"
    )
    bg = parse_rgba(styles["backgroundColor"])
    radius_px = float(re.sub(r"[^\d.]", "", styles["borderTopLeftRadius"]) or "0")
    if is_dark:
        assert bg[3] == 0.0, f"{context} expected transparent bg in dark mode, got {styles}"
    else:
        assert bg[:3] == (15, 23, 42) and bg[3] > 0.95, (
            f"{context} expected dark pill bg #0f172a rgb(15, 23, 42) in light mode, got {styles}"
        )
        assert radius_px > 0, f"{context} expected rounded pill border-radius > 0 in light mode, got {styles}"


def assert_yellow_rounded_freq_header(section_locator: Locator) -> None:
    """Assert frequency header is a yellow rounded card and table has zero top/bottom divider lines."""
    table = section_locator.get_by_test_id("frequency-table")
    table_styles = get_computed_style_props(
        table,
        ["borderTopWidth", "borderTopStyle", "borderBottomWidth", "borderBottomStyle"],
    )
    top_w = float(re.sub(r"[^\d.]", "", table_styles["borderTopWidth"]) or "0")
    bot_w = float(re.sub(r"[^\d.]", "", table_styles["borderBottomWidth"]) or "0")
    assert top_w == 0 or table_styles["borderTopStyle"] == "none", (
        f"Expected zero border-top on frequency-table, got {table_styles}"
    )
    assert bot_w == 0 or table_styles["borderBottomStyle"] == "none", (
        f"Expected zero border-bottom on frequency-table, got {table_styles}"
    )

    header = table.locator(".antenna-card-freq-header")
    expect(header).to_be_visible()
    hdr_styles = get_computed_style_props(
        header,
        [
            "backgroundColor",
            "borderTopLeftRadius",
            "borderBottomLeftRadius",
            "borderTopWidth",
            "borderBottomWidth",
        ],
    )
    assert_amber_maps_color(hdr_styles["backgroundColor"], "yellow rounded freq header")
    r_top = float(re.sub(r"[^\d.]", "", hdr_styles["borderTopLeftRadius"]) or "0")
    r_bot = float(re.sub(r"[^\d.]", "", hdr_styles["borderBottomLeftRadius"]) or "0")
    assert r_top > 0 and r_bot > 0, f"Expected rounded card border-radius > 0 on freq header, got {hdr_styles}"
    # No asymmetric bottom horizontal divider bar thicker than the card outline
    hdr_top_w = float(re.sub(r"[^\d.]", "", hdr_styles["borderTopWidth"]) or "0")
    hdr_bot_w = float(re.sub(r"[^\d.]", "", hdr_styles["borderBottomWidth"]) or "0")
    assert hdr_bot_w == hdr_top_w, (
        f"Expected uniform card outline without bottom divider line on freq header, got {hdr_styles}"
    )


def assert_no_section_separator_bar(card_locator: Locator) -> None:
    """Assert stacked operator sections have zero border-top horizontal separator bar."""
    sections = card_locator.get_by_test_id("operator-section")
    count = sections.count()
    assert count >= 2, f"Expected >= 2 stacked operator sections, got {count}"
    for idx in range(1, count):
        styles = get_computed_style_props(
            sections.nth(idx),
            ["borderTopWidth", "borderTopStyle"],
        )
        top_w = float(re.sub(r"[^\d.]", "", styles["borderTopWidth"]) or "0")
        assert top_w == 0 or styles["borderTopStyle"] == "none", (
            f"Stacked operator section #{idx} must have no border-top horizontal bar, got {styles}"
        )


def assert_mobile_topbar_hidden_and_content_top(page: Page, card_locator: Locator) -> None:
    """Assert .antenna-card-topbar and close button are hidden on mobile and content starts near the top."""
    expect(card_locator.locator(".antenna-card-topbar")).not_to_be_visible()
    expect(page.get_by_test_id("antenna-card-close")).not_to_be_visible()
    jump_nav = card_locator.get_by_test_id("antenna-card-operator-jump")
    if jump_nav.count() > 0 and jump_nav.first.is_visible():
        top_box = jump_nav.first.bounding_box()
    else:
        top_box = card_locator.get_by_test_id("operator-name").first.bounding_box()
    assert top_box is not None and top_box["y"] <= 36, (
        f"Mobile card content should start near top without topbar gap, got top_box={top_box}"
    )


def assert_desktop_topbar_visible(page: Page, card_locator: Locator) -> None:
    """Assert .antenna-card-topbar and close button ARE visible on desktop."""
    expect(card_locator.locator(".antenna-card-topbar")).to_be_visible()
    expect(page.get_by_test_id("antenna-card-close")).to_be_visible()



# ---------------------------------------------------------------------------
# Text, URL & Layout Helpers
# ---------------------------------------------------------------------------

def normalize_ws(text: str | None) -> str:
    return re.sub(r"\s+", " ", (text or "").replace("\u00A0", " ")).strip()


def parse_coords_from_url(url: str) -> tuple[float, float]:
    parsed = urlparse(url)
    qs = parse_qs(parsed.query)
    raw = (qs.get("query") or qs.get("viewpoint") or [""])[0]
    parts = [p.strip() for p in raw.split(",")]
    assert len(parts) == 2, f"Expected lat,lon in URL query/viewpoint, got {url!r}"
    return float(parts[0]), float(parts[1])


def _unquote_router_param(val: str) -> str:
    if len(val) >= 2 and val[0] == '"' and val[-1] == '"':
        try:
            decoded = json.loads(val)
            if isinstance(decoded, str):
                return decoded
        except json.JSONDecodeError:
            pass
        return val[1:-1]
    return val


def parse_deeplink_params(url: str) -> dict[str, str]:
    parsed = urlparse(url)
    frag = parsed.fragment or ""
    if "?" not in frag:
        return {}
    query = frag.split("?", 1)[1]
    qs = parse_qs(query, keep_blank_values=True)
    return {k: _unquote_router_param(v[0]) if v else "" for k, v in qs.items()}


def assert_no_horizontal_overflow(page: Page, card_locator: Locator | None = None) -> None:
    doc_metrics = page.evaluate(
        "() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })"
    )
    assert doc_metrics["sw"] <= doc_metrics["cw"] + 1, (
        f"Horizontal page overflow detected: scrollWidth={doc_metrics['sw']} > clientWidth={doc_metrics['cw']}"
    )
    if card_locator is not None:
        card_metrics = card_locator.evaluate(
            "el => ({ sw: el.scrollWidth, cw: el.clientWidth })"
        )
        assert card_metrics["sw"] <= card_metrics["cw"] + 1, (
            f"Horizontal card overflow detected: scrollWidth={card_metrics['sw']} > clientWidth={card_metrics['cw']}"
        )


def assert_hidden_vertical_scrollbars(container_locator: Locator) -> None:
    violations = container_locator.evaluate(
        """el => {
            const nodes = [el, ...el.querySelectorAll('*')];
            const bad = [];
            for (const n of nodes) {
                const cs = window.getComputedStyle(n);
                const oy = cs.overflowY;
                if (oy === 'auto' || oy === 'scroll') {
                    if (cs.scrollbarWidth !== 'none') {
                        bad.push({
                            tag: n.tagName.toLowerCase(),
                            cls: String(n.className || ''),
                            testid: n.getAttribute('data-testid') || '',
                            overflowY: oy,
                            scrollbarWidth: cs.scrollbarWidth,
                        });
                    }
                }
            }
            return bad;
        }"""
    )
    assert not violations, f"Visible vertical scrollbar violation(s): {violations}"


def assert_actions_below_last_section(
    card: Locator,
    last_sec: Locator,
    actions: Locator,
) -> None:
    """Assert bottom action bar follows final operator section in DOM order and visual position.

    Scrolls the card's vertical scroll container to the bottom first so both normal-flow
    and sticky/fixed bottom footer layouts are evaluated accurately.
    """
    is_following = card.evaluate(
        """root => {
            const sections = root.querySelectorAll('[data-testid="operator-section"]');
            const last = sections[sections.length - 1];
            const act = root.querySelector('[data-testid="antenna-card-actions"]');
            if (!last || !act) return false;
            return Boolean(last.compareDocumentPosition(act) & Node.DOCUMENT_POSITION_FOLLOWING);
        }"""
    )
    assert is_following, "Bottom action bar must follow final operator section in DOM document order"

    card.evaluate(
        """root => {
            const nodes = [root, ...root.querySelectorAll('*')];
            for (const node of nodes) {
                const cs = window.getComputedStyle(node);
                if (
                    (cs.overflowY === 'auto' || cs.overflowY === 'scroll') &&
                    node.scrollHeight > node.clientHeight
                ) {
                    node.scrollTop = node.scrollHeight;
                }
            }
        }"""
    )
    actions.scroll_into_view_if_needed()

    last_sec_box = last_sec.bounding_box()
    actions_box = actions.bounding_box()
    assert last_sec_box is not None and actions_box is not None
    assert actions_box["y"] >= last_sec_box["y"] + last_sec_box["height"] - 8, (
        f"Bottom action bar must appear below final operator section: last={last_sec_box}, actions={actions_box}"
    )


# ---------------------------------------------------------------------------
# App Interaction Helpers (Web-First, Zero Sleeps)
# ---------------------------------------------------------------------------

def wait_for_map_ready(page: Page, *, timeout: int = 30_000) -> None:
    """Wait until antenas.json has hydrated and MapLibre canvas has mounted."""
    page.wait_for_function(
        """() => {
            const el = document.querySelector('#map-filter-antennas-summary .filter-count-total');
            if (!el) return false;
            const txt = (el.textContent || '').trim();
            return txt.length > 0 && txt !== '0' && Boolean(document.querySelector('canvas.maplibregl-canvas'));
        }""",
        timeout=timeout,
    )


def get_card(page: Page) -> Locator:
    return page.get_by_test_id("antenna-info-card")


def get_section(page: Page, operator_key: str) -> Locator:
    return page.locator(
        f'[data-testid="antenna-info-card"] [data-testid="operator-section"][data-operator="{operator_key}"]'
    )


def _navigate_map_hash_preserving_state(page: Page, target_hash: str) -> None:
    """Update the map hash via history.replaceState while preserving history.state.

    TanStack Router wraps window.history.replaceState and notifies search-param
    subscribers synchronously without dispatching a browser popstate(state=null)
    that would clear an active permanent highlight (__webAntenasPinnedHighlight).
    """
    page.evaluate(
        """(newHash) => {
            const curState = window.history.state;
            const nextState =
                curState && typeof curState === 'object'
                    ? { ...curState }
                    : { __TSR_index: 0 };
            window.history.replaceState(nextState, '', newHash);
        }""",
        target_hash,
    )


def _reset_hash_to_root(page: Page, *, timeout: int = 3000) -> None:
    """Reset hash to '#/' preserving history.state and await 2 rAF ticks so React effects flush."""
    cur_hash = page.evaluate("() => window.location.hash")
    if cur_hash != "#/" and cur_hash != "":
        _navigate_map_hash_preserving_state(page, "#/")
    page.evaluate(
        "() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))"
    )
    page.wait_for_function(
        "() => window.location.hash === '#/' || window.location.hash === ''",
        timeout=timeout,
    )


def open_station(
    page: Page,
    target: ExpectedCard | str,
    *,
    timeout: int = 12_000,
    expect_card: bool = True,
) -> Locator:
    """Open an antenna card via hash deep-link, avoiding appliedGidRef deduplication."""
    target_hash = target.deep_link_hash if isinstance(target, ExpectedCard) else target
    if not target_hash.startswith("#"):
        target_hash = "#" + target_hash

    if expect_card and page.evaluate(
        "() => Boolean(window.history.state && window.history.state.__webAntenasStationCard)"
    ):
        close_station(page)

    current_hash = page.evaluate("() => window.location.hash")
    current_params = parse_deeplink_params(current_hash)
    target_params = parse_deeplink_params(target_hash)
    same_target = current_hash == target_hash or (
        (
            bool(target_params.get("gid"))
            and current_params.get("gid", "") == target_params.get("gid", "")
            and (
                not current_params.get("id")
                or not target_params.get("id")
                or current_params.get("id") == target_params.get("id")
            )
        )
        or (
            bool(target_params.get("id"))
            and current_params.get("id", "") == target_params.get("id", "")
        )
    )
    if same_target:
        _reset_hash_to_root(page)

    _navigate_map_hash_preserving_state(page, target_hash)

    card = get_card(page)
    if expect_card:
        expect(card).to_be_visible(timeout=timeout)
        if isinstance(target, ExpectedCard):
            # Ensure card has switched to the target station (not stale previous card)
            expect(
                card.locator(
                    f'[data-testid="operator-section"][data-operator="{target.primary_section.operator_key}"]'
                    f' [data-testid="station-code-link"]'
                ).first
            ).to_be_visible(timeout=timeout)
            expect(
                card.locator(
                    f'[data-testid="operator-section"][data-operator="{target.primary_section.operator_key}"]'
                )
            ).to_contain_text(target.primary_gid, timeout=timeout)
            wait_for_lazy_signals(page, target, timeout=timeout)
    return card


def wait_for_lazy_signals(page: Page, expected: ExpectedCard, *, timeout: int = 12_000) -> None:
    """Wait for lazy-loaded UNICO/RMR/eliminaciones signals if expected on this card."""
    for sec in expected.sections:
        sec_loc = get_section(page, sec.operator_key)
        if sec.unico_fase is not None:
            expect(sec_loc.get_by_test_id("unico-5g-badge")).to_be_visible(timeout=timeout)
        if sec.rmr_distance_text is not None:
            expect(sec_loc.get_by_test_id("rmr-5g-badge")).to_be_visible(timeout=timeout)
        for row in sec.frequency_rows:
            if not row.has_active:
                expect(
                    sec_loc.locator(
                        f'[data-testid="frequency-row"][data-freq="{row.normalized_freq}"][data-status="deleted"]'
                    )
                ).to_be_visible(timeout=timeout)
            elif any(not d.is_active for d in row.declarations) and row.extra_count > 0:
                expect(
                    sec_loc.locator(
                        f'[data-testid="frequency-row"][data-freq="{row.normalized_freq}"] '
                        f'[data-testid="frequency-extra-badge"]'
                    )
                ).to_have_text(f"+{row.extra_count}", timeout=timeout)


def close_station(page: Page, *, method: str = "auto", timeout: int = 5000) -> None:
    card = get_card(page)
    if card.count() == 0:
        return
    if method == "escape":
        page.keyboard.press("Escape")
    elif method == "back":
        page.go_back()
    elif method == "button":
        page.get_by_test_id("antenna-card-close").click()
    else:
        # "auto": desktop uses visible X button; mobile has hidden topbar/X and closes via Escape
        if is_effective_mobile(page):
            expect(page.get_by_test_id("antenna-card-close")).not_to_be_visible()
            page.keyboard.press("Escape")
        else:
            page.get_by_test_id("antenna-card-close").click()
    expect(card).to_have_count(0, timeout=timeout)
    page.wait_for_function(
        "() => !window.history.state || !window.history.state.__webAntenasStationCard",
        timeout=3000,
    )


def open_sections_drawer(page: Page) -> Locator:
    drawer = page.locator("#sections-drawer")
    if page.locator("#sections-drawer.is-open").count() > 0:
        return drawer
    mobile_btn = page.locator("#mobile-open-sections-btn")
    desktop_btn = page.locator("#desktop-open-sections-btn")
    if mobile_btn.count() > 0 and mobile_btn.first.is_visible():
        mobile_btn.first.click()
    else:
        desktop_btn.first.click()
    expect(page.locator("#sections-drawer.is-open")).to_have_count(1, timeout=4000)
    return drawer


def close_sections_drawer(page: Page) -> None:
    if page.locator("#sections-drawer.is-open").count() == 0:
        return
    page.locator("#sections-drawer-close-btn").click()
    expect(page.locator("#sections-drawer.is-open")).to_have_count(0, timeout=4000)


def set_theme(page: Page, target_theme: str) -> None:
    """Switch app theme via #theme-toggle-btn until html[data-theme] matches target_theme."""
    assert target_theme in ("light", "dark")
    current = page.evaluate("() => document.documentElement.getAttribute('data-theme') || 'light'")
    if current == target_theme:
        return
    was_open = page.locator("#sections-drawer.is-open").count() > 0
    if not was_open:
        open_sections_drawer(page)
    page.locator("#theme-toggle-btn").click()
    page.wait_for_function(
        "(t) => (document.documentElement.getAttribute('data-theme') || 'light') === t",
        arg=target_theme,
        timeout=4000,
    )
    if not was_open:
        close_sections_drawer(page)


def _is_sections_drawer_occluded(page: Page) -> bool:
    """Return True if an open fullscreen antenna card physically covers #sections-drawer-close-btn."""
    return bool(
        page.evaluate(
            """() => {
                const drawer = document.querySelector('#sections-drawer.is-open');
                if (!drawer) return false;
                const card = document.querySelector(
                    '[data-testid="antenna-info-card"][data-mobile-fullscreen="true"]'
                );
                if (!card) return false;
                const closeBtn = document.querySelector('#sections-drawer-close-btn');
                if (closeBtn) {
                    const rect = closeBtn.getBoundingClientRect();
                    if (rect.width > 0 && rect.height > 0) {
                        const cx = rect.left + rect.width / 2;
                        const cy = rect.top + rect.height / 2;
                        const hit = document.elementFromPoint(cx, cy);
                        if (hit && card.contains(hit)) {
                            return true;
                        }
                    }
                }
                const cardZ = Number.parseInt(window.getComputedStyle(card).zIndex, 10);
                const drawerZ = Number.parseInt(window.getComputedStyle(drawer).zIndex, 10);
                if (!Number.isNaN(cardZ) && !Number.isNaN(drawerZ) && cardZ >= drawerZ) {
                    const cardRect = card.getBoundingClientRect();
                    const drawerRect = drawer.getBoundingClientRect();
                    const overlaps =
                        cardRect.width > 0 &&
                        cardRect.height > 0 &&
                        cardRect.left <= drawerRect.right &&
                        cardRect.right >= drawerRect.left &&
                        cardRect.top <= drawerRect.bottom &&
                        cardRect.bottom >= drawerRect.top;
                    if (overlaps) return true;
                }
                return false;
            }"""
        )
    )


def toggle_view_mode(
    page: Page,
    *,
    target_mobile: bool,
    close_drawer: bool | None = None,
) -> None:
    """Toggle manual #view-mode-toggle-btn until aria-checked equals target_mobile."""
    was_open = page.locator("#sections-drawer.is-open").count() > 0
    if not was_open:
        open_sections_drawer(page)
    toggle = page.locator("#view-mode-toggle-btn")
    current_checked = toggle.get_attribute("aria-checked") == "true"
    if current_checked != target_mobile:
        toggle.click()
        expected_attr = "mobile" if target_mobile else "desktop"
        page.wait_for_function(
            "(m) => document.documentElement.getAttribute('data-view-mode') === m",
            arg=expected_attr,
            timeout=4000,
        )
    should_close = close_drawer is True or (close_drawer is None and not was_open)
    if should_close and not _is_sections_drawer_occluded(page):
        close_sections_drawer(page)


def is_effective_mobile(page: Page) -> bool:
    return bool(
        page.evaluate(
            """() => {
                const vm = document.documentElement.getAttribute('data-view-mode');
                if (vm === 'mobile') return true;
                if (vm === 'desktop') return false;
                return window.innerWidth <= 860;
            }"""
        )
    )


def open_filters_panel(page: Page) -> None:
    if is_effective_mobile(page):
        if page.locator("aside.filter-sidebar.is-mobile-open").count() == 0:
            page.locator("#mobile-open-filters-btn").click()
            expect(page.locator("aside.filter-sidebar.is-mobile-open")).to_have_count(1, timeout=4000)
    else:
        if page.locator("aside.filter-sidebar.is-collapsed").count() > 0:
            page.locator("#sidebar-reopen-btn").click()
            expect(page.locator("aside.filter-sidebar.is-collapsed")).to_have_count(0, timeout=4000)


def close_filters_panel_mobile(page: Page) -> None:
    if is_effective_mobile(page) and page.locator("aside.filter-sidebar.is-mobile-open").count() > 0:
        page.locator("#sidebar-collapse-btn").click()
        expect(page.locator("aside.filter-sidebar.is-mobile-open")).to_have_count(0, timeout=4000)


def isolate_operator_filter(page: Page, operator_key: str) -> None:
    """Leave ONLY ``operator_key`` active in the map operator filter."""
    open_filters_panel(page)
    # First ensure all operators are active so single-click isolation works predictably
    select_all = page.locator("#ops-select-all-btn")
    if select_all.count() > 0 and select_all.is_visible() and select_all.is_enabled():
        all_pressed = all(
            page.locator(f"#filter-op-{op}").get_attribute("aria-pressed") == "true"
            for op in ALL_OPERATORS
        )
        if not all_pressed:
            select_all.click()
            page.wait_for_function(
                """() => ['movistar','digi','orange','vodafone','otros']
                    .every(op => document.querySelector('#filter-op-' + op)?.getAttribute('aria-pressed') === 'true')""",
                timeout=3000,
            )

    page.locator(f"#filter-op-{operator_key}").click()
    page.wait_for_function(
        """(targetOp) => ['movistar','digi','orange','vodafone','otros'].every(op => {
            const el = document.querySelector('#filter-op-' + op);
            return el && el.getAttribute('aria-pressed') === (op === targetOp ? 'true' : 'false');
        })""",
        arg=operator_key,
        timeout=3000,
    )
    close_filters_panel_mobile(page)


def reset_filters_and_highlight(page: Page) -> None:
    has_highlight = page.locator("#map-code-highlight-banner").count() > 0
    has_filters = page.locator("#map-reset-filters-btn.has-active-filters").count() > 0
    if not has_highlight and not has_filters:
        page.wait_for_function(
            "() => !window.history.state || !window.history.state.__webAntenasPinnedHighlight",
            timeout=3000,
        )
        return
    open_filters_panel(page)
    reset_btn = page.locator("#map-reset-filters-btn")
    if reset_btn.count() > 0 and reset_btn.is_visible():
        reset_btn.click()
    expect(page.locator("#map-code-highlight-banner")).to_have_count(0, timeout=4000)
    expect(page.locator("#map-reset-filters-btn.has-active-filters")).to_have_count(0, timeout=4000)
    page.wait_for_function(
        "() => !window.history.state || !window.history.state.__webAntenasPinnedHighlight",
        timeout=3000,
    )
    close_filters_panel_mobile(page)


def reset_app_state(page: Page, *, expected_mobile: bool) -> None:
    """Deterministically restore a warm page to clean idle map state between tests."""
    # 1. Ensure we are on the map route first if a test navigated to /novedades or /eliminaciones
    if not page.evaluate("() => window.location.hash === '' || window.location.hash.startsWith('#/?') || window.location.hash === '#/'"):
        page.evaluate("() => { window.location.hash = '#/'; }")
        wait_for_map_ready(page, timeout=15_000)

    # 2. Close antenna card if open and wait for async overlay history.back() to settle
    close_btn = page.get_by_test_id("antenna-card-close")
    if close_btn.count() > 0 and close_btn.first.is_visible():
        close_btn.first.click()
        expect(get_card(page)).to_have_count(0, timeout=4000)
    elif get_card(page).count() > 0:
        page.keyboard.press("Escape")
        expect(get_card(page)).to_have_count(0, timeout=4000)
    page.wait_for_function(
        "() => !window.history.state || !window.history.state.__webAntenasStationCard",
        timeout=3000,
    )

    # 3. Close sections drawer if open
    close_sections_drawer(page)

    # 4. Restore light theme
    if page.evaluate("() => (document.documentElement.getAttribute('data-theme') || 'light') !== 'light'"):
        set_theme(page, "light")

    # 5. Clear any accidental manual view-mode override on warm page
    if page.evaluate("() => document.documentElement.hasAttribute('data-view-mode')"):
        open_sections_drawer(page)
        toggle = page.locator("#view-mode-toggle-btn")
        if (toggle.get_attribute("aria-checked") == "true") != expected_mobile:
            toggle.click()
        page.evaluate(
            """() => {
                localStorage.removeItem('radiomapa-view-mode');
                document.documentElement.removeAttribute('data-view-mode');
            }"""
        )
        close_sections_drawer(page)

    # 6. Clear filters & permanent highlight
    reset_filters_and_highlight(page)

    # 7. Clear clipboard spy
    clear_clipboard_spy(page)

    # 8. Reset hash to '#/' and await hashchange + 2 rAFs so MapaView clears appliedGidRef
    if page.evaluate("() => window.location.hash !== '#/' && window.location.hash !== ''"):
        _reset_hash_to_root(page)
