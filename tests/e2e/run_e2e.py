#!/usr/bin/env python3
"""Canonical CLI runner for the WEB-DE-ANTENAS opaque-box Playwright E2E suite.

Responsibilities:
1. Dynamically bridges the split pyenv (playwright) / pipx (pytest) Python 3.12
   environments in an ABI-safe pure-Python PYTHONPATH step.
2. Serves ``dist/`` via an ephemeral stdlib ``ThreadingHTTPServer`` bound to
   ``127.0.0.1:0`` with pinned MIME types and ``Cache-Control: no-store``.
3. Supports ``--tier 1|2|3|4|5`` (repeatable), ``--all`` (default),
   ``--dist-dir``, ``--data-dir``, ``--headed``, ``--slow-mo``, and passthrough
   pytest arguments (including ``--collect-only`` / ``--co`` which skips the
   ``dist/`` requirement and HTTP server startup).
"""

from __future__ import annotations

import argparse
import functools
import http.server
import importlib.util
import os
import shutil
import subprocess
import sys
import threading
import urllib.error
import urllib.request
from pathlib import Path
from typing import Sequence

E2E_DIR = Path(__file__).resolve().parent
REPO_ROOT = E2E_DIR.parents[1]

TIER_FILES: dict[int, str] = {
    1: "test_tier1_features.py",
    2: "test_tier2_boundaries.py",
    3: "test_tier3_interactions.py",
    4: "test_tier4_workflows.py",
}

PINNED_MIME_TYPES: dict[str, str] = {
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".wasm": "application/wasm",
    ".html": "text/html; charset=utf-8",
}


class StaticDistHandler(http.server.SimpleHTTPRequestHandler):
    """Quiet static file handler with pinned MIME types and no-store caching."""

    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        **PINNED_MIME_TYPES,
    }

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        return


def start_static_server(dist_dir: Path) -> tuple[http.server.ThreadingHTTPServer, str, threading.Thread]:
    """Start an ephemeral static HTTP server for ``dist_dir`` on 127.0.0.1:0."""
    handler_cls = functools.partial(StaticDistHandler, directory=str(dist_dir))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler_cls)
    server.daemon_threads = True
    port = server.server_address[1]
    base_url = f"http://127.0.0.1:{port}/"
    thread = threading.Thread(target=server.serve_forever, name="e2e-static-http", daemon=True)
    thread.start()

    # Readiness probe (always tear down server & thread on error)
    try:
        with urllib.request.urlopen(f"{base_url}index.html", timeout=5) as resp:
            if resp.status != 200:
                raise RuntimeError(f"Static server readiness probe returned HTTP {resp.status}")
    except Exception:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)
        raise
    return server, base_url, thread


def discover_pytest_site_packages() -> list[str]:
    """Locate pure-Python pytest site-packages when split from sys.executable."""
    candidates: list[Path] = []
    pytest_bin = shutil.which("pytest")
    if pytest_bin:
        venv_root = Path(pytest_bin).resolve().parent.parent
        candidates.extend(sorted(venv_root.glob("lib/python*/site-packages")))
    fallback = Path("/opt/pipx/venvs/pytest/lib/python3.12/site-packages")
    if fallback.exists():
        candidates.append(fallback)
    seen: list[str] = []
    for path in candidates:
        s = str(path)
        if path.is_dir() and s not in seen:
            seen.append(s)
    return seen


def build_pytest_env(
    *,
    base_url: str | None,
    dist_dir: Path,
    data_dir: Path | None,
    headed: bool,
    slow_mo: int,
) -> dict[str, str]:
    env = os.environ.copy()

    # Bridge pytest site-packages if pytest is not already importable in sys.executable
    if importlib.util.find_spec("pytest") is None:
        extra_paths = discover_pytest_site_packages()
        if extra_paths:
            existing = env.get("PYTHONPATH", "")
            parts = [p for p in [str(REPO_ROOT), *extra_paths, existing] if p]
            env["PYTHONPATH"] = os.pathsep.join(parts)
    else:
        existing = env.get("PYTHONPATH", "")
        parts = [p for p in [str(REPO_ROOT), existing] if p]
        env["PYTHONPATH"] = os.pathsep.join(parts)

    # Default Playwright browsers path if unset and /opt/ms-playwright exists
    if not env.get("PLAYWRIGHT_BROWSERS_PATH") and Path("/opt/ms-playwright").is_dir():
        env["PLAYWRIGHT_BROWSERS_PATH"] = "/opt/ms-playwright"

    if base_url:
        env["E2E_BASE_URL"] = base_url
    else:
        env.pop("E2E_BASE_URL", None)

    env["E2E_DIST_DIR"] = str(dist_dir)
    if data_dir is not None:
        env["E2E_DATA_DIR"] = str(data_dir)
    if headed:
        env["E2E_HEADED"] = "1"
    if slow_mo > 0:
        env["E2E_SLOW_MO"] = str(slow_mo)

    return env


def resolve_tier_files(
    tiers: list[int] | None,
    run_all: bool,
    *,
    include_cemetery: bool = False,
) -> list[str]:
    selected: list[Path] = []
    cemetery_file = E2E_DIR / "test_cemetery_e2e.py"
    if run_all or (not tiers and not include_cemetery):
        for tier_num in (1, 2, 3, 4):
            selected.append(E2E_DIR / TIER_FILES[tier_num])
        # Auto-include Tier 5 white-box hardening tests if present
        selected.extend(sorted(E2E_DIR.glob("test_tier5_*.py")))
        if cemetery_file.is_file():
            selected.append(cemetery_file)
    else:
        seen_tiers: set[int] = set()
        for tier_num in tiers or []:
            if tier_num in seen_tiers:
                continue
            seen_tiers.add(tier_num)
            if tier_num in TIER_FILES:
                selected.append(E2E_DIR / TIER_FILES[tier_num])
            elif tier_num == 5:
                t5_files = sorted(E2E_DIR.glob("test_tier5_*.py"))
                if not t5_files:
                    raise FileNotFoundError(
                        "Requested --tier 5, but no tests/e2e/test_tier5_*.py files exist yet."
                    )
                selected.extend(t5_files)
            else:
                raise ValueError(f"Unsupported tier number: {tier_num}")
        if include_cemetery:
            if not cemetery_file.is_file():
                raise FileNotFoundError(
                    "Requested --cemetery, but tests/e2e/test_cemetery_e2e.py does not exist."
                )
            selected.append(cemetery_file)
    return [str(p) for p in selected]


def is_collect_only(extra_args: Sequence[str]) -> bool:
    for arg in extra_args:
        if arg in ("--collect-only", "--co") or arg.startswith("--collect-only="):
            return True
    return False


def parse_args(argv: Sequence[str] | None = None) -> tuple[argparse.Namespace, list[str]]:
    parser = argparse.ArgumentParser(
        description="Run WEB-DE-ANTENAS opaque-box Playwright E2E test suite."
    )
    parser.add_argument(
        "--tier",
        type=int,
        choices=(1, 2, 3, 4, 5),
        action="append",
        default=None,
        help="Tier to run (repeatable, e.g. --tier 1 --tier 2).",
    )
    parser.add_argument(
        "--cemetery",
        action="store_true",
        default=False,
        help="Run the Cemetery mode Playwright E2E suite (test_cemetery_e2e.py).",
    )
    parser.add_argument(
        "--all",
        action="store_true",
        default=False,
        help="Run all tiers and feature suites (default when --tier/--cemetery is not provided).",
    )
    parser.add_argument(
        "--dist-dir",
        type=Path,
        default=REPO_ROOT / "dist",
        help="Built static bundle directory to serve (default: <repo>/dist).",
    )
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=None,
        help="Optional data directory override for fixture discovery (default: dist/data or public/data).",
    )
    parser.add_argument(
        "--headed",
        action="store_true",
        default=False,
        help="Launch Chromium in headed mode for local debugging.",
    )
    parser.add_argument(
        "--slow-mo",
        type=int,
        default=0,
        help="Playwright slow_mo delay in milliseconds.",
    )
    args, extra = parser.parse_known_args(argv)
    if extra and extra[0] == "--":
        extra = extra[1:]
    return args, extra


def main(argv: Sequence[str] | None = None) -> int:
    args, extra_pytest_args = parse_args(argv)
    dist_dir = args.dist_dir.resolve()
    collect_only = is_collect_only(extra_pytest_args)

    try:
        selected_files = resolve_tier_files(
            args.tier,
            args.all,
            include_cemetery=args.cemetery,
        )
    except (FileNotFoundError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2

    if args.data_dir is not None:
        data_dir: Path | None = args.data_dir.resolve()
        if not (data_dir / "antenas.json").is_file():
            print(
                f"ERROR: Specified --data-dir does not contain antenas.json: '{data_dir}'.",
                file=sys.stderr,
            )
            return 2
    elif (dist_dir / "data" / "antenas.json").is_file():
        data_dir = (dist_dir / "data").resolve()
    elif (REPO_ROOT / "public" / "data" / "antenas.json").is_file():
        data_dir = (REPO_ROOT / "public" / "data").resolve()
    else:
        data_dir = None

    if collect_only:
        env = build_pytest_env(
            base_url=None,
            dist_dir=dist_dir,
            data_dir=data_dir,
            headed=args.headed,
            slow_mo=args.slow_mo,
        )
        cmd = [sys.executable, "-m", "pytest", *selected_files, *extra_pytest_args]
        proc = subprocess.run(cmd, cwd=str(REPO_ROOT), env=env)
        return proc.returncode

    index_html = dist_dir / "index.html"
    if not index_html.is_file():
        print(
            f"ERROR: Built app not found at '{index_html}'. "
            "Run 'npm run build' first or pass --dist-dir <path>.",
            file=sys.stderr,
        )
        return 2

    server = None
    try:
        server, base_url, _thread = start_static_server(dist_dir)
        env = build_pytest_env(
            base_url=base_url,
            dist_dir=dist_dir,
            data_dir=data_dir,
            headed=args.headed,
            slow_mo=args.slow_mo,
        )
        cmd = [sys.executable, "-m", "pytest", *selected_files, *extra_pytest_args]
        proc = subprocess.run(cmd, cwd=str(REPO_ROOT), env=env)
        return proc.returncode
    finally:
        if server is not None:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    sys.exit(main())
