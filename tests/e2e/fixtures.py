"""Dynamic real-data fixture discovery and ground-truth expectations for E2E tests.

Uses only Python 3.12 standard library modules and derives all expected UI
values directly from ``dist/data/*.json`` (or ``public/data/*.json``) according
to the public contracts documented in ``PROJECT.md`` and ``ORIGINAL_REQUEST.md``.
"""

from __future__ import annotations

import argparse
import functools
import json
import math
import os
import re
import sys
import time
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any, Callable
from urllib.parse import quote
from zoneinfo import ZoneInfo

MADRID_TZ = ZoneInfo("Europe/Madrid")
REPO_ROOT = Path(__file__).resolve().parents[2]

SHARED_SITE_OPERATOR_ORDER: tuple[str, ...] = (
    "movistar",
    "digi",
    "orange",
    "vodafone",
    "otros",
)
OPERATOR_ORDER_INDEX: dict[str, int] = {
    op: idx for idx, op in enumerate(SHARED_SITE_OPERATOR_ORDER)
}

OPERATOR_DISPLAY_NAMES: dict[str, str] = {
    "movistar": "TELEFÓNICA",
    "digi": "DIGI",
    "orange": "ORANGE",
    "vodafone": "VODAFONE",
}

OPERATOR_BRAND_COLORS: dict[str, str] = {
    "movistar": "#0066CC",
    "digi": "#7C3AED",
    "orange": "#EA580C",
    "vodafone": "#DC2626",
    "otros": "#64748B",
}

YEAR_SUFFIX_RE = re.compile(r"-(\d{2})\d*$")
FREQ_NUMS_RE = re.compile(r"(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)")
DDMMYYYY_PREFIX_RE = re.compile(r"^(\d{2}/\d{2}/\d{4})\b")
UNIT_SUFFIX_RE = re.compile(r"\s*(?:MHz|GHz)\s*$", re.IGNORECASE)

MINETUR_BASE_URL = "https://geoportal.minetur.gob.es/VCTEL/detalleEstacion.do?emplazamiento="
MULTI_OP_CLUSTER_RADIUS_M = 18.0
SUBSIDY_MAX_KM = 1.2


# ---------------------------------------------------------------------------
# Pure normalization / formatting helpers (PROJECT.md § Interface Contracts #1)
# ---------------------------------------------------------------------------

def normalize_band_code(raw_ref: str) -> str:
    """Remove all internal and surrounding whitespace from a MINETUR band code."""
    return re.sub(r"\s+", "", (raw_ref or "").strip())


def extract_declaration_year(raw_ref: str) -> int | None:
    """Extract 4-digit year from first 2 digits after the hyphen in band code."""
    code = normalize_band_code(raw_ref)
    match = YEAR_SUFFIX_RE.search(code)
    if not match:
        return None
    yy = int(match.group(1))
    return (1900 + yy) if yy >= 80 else (2000 + yy)


def normalize_frequency_range(raw_freq: str) -> str:
    """Strip MHz/GHz suffix and normalize spacing around the hyphen."""
    cleaned = UNIT_SUFFIX_RE.sub("", (raw_freq or "").strip())
    cleaned = re.sub(r"\s*-\s*", " - ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned


def _parse_freq_bounds(normalized_freq: str) -> tuple[float, float] | None:
    m = FREQ_NUMS_RE.search(normalized_freq)
    if not m:
        return None
    return float(m.group(1)), float(m.group(2))


def is_mmwave_26ghz_range(normalized_freq: str) -> bool:
    bounds = _parse_freq_bounds(normalized_freq)
    if not bounds:
        return False
    lo, hi = bounds
    return 24.0 <= lo <= 30.0 and 24.0 <= hi <= 30.0


def format_frequency_display(normalized_freq: str) -> str:
    if is_mmwave_26ghz_range(normalized_freq):
        return f"{normalized_freq} GHz"
    return normalized_freq


def get_frequency_sort_mhz(normalized_freq: str) -> float:
    bounds = _parse_freq_bounds(normalized_freq)
    if not bounds:
        return float("inf")
    lo = bounds[0]
    if is_mmwave_26ghz_range(normalized_freq):
        return lo * 1000.0
    return lo


def format_spanish_date_ddmmyyyy(value: str | None) -> str:
    """Format ISO timestamp or 'DD/MM/YYYY ...' string into DD/MM/YYYY (Europe/Madrid)."""
    if not value:
        return "—"
    raw = value.strip()
    if not raw:
        return "—"
    prefix = DDMMYYYY_PREFIX_RE.match(raw)
    if prefix:
        return prefix.group(1)
    try:
        iso = raw[:-1] + "+00:00" if raw.endswith("Z") else raw
        dt = datetime.fromisoformat(iso)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=MADRID_TZ)
        return dt.astimezone(MADRID_TZ).strftime("%d/%m/%Y")
    except ValueError:
        return "—"


def format_station_address(dir_: str | None, mun: str | None, prov: str | None) -> str:
    """Format 'CALLE · MUNICIPIO (PROVINCIA)' with clean empty-dir fallback."""
    street = (dir_ or "").strip()
    municipality = (mun or "").strip()
    province = (prov or "").strip()
    if municipality and province:
        location = f"{municipality} ({province})"
    else:
        location = municipality or province
    if street and location:
        return f"{street} · {location}"
    return street or location or "—"


def format_coords_6dec(lat: float, lon: float) -> str:
    return f"{lat:.6f}, {lon:.6f}"


def format_distance_text(dist_km: float) -> str:
    if dist_km < 1.0:
        meters = math.floor(dist_km * 1000.0 + 0.5)
        return f"{meters} m"
    return f"{dist_km:.2f}".replace(".", ",") + " km"


def minetur_url(gid: str) -> str:
    return f"{MINETUR_BASE_URL}{quote(gid, safe='')}"


def google_maps_pin_url(lat: float, lon: float) -> str:
    return f"https://www.google.com/maps/search/?api=1&query={lat:.6f},{lon:.6f}"


def street_view_url(lat: float, lon: float) -> str:
    return f"https://www.google.com/maps/@?api=1&map_action=pano&viewpoint={lat:.6f},{lon:.6f}"


def deep_link_hash(gid: str, antenna_id: str) -> str:
    return f"#/?gid={quote(gid, safe='')}&id={quote(antenna_id, safe='')}"


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6_371_008.8
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (
        math.sin(dlat / 2.0) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(dlon / 2.0) ** 2
    )
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def classify_bands(antenna: dict[str, Any]) -> frozenset[str]:
    bands: set[str] = set()
    for conc in antenna.get("concesiones") or []:
        bounds = _parse_freq_bounds(normalize_frequency_range(conc.get("freq", "")))
        if not bounds:
            continue
        lo, hi = bounds
        if 24.0 <= lo <= 30.0:
            bands.add("N258")
        elif 750.0 <= lo <= 795.0:
            bands.add("N28+" if (hi - lo) >= 20.0 else "N28")
        elif 820.0 <= lo <= 870.0:
            bands.add("B20")
        elif 920.0 <= lo <= 965.0:
            bands.add("G9")
        elif 1800.0 <= lo <= 1885.0:
            bands.add("B3")
        elif 2100.0 <= lo <= 2175.0:
            bands.add("B1")
        elif 2570.0 <= lo <= 2619.0:
            bands.add("B38")
        elif 2619.0 < lo <= 2700.0:
            bands.add("B7")
        elif 3400.0 <= lo <= 3850.0:
            bands.add("N78")
    return frozenset(bands)


def is_cartel_5g(antenna: dict[str, Any], bands: frozenset[str] | None = None) -> bool:
    if antenna.get("op") != "movistar":
        return False
    b = bands if bands is not None else classify_bands(antenna)
    return b == frozenset(("N78", "B3")) or b == frozenset(("N78", "B7"))


# ---------------------------------------------------------------------------
# Expected ViewModel Dataclasses
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class ExpectedDeclaration:
    code: str
    raw_code: str
    year: int | None
    is_active: bool
    antenna_correspondence: str
    first_seen: str
    last_updated: str
    last_seen: str
    source_gid: str


@dataclass(frozen=True)
class ExpectedFrequencyRow:
    normalized_freq: str
    display_freq: str
    sort_freq_mhz: float
    oldest_year: int | None
    extra_count: int
    has_active: bool
    declarations: tuple[ExpectedDeclaration, ...]
    default_selected_index: int


@dataclass(frozen=True)
class ExpectedOperatorSection:
    antenna_id: str
    gid: str
    operator_key: str
    display_name: str
    op_raw: str
    brand_color: str
    is_cartel_5g: bool
    lat: float
    lon: float
    formatted_address: str
    formatted_coords: str
    antenna_codes: tuple[tuple[str, str], ...]
    concesiones_state: str
    frequency_rows: tuple[ExpectedFrequencyRow, ...]
    unico_fase: int | None
    unico_distance_text: str | None
    unico_distance_km: float | None
    rmr_distance_text: str | None
    rmr_distance_km: float | None

    def row_by_freq(self, normalized_freq: str) -> ExpectedFrequencyRow:
        for row in self.frequency_rows:
            if row.normalized_freq == normalized_freq:
                return row
        raise KeyError(f"Frequency {normalized_freq!r} not found on {self.antenna_id}")


@dataclass(frozen=True)
class ExpectedCard:
    primary_id: str
    primary_gid: str
    deep_link_hash: str
    site_lat: float
    site_lon: float
    sections: tuple[ExpectedOperatorSection, ...]
    has_mobile_quick_jump: bool
    google_maps_url: str
    street_view_url: str

    @property
    def primary_section(self) -> ExpectedOperatorSection:
        for sec in self.sections:
            if sec.antenna_id == self.primary_id:
                return sec
        return self.sections[0]

    def section(self, operator_key: str) -> ExpectedOperatorSection:
        for sec in self.sections:
            if sec.operator_key == operator_key:
                return sec
        raise KeyError(f"Operator {operator_key!r} not in card {self.primary_id}")

    @property
    def operator_order(self) -> list[str]:
        return [sec.operator_key for sec in self.sections]


# ---------------------------------------------------------------------------
# Data directory resolution & spatial/dataset indexing
# ---------------------------------------------------------------------------

def resolve_data_dir(explicit_dir: str | Path | None = None) -> Path:
    if explicit_dir is not None and str(explicit_dir).strip():
        explicit_path = Path(explicit_dir)
        if not (explicit_path / "antenas.json").is_file():
            raise FileNotFoundError(
                f"Explicit data directory does not contain antenas.json: {explicit_path.resolve()}"
            )
        return explicit_path.resolve()

    env_data = os.environ.get("E2E_DATA_DIR", "").strip()
    if env_data:
        env_path = Path(env_data)
        if not (env_path / "antenas.json").is_file():
            raise FileNotFoundError(
                f"E2E_DATA_DIR does not contain antenas.json: {env_path.resolve()}"
            )
        return env_path.resolve()

    candidates: list[Path] = []
    env_dist = os.environ.get("E2E_DIST_DIR", "").strip()
    if env_dist:
        candidates.append(Path(env_dist) / "data")
    candidates.append(REPO_ROOT / "dist" / "data")
    candidates.append(REPO_ROOT / "public" / "data")

    for candidate in candidates:
        if (candidate / "antenas.json").is_file():
            return candidate.resolve()
    searched = ", ".join(str(c) for c in candidates)
    raise FileNotFoundError(f"Could not locate antenas.json in any of: {searched}")


def _cluster_multi_op_18m(
    antenas: list[dict[str, Any]],
    cartel_indices: set[int],
) -> dict[int, list[int]]:
    """Exact < 18 m multi-operator complete-linkage clustering (max 1 per operator).

    Carteles 5G are excluded and stay isolated single-member sites.
    """
    cell_deg = max(0.0006, MULTI_OP_CLUSTER_RADIUS_M / 111_320.0 / 0.65)
    grid: dict[tuple[int, int], list[int]] = {}
    for idx, ant in enumerate(antenas):
        if idx in cartel_indices:
            continue
        gx = math.floor(ant["lat"] / cell_deg)
        gy = math.floor(ant["lon"] / cell_deg)
        grid.setdefault((gx, gy), []).append(idx)

    # Collect all cross-operator pairs strictly within < 18.0 m
    pair_dist: dict[tuple[int, int], float] = {}
    edges: list[tuple[float, int, int]] = []
    for (gx, gy), bucket in grid.items():
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                neighbor_bucket = grid.get((gx + dx, gy + dy))
                if not neighbor_bucket:
                    continue
                for i in bucket:
                    ai = antenas[i]
                    for j in neighbor_bucket:
                        if j <= i:
                            continue
                        aj = antenas[j]
                        if ai["op"] == aj["op"]:
                            continue
                        d = haversine_m(ai["lat"], ai["lon"], aj["lat"], aj["lon"])
                        if d < MULTI_OP_CLUSTER_RADIUS_M:
                            key = (i, j)
                            if key not in pair_dist:
                                pair_dist[key] = d
                                edges.append((d, i, j))

    edges.sort(key=lambda e: (e[0], e[1], e[2]))

    # Complete-linkage greedy merge with max 1 station per operator
    member_to_cluster: dict[int, int] = {}
    clusters: dict[int, list[int]] = {}
    cluster_ops: dict[int, set[str]] = {}

    for _d, i, j in edges:
        ci = member_to_cluster.get(i, i)
        cj = member_to_cluster.get(j, j)
        if ci == cj:
            continue
        mi = clusters.get(ci, [i])
        mj = clusters.get(cj, [j])
        oi = cluster_ops.get(ci, {antenas[i]["op"]})
        oj = cluster_ops.get(cj, {antenas[j]["op"]})
        if oi & oj:
            continue
        # Complete-linkage check: every cross-pair must be < 18.0 m
        compatible = True
        for u in mi:
            for v in mj:
                a_idx, b_idx = (u, v) if u < v else (v, u)
                if (a_idx, b_idx) not in pair_dist:
                    compatible = False
                    break
            if not compatible:
                break
        if not compatible:
            continue
        merged = mi + mj
        merged_ops = oi | oj
        target = min(ci, cj)
        other = max(ci, cj)
        clusters[target] = merged
        cluster_ops[target] = merged_ops
        clusters.pop(other, None)
        cluster_ops.pop(other, None)
        for m in merged:
            member_to_cluster[m] = target

    site_members: dict[int, list[int]] = {}
    for idx in range(len(antenas)):
        cid = member_to_cluster.get(idx)
        if cid is None:
            site_members[idx] = [idx]
        else:
            site_members[idx] = clusters[cid]
    return site_members


def _greedy_subsidy_match(
    antenas: list[dict[str, Any]],
    band_sets: list[frozenset[str]],
    cartel_indices: set[int],
    records: list[dict[str, Any]],
    excluded_by_op: dict[str, set[int]] | None = None,
) -> tuple[dict[str, tuple[dict[str, Any], float]], dict[str, set[int]]]:
    cell = 0.02
    by_op_grid: dict[str, dict[tuple[int, int], list[tuple[int, float, float, int]]]] = {}
    for idx, ant in enumerate(antenas):
        if idx in cartel_indices:
            continue
        bs = band_sets[idx]
        has_n78 = "N78" in bs
        has_n28 = "N28" in bs or "N28+" in bs
        if not (has_n78 or has_n28):
            continue
        tier = 0 if (has_n78 or "N28+" in bs) else 1
        ant_op = "orange" if ant["op"] == "avatel" else ant["op"]
        gx = math.floor(ant["lat"] / cell)
        gy = math.floor(ant["lon"] / cell)
        by_op_grid.setdefault(ant_op, {}).setdefault((gx, gy), []).append(
            (idx, ant["lat"], ant["lon"], tier)
        )

    candidates: list[tuple[int, float, int, int, str]] = []
    for u_idx, rec in enumerate(records):
        raw_op = rec.get("op", "")
        op = "orange" if raw_op == "avatel" else raw_op
        grid = by_op_grid.get(op)
        if not grid:
            continue
        excluded = (excluded_by_op or {}).get(op, set())
        gx = math.floor(rec["lat"] / cell)
        gy = math.floor(rec["lon"] / cell)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for s_idx, slat, slon, tier in grid.get((gx + dx, gy + dy), ()):
                    if s_idx in excluded:
                        continue
                    dist_km = haversine_m(rec["lat"], rec["lon"], slat, slon) / 1000.0
                    if dist_km <= SUBSIDY_MAX_KM:
                        candidates.append((tier, dist_km, u_idx, s_idx, op))

    candidates.sort(key=lambda c: (c[0], c[1], c[2], c[3]))
    used_records: set[int] = set()
    used_stations: dict[str, set[int]] = {}
    matches: dict[str, tuple[dict[str, Any], float]] = {}

    for _tier, dist_km, u_idx, s_idx, op in candidates:
        if u_idx in used_records:
            continue
        op_used = used_stations.setdefault(op, set())
        if s_idx in op_used:
            continue
        used_records.add(u_idx)
        op_used.add(s_idx)
        matches[antenas[s_idx]["id"]] = (records[u_idx], dist_km)

    return matches, used_stations


class FixtureCatalog:
    """Session-cached catalog of real stations and computed ground-truth models."""

    def __init__(self, data_dir: Path) -> None:
        t0 = time.perf_counter()
        self.data_dir = data_dir

        with (data_dir / "antenas.json").open("r", encoding="utf-8") as fh:
            ant_payload = json.load(fh)
        with (data_dir / "unico-5g.json").open("r", encoding="utf-8") as fh:
            unico_payload = json.load(fh)
        with (data_dir / "redes-muy-rurales-5g.json").open("r", encoding="utf-8") as fh:
            rmr_payload = json.load(fh)
        with (data_dir / "novedades.json").open("r", encoding="utf-8") as fh:
            nov_payload = json.load(fh)
        with (data_dir / "eliminaciones.json").open("r", encoding="utf-8") as fh:
            elim_payload = json.load(fh)

        self.antenas_updated_at: str = ant_payload.get("updatedAt", "")
        self.active_last_seen_date: str = format_spanish_date_ddmmyyyy(self.antenas_updated_at)
        self.total_antenas: int = int(ant_payload.get("total", len(ant_payload["antenas"])))
        self.antenas: list[dict[str, Any]] = ant_payload["antenas"]

        self.by_id: dict[str, int] = {}
        self.by_gid: dict[str, list[int]] = {}
        self.band_sets: list[frozenset[str]] = []
        self.cartel_indices: set[int] = set()

        for idx, ant in enumerate(self.antenas):
            self.by_id[ant["id"]] = idx
            self.by_gid.setdefault(ant["gid"], []).append(idx)
            for mg in ant.get("mergedGids") or ():
                if mg != ant["gid"]:
                    self.by_gid.setdefault(mg, []).append(idx)
            bs = classify_bands(ant)
            self.band_sets.append(bs)
            if is_cartel_5g(ant, bs):
                self.cartel_indices.add(idx)

        self.site_members_by_idx = _cluster_multi_op_18m(self.antenas, self.cartel_indices)
        self.unico_matches, unico_used = _greedy_subsidy_match(
            self.antenas,
            self.band_sets,
            self.cartel_indices,
            unico_payload.get("antenas", []),
        )
        self.rmr_matches, _ = _greedy_subsidy_match(
            self.antenas,
            self.band_sets,
            self.cartel_indices,
            rmr_payload.get("antenas", []),
            excluded_by_op=unico_used,
        )

        # Index novedades (tipo == "frecuencia") by (antenna_id, normalized_ref)
        self.novedades_by_ant_ref: dict[tuple[str, str], dict[str, Any]] = {}
        self.novedades_by_ant: dict[str, list[dict[str, Any]]] = {}
        live_nov_gids: set[str] = set()
        for entry in nov_payload.get("novedades", []):
            if entry.get("tipo") != "frecuencia":
                continue
            aid = entry.get("antennaId", "")
            norm_ref = normalize_band_code(entry.get("codigoBanda", ""))
            if not aid or not norm_ref:
                continue
            # Also match merged station if antennaId belongs to a merged GID
            resolved_aid = self._resolve_live_antenna_id(aid, entry.get("codigo", ""), entry.get("op", ""))
            if not resolved_aid:
                continue
            self.novedades_by_ant_ref.setdefault((resolved_aid, norm_ref), entry)
            self.novedades_by_ant.setdefault(resolved_aid, []).append(entry)
            live_nov_gids.add(self.antenas[self.by_id[resolved_aid]]["gid"])
        self.live_novedad_freq_gids: frozenset[str] = frozenset(live_nov_gids)

        # Index eliminaciones (tipo == "frecuencia") by resolved live antenna_id
        self.eliminaciones_by_ant: dict[str, list[dict[str, Any]]] = {}
        live_elim_gids: set[str] = set()
        for entry in elim_payload.get("eliminaciones", []):
            if entry.get("tipo") != "frecuencia":
                continue
            aid = entry.get("antennaId", "")
            norm_ref = normalize_band_code(entry.get("codigoBanda", ""))
            if not aid or not norm_ref:
                continue
            resolved_aid = self._resolve_live_antenna_id(aid, entry.get("codigo", ""), entry.get("op", ""))
            if not resolved_aid:
                continue
            self.eliminaciones_by_ant.setdefault(resolved_aid, []).append(entry)
            live_elim_gids.add(self.antenas[self.by_id[resolved_aid]]["gid"])
        self.live_eliminacion_freq_gids: frozenset[str] = frozenset(live_elim_gids)

        self._section_cache: dict[int, ExpectedOperatorSection] = {}
        self._card_cache: dict[int, ExpectedCard] = {}
        self._slot_cache: dict[str, ExpectedCard] = {}
        self.load_seconds = time.perf_counter() - t0

    def _resolve_live_antenna_id(self, antenna_id: str, codigo: str, op: str) -> str | None:
        if antenna_id in self.by_id:
            return antenna_id
        if codigo and codigo in self.by_gid:
            for idx in self.by_gid[codigo]:
                if not op or self.antenas[idx]["op"] == op:
                    return self.antenas[idx]["id"]
        return None

    def _build_section(self, idx: int) -> ExpectedOperatorSection:
        cached = self._section_cache.get(idx)
        if cached is not None:
            return cached

        ant = self.antenas[idx]
        aid = ant["id"]
        op = ant["op"]
        op_raw = ant.get("opRaw", "")
        display_name = OPERATOR_DISPLAY_NAMES.get(op, op_raw or "OTROS")
        brand_color = OPERATOR_BRAND_COLORS.get(op, "#64748B")
        merged = list(ant.get("mergedGids") or [ant["gid"]])
        if not merged:
            merged = [ant["gid"]]
        codes_tuple = tuple((g, minetur_url(g)) for g in merged)
        default_correspondence = ", ".join(merged)

        raw_concs = ant.get("concesiones")
        elims = self.eliminaciones_by_ant.get(aid, [])

        if raw_concs is None:
            concesiones_state = "pending"
            active_list: list[dict[str, Any]] = []
        elif len(raw_concs) == 0 and len(elims) == 0:
            concesiones_state = "empty"
            active_list = []
        else:
            concesiones_state = "ready"
            active_list = list(raw_concs)

        active_refs: set[str] = set()
        grouped: dict[str, list[ExpectedDeclaration]] = {}

        for conc in active_list:
            raw_ref = conc.get("ref", "")
            norm_ref = normalize_band_code(raw_ref)
            norm_freq = normalize_frequency_range(conc.get("freq", ""))
            if not norm_freq:
                continue
            active_refs.add(norm_ref)
            nov = self.novedades_by_ant_ref.get((aid, norm_ref))
            first_seen = (
                format_spanish_date_ddmmyyyy(nov.get("fecha") or nov.get("scannedAt"))
                if nov
                else "—"
            )
            decl = ExpectedDeclaration(
                code=norm_ref,
                raw_code=raw_ref,
                year=extract_declaration_year(raw_ref),
                is_active=True,
                antenna_correspondence=default_correspondence,
                first_seen=first_seen,
                last_updated="—",
                last_seen=self.active_last_seen_date,
                source_gid=ant["gid"],
            )
            grouped.setdefault(norm_freq, []).append(decl)

        seen_deleted_refs: set[tuple[str, str]] = set()
        for elim in elims:
            raw_ref = elim.get("codigoBanda", "")
            norm_ref = normalize_band_code(raw_ref)
            norm_freq = normalize_frequency_range(elim.get("frecuencia", ""))
            if not norm_freq or not norm_ref:
                continue
            # Suppress if same ref reappeared active
            if norm_ref in active_refs:
                continue
            dedup_key = (norm_freq, norm_ref)
            if dedup_key in seen_deleted_refs:
                continue
            seen_deleted_refs.add(dedup_key)
            del_date = format_spanish_date_ddmmyyyy(elim.get("fecha") or elim.get("scannedAt"))
            elim_gid = (elim.get("codigo") or "").strip() or default_correspondence
            correspondence = default_correspondence if len(merged) > 1 else elim_gid
            decl = ExpectedDeclaration(
                code=norm_ref,
                raw_code=raw_ref,
                year=extract_declaration_year(raw_ref),
                is_active=False,
                antenna_correspondence=correspondence,
                first_seen="—",
                last_updated="—",
                last_seen=del_date,
                source_gid=elim_gid,
            )
            grouped.setdefault(norm_freq, []).append(decl)

        rows: list[ExpectedFrequencyRow] = []
        for norm_freq, decls in grouped.items():
            # Active asc by (year, code) first, then deleted asc by (year, code)
            decls_sorted = sorted(
                decls,
                key=lambda d: (
                    0 if d.is_active else 1,
                    d.year if d.year is not None else 999999,
                    d.code,
                ),
            )
            valid_years = [d.year for d in decls_sorted if d.year is not None]
            oldest_year = min(valid_years) if valid_years else None
            has_active = any(d.is_active for d in decls_sorted)
            rows.append(
                ExpectedFrequencyRow(
                    normalized_freq=norm_freq,
                    display_freq=format_frequency_display(norm_freq),
                    sort_freq_mhz=get_frequency_sort_mhz(norm_freq),
                    oldest_year=oldest_year,
                    extra_count=max(0, len(decls_sorted) - 1),
                    has_active=has_active,
                    declarations=tuple(decls_sorted),
                    default_selected_index=0,
                )
            )

        rows.sort(
            key=lambda r: (
                r.oldest_year if r.oldest_year is not None else 999999,
                r.sort_freq_mhz,
                r.normalized_freq,
            )
        )

        unico_entry = self.unico_matches.get(aid)
        rmr_entry = self.rmr_matches.get(aid)

        section = ExpectedOperatorSection(
            antenna_id=aid,
            gid=ant["gid"],
            operator_key=op,
            display_name=display_name,
            op_raw=op_raw,
            brand_color=brand_color,
            is_cartel_5g=(idx in self.cartel_indices),
            lat=float(ant["lat"]),
            lon=float(ant["lon"]),
            formatted_address=format_station_address(ant.get("dir"), ant.get("mun"), ant.get("prov")),
            formatted_coords=format_coords_6dec(float(ant["lat"]), float(ant["lon"])),
            antenna_codes=codes_tuple,
            concesiones_state=concesiones_state,
            frequency_rows=tuple(rows),
            unico_fase=int(unico_entry[0]["fase"]) if unico_entry else None,
            unico_distance_text=format_distance_text(unico_entry[1]) if unico_entry else None,
            unico_distance_km=unico_entry[1] if unico_entry else None,
            rmr_distance_text=format_distance_text(rmr_entry[1]) if rmr_entry else None,
            rmr_distance_km=rmr_entry[1] if rmr_entry else None,
        )
        self._section_cache[idx] = section
        return section

    def build_card_for_idx(self, idx: int) -> ExpectedCard:
        cached = self._card_cache.get(idx)
        if cached is not None:
            return cached
        primary = self.antenas[idx]
        member_idxs = list(self.site_members_by_idx[idx])
        member_idxs.sort(
            key=lambda m_idx: (
                OPERATOR_ORDER_INDEX.get(self.antenas[m_idx]["op"], 99),
                self.antenas[m_idx]["id"],
            )
        )
        sections = tuple(self._build_section(m_idx) for m_idx in member_idxs)
        site_lat = sum(self.antenas[m_idx]["lat"] for m_idx in member_idxs) / len(member_idxs)
        site_lon = sum(self.antenas[m_idx]["lon"] for m_idx in member_idxs) / len(member_idxs)
        card = ExpectedCard(
            primary_id=primary["id"],
            primary_gid=primary["gid"],
            deep_link_hash=deep_link_hash(primary["gid"], primary["id"]),
            site_lat=site_lat,
            site_lon=site_lon,
            sections=sections,
            has_mobile_quick_jump=len(sections) >= 3,
            google_maps_url=google_maps_pin_url(site_lat, site_lon),
            street_view_url=street_view_url(site_lat, site_lon),
        )
        self._card_cache[idx] = card
        return card

    def build_card_for_id(self, antenna_id: str) -> ExpectedCard:
        idx = self.by_id[antenna_id]
        return self.build_card_for_idx(idx)

    def build_card_for_gid(self, gid: str, operator_key: str | None = None) -> ExpectedCard:
        idxs = self.by_gid.get(gid, [])
        for idx in idxs:
            if operator_key is None or self.antenas[idx]["op"] == operator_key:
                return self.build_card_for_idx(idx)
        raise KeyError(f"No live station found for gid={gid!r} op={operator_key!r}")

    def _resolve_slot(
        self,
        slot_name: str,
        preferred_ids: tuple[str, ...],
        predicate: Callable[[int, dict[str, Any]], bool],
    ) -> ExpectedCard:
        cached = self._slot_cache.get(slot_name)
        if cached is not None:
            return cached

        for pid in preferred_ids:
            idx = self.by_id.get(pid)
            if idx is not None and predicate(idx, self.antenas[idx]):
                card = self.build_card_for_idx(idx)
                self._slot_cache[slot_name] = card
                return card

        for idx, ant in enumerate(self.antenas):
            if predicate(idx, ant):
                card = self.build_card_for_idx(idx)
                self._slot_cache[slot_name] = card
                return card

        raise RuntimeError(
            f"Fixture slot '{slot_name}' could not be resolved against {self.data_dir}: "
            f"0 stations matched predicate (preferred={preferred_ids})"
        )

    def _is_isolated(self, idx: int) -> bool:
        return len(self.site_members_by_idx[idx]) == 1

    def _has_no_subsidy(self, ant: dict[str, Any]) -> bool:
        aid = ant["id"]
        return aid not in self.unico_matches and aid not in self.rmr_matches

    def _has_no_history(self, ant: dict[str, Any]) -> bool:
        aid = ant["id"]
        return aid not in self.novedades_by_ant and aid not in self.eliminaciones_by_ant

    # ------------------------------------------------------------------
    # Named Verified Real Fixture Slots (36+ slots, self-healing)
    # ------------------------------------------------------------------

    @property
    def single_movistar(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if ant["op"] != "movistar" or not self._is_isolated(idx) or idx in self.cartel_indices:
                return False
            if "Ñ" not in ant["id"]:
                return False
            if ant.get("mergedGids") or not self._has_no_subsidy(ant) or not self._has_no_history(ant):
                return False
            sec = self._build_section(idx)
            has_dup = any(r.extra_count >= 2 for r in sec.frequency_rows)
            has_single = any(r.extra_count == 0 for r in sec.frequency_rows)
            years = [r.oldest_year for r in sec.frequency_rows if r.oldest_year is not None]
            has_same_year_tie = len(years) != len(set(years))
            has_recent_year = any(r.oldest_year in (2025, 2026) for r in sec.frequency_rows)
            has_space_ref = any(" " in d.raw_code for r in sec.frequency_rows for d in r.declarations)
            return (
                len(sec.frequency_rows) >= 5
                and has_dup
                and has_single
                and has_same_year_tie
                and has_recent_year
                and has_space_ref
            )

        return self._resolve_slot(
            "single_movistar",
            (
                "TELEFONICA MOVILES ESPAÑA, S.A.U. - 1500502",
                "TELEFONICA MOVILES ESPAÑA, S.A.U. - 1500041",
            ),
            pred,
        )

    @property
    def single_digi(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            return (
                ant["op"] == "digi"
                and self._is_isolated(idx)
                and "±" not in (ant.get("dir") or "")
                and len(ant.get("concesiones") or []) >= 1
            )

        return self._resolve_slot(
            "single_digi",
            (
                "DS MOBILE NETWORKS, S.L. - BI830002",
                "DS MOBILE NETWORKS, S.L. - MI810000",
            ),
            pred,
        )

    @property
    def single_orange(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if ant["op"] != "orange" or not self._is_isolated(idx) or ant.get("mergedGids"):
                return False
            if not self._has_no_subsidy(ant) or not self._has_no_history(ant):
                return False
            sec = self._build_section(idx)
            return len(sec.frequency_rows) >= 4 and any(r.extra_count >= 1 for r in sec.frequency_rows)

        return self._resolve_slot(
            "single_orange",
            (
                "ORANGE ESPAGNE, S.A.U. - CATR1901C",
                "ORANGE ESPAGNE, S.A.U. - GALR0226F",
            ),
            pred,
        )

    @property
    def single_vodafone(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if ant["op"] != "vodafone" or not self._is_isolated(idx) or ant.get("mergedGids"):
                return False
            if not self._has_no_subsidy(ant) or not self._has_no_history(ant):
                return False
            sec = self._build_section(idx)
            return len(sec.frequency_rows) >= 4 and any(r.extra_count >= 1 for r in sec.frequency_rows)

        return self._resolve_slot(
            "single_vodafone",
            ("VODAFONE ESPAÑA, S.A.U. - 12439",),
            pred,
        )

    @property
    def single_otros(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            return (
                ant["op"] == "otros"
                and self._is_isolated(idx)
                and bool((ant.get("opRaw") or "").strip())
                and len(ant.get("concesiones") or []) >= 1
            )

        return self._resolve_slot(
            "single_otros",
            (
                "UTE AIRE-ALVI-TVHORADADA - TABALL1",
                "TELE CARAVACA, S.L - TCVCAVILA",
            ),
            pred,
        )

    @property
    def cartel_5g_b3(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            return (
                idx in self.cartel_indices
                and "B3" in self.band_sets[idx]
                and self._is_isolated(idx)
                and self._has_no_subsidy(ant)
            )

        return self._resolve_slot(
            "cartel_5g_b3",
            (
                "TELEFONICA MOVILES ESPAÑA, S.A.U. - 1500555",
                "TELEFONICA MOVILES ESPAÑA, S.A.U. - 1502857",
            ),
            pred,
        )

    @property
    def cartel_5g_b7(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            return (
                idx in self.cartel_indices
                and "B7" in self.band_sets[idx]
                and self._is_isolated(idx)
                and self._has_no_subsidy(ant)
            )

        return self._resolve_slot(
            "cartel_5g_b7",
            ("TELEFONICA MOVILES ESPAÑA, S.A.U. - 1502799",),
            pred,
        )

    @property
    def cartel_5g_near_unico(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if idx not in self.cartel_indices or not self._has_no_subsidy(ant):
                return False
            sec = self._build_section(idx)
            return any(
                d.first_seen != "—" and d.first_seen != self.active_last_seen_date
                for r in sec.frequency_rows
                for d in r.declarations
            )

        return self._resolve_slot(
            "cartel_5g_near_unico",
            ("TELEFONICA MOVILES ESPAÑA, S.A.U. - 4604579",),
            pred,
        )

    @property
    def merged_2gid_vodafone(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            mg = ant.get("mergedGids") or []
            if ant["op"] != "vodafone" or not self._is_isolated(idx) or len(mg) != 2:
                return False
            if not self._has_no_subsidy(ant) or not self._has_no_history(ant):
                return False
            sec = self._build_section(idx)
            return any(r.extra_count >= 1 for r in sec.frequency_rows)

        return self._resolve_slot(
            "merged_2gid_vodafone",
            ("VODAFONE ESPAÑA, S.A. - 14835",),
            pred,
        )

    @property
    def merged_2gid_vodafone_shared(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            return (
                ant["op"] == "vodafone"
                and len(ant.get("mergedGids") or []) == 2
                and len(self.site_members_by_idx[idx]) == 2
            )

        return self._resolve_slot(
            "merged_2gid_vodafone_shared",
            ("VODAFONE ESPAÑA, S.A. - 86284",),
            pred,
        )

    @property
    def merged_2gid_movistar(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            return (
                ant["op"] == "movistar"
                and self._is_isolated(idx)
                and len(ant.get("mergedGids") or []) == 2
            )

        return self._resolve_slot(
            "merged_2gid_movistar",
            ("TELEFONICA MOVILES ESPAÑA, S.A.U. - 1501744",),
            pred,
        )

    @property
    def merged_3gid_orange(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            return (
                ant["op"] == "orange"
                and self._is_isolated(idx)
                and len(ant.get("mergedGids") or []) == 3
            )

        return self._resolve_slot(
            "merged_3gid_orange",
            ("ORANGE ESPAGNE, S.A.U. - GALR3918A",),
            pred,
        )

    @property
    def merged_5gid_orange(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            return (
                ant["op"] == "orange"
                and self._is_isolated(idx)
                and len(ant.get("mergedGids") or []) == 5
            )

        return self._resolve_slot(
            "merged_5gid_orange",
            ("ORANGE ESPAGNE, S.A.U. - CATR5937A",),
            pred,
        )

    @property
    def merged_6gid_orange(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            return ant["op"] == "orange" and len(ant.get("mergedGids") or []) >= 6

        return self._resolve_slot(
            "merged_6gid_orange",
            ("ORANGE ESPAGNE, S.A.U. - PVAR0006I",),
            pred,
        )

    @property
    def shared_2op_mov_digi(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            members = self.site_members_by_idx[idx]
            ops = {self.antenas[m]["op"] for m in members}
            return ant["op"] == "movistar" and ops == {"movistar", "digi"}

        return self._resolve_slot(
            "shared_2op_mov_digi",
            ("TELEFONICA MOVILES ESPAÑA, S.A.U. - 1502684",),
            pred,
        )

    @property
    def shared_3op_mov_digi_ora(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            members = self.site_members_by_idx[idx]
            ops = {self.antenas[m]["op"] for m in members}
            return ant["op"] == "movistar" and ops == {"movistar", "digi", "orange"}

        return self._resolve_slot(
            "shared_3op_mov_digi_ora",
            ("TELEFONICA MOVILES ESPAÑA, S.A.U. - 1500090",),
            pred,
        )

    @property
    def shared_4op(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            members = self.site_members_by_idx[idx]
            ops = {self.antenas[m]["op"] for m in members}
            return (
                ant["op"] == "movistar"
                and ops == {"movistar", "digi", "orange", "vodafone"}
                and all(self._has_no_subsidy(self.antenas[m]) for m in members)
            )

        return self._resolve_slot(
            "shared_4op",
            ("TELEFONICA MOVILES ESPAÑA, S.A.U. - 1500042",),
            pred,
        )

    @property
    def shared_5op(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            members = self.site_members_by_idx[idx]
            ops = {self.antenas[m]["op"] for m in members}
            return ant["op"] == "movistar" and ops == {"movistar", "digi", "orange", "vodafone", "otros"}

        return self._resolve_slot(
            "shared_5op",
            ("TELEFONICA MOVILES ESPAÑA, S.A.U. - 4900019",),
            pred,
        )

    @property
    def unico_fase1(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            m = self.unico_matches.get(ant["id"])
            return self._is_isolated(idx) and m is not None and int(m[0]["fase"]) == 1

        return self._resolve_slot(
            "unico_fase1",
            (
                "VODAFONE ESPAÑA, S.A.U. - 32428",
                "ORANGE ESPAGNE, S.A.U. - CYLR5834A",
            ),
            pred,
        )

    @property
    def unico_fase1_orange(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            m = self.unico_matches.get(ant["id"])
            return ant["op"] == "orange" and self._is_isolated(idx) and m is not None and int(m[0]["fase"]) == 1

        return self._resolve_slot(
            "unico_fase1_orange",
            ("ORANGE ESPAGNE, S.A.U. - CYLR5834A",),
            pred,
        )

    @property
    def unico_fase1_shared_movistar(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            m = self.unico_matches.get(ant["id"])
            members = self.site_members_by_idx[idx]
            if ant["op"] != "movistar" or len(members) < 2 or m is None or int(m[0]["fase"]) != 1:
                return False
            # At least one other member without UNICO badge
            return any(self.antenas[k]["id"] not in self.unico_matches for k in members if k != idx)

        return self._resolve_slot(
            "unico_fase1_shared_movistar",
            ("TELEFONICA MOVILES ESPAÑA, S.A.U. - 0400001",),
            pred,
        )

    @property
    def unico_fase2(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            m = self.unico_matches.get(ant["id"])
            return self._is_isolated(idx) and m is not None and int(m[0]["fase"]) == 2

        return self._resolve_slot(
            "unico_fase2",
            ("TELEFONICA MOVILES ESPAÑA, S.A.U. - 4603911",),
            pred,
        )

    @property
    def unico_shared_mixed_fases(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            members = self.site_members_by_idx[idx]
            if ant["op"] != "movistar" or len(members) < 3:
                return False
            fases = {
                int(self.unico_matches[self.antenas[k]["id"]][0]["fase"])
                for k in members
                if self.antenas[k]["id"] in self.unico_matches
            }
            has_none = any(self.antenas[k]["id"] not in self.unico_matches for k in members)
            return fases == {1, 2} and has_none

        return self._resolve_slot(
            "unico_shared_mixed_fases",
            ("TELEFONICA MOVILES ESPAÑA, S.A.U. - 1502266",),
            pred,
        )

    @property
    def rmr_meters(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            m = self.rmr_matches.get(ant["id"])
            return self._is_isolated(idx) and m is not None and m[1] < 1.0

        return self._resolve_slot(
            "rmr_meters",
            ("TELEFONICA MOVILES ESPAÑA, S.A.U. - 3302235",),
            pred,
        )

    @property
    def rmr_km(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            m = self.rmr_matches.get(ant["id"])
            return self._is_isolated(idx) and m is not None and m[1] >= 1.0

        return self._resolve_slot(
            "rmr_km",
            ("TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800127",),
            pred,
        )

    @property
    def extreme_das_plus62(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if not self._is_isolated(idx):
                return False
            sec = self._build_section(idx)
            return any(r.extra_count >= 30 for r in sec.frequency_rows)

        return self._resolve_slot(
            "extreme_das_plus62",
            ("ORANGE ESPAGNE, S.A.U. - VALR5333A",),
            pred,
        )

    @property
    def deleted_mixed_and_black(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if not self._is_isolated(idx) or ant["id"] not in self.eliminaciones_by_ant:
                return False
            sec = self._build_section(idx)
            has_mixed = any(
                r.has_active and any(not d.is_active for d in r.declarations)
                for r in sec.frequency_rows
            )
            black_rows = [r for r in sec.frequency_rows if not r.has_active]
            return has_mixed and len(black_rows) >= 2

        return self._resolve_slot(
            "deleted_mixed_and_black",
            (
                "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800215",
                "TELEFONICA MOVILES ESPAÑA, S.A.U. - 0200380",
            ),
            pred,
        )

    @property
    def deleted_mixed_and_black_secondary(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if not self._is_isolated(idx) or ant["id"] not in self.eliminaciones_by_ant:
                return False
            sec = self._build_section(idx)
            has_mixed = any(
                r.has_active and any(not d.is_active for d in r.declarations)
                for r in sec.frequency_rows
            )
            black_rows = [r for r in sec.frequency_rows if not r.has_active]
            return has_mixed and len(black_rows) >= 2

        return self._resolve_slot(
            "deleted_mixed_and_black_secondary",
            (
                "TELEFONICA MOVILES ESPAÑA, S.A.U. - 0200380",
                "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800215",
            ),
            pred,
        )

    @property
    def deleted_older_than_active(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if not self._is_isolated(idx) or ant["id"] not in self.eliminaciones_by_ant:
                return False
            sec = self._build_section(idx)
            for row in sec.frequency_rows:
                act_years = [d.year for d in row.declarations if d.is_active and d.year is not None]
                del_years = [d.year for d in row.declarations if not d.is_active and d.year is not None]
                if act_years and del_years and min(del_years) < min(act_years):
                    return True
            return False

        return self._resolve_slot(
            "deleted_older_than_active",
            ("TELEFONICA MOVILES ESPAÑA, S.A.U. - 2804836",),
            pred,
        )

    @property
    def deleted_pure_black_vodafone(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if ant["op"] != "vodafone" or not self._is_isolated(idx):
                return False
            if ant["id"] not in self.eliminaciones_by_ant:
                return False
            sec = self._build_section(idx)
            has_black = any(not r.has_active for r in sec.frequency_rows)
            has_active = any(r.has_active for r in sec.frequency_rows)
            return has_black and has_active

        return self._resolve_slot(
            "deleted_pure_black_vodafone",
            ("VODAFONE ESPAÑA, S.A.U. - 2115",),
            pred,
        )

    @property
    def deleted_multi_black_vodafone(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if ant["op"] != "vodafone" or ant["id"] not in self.eliminaciones_by_ant:
                return False
            sec = self._build_section(idx)
            black_rows = [r for r in sec.frequency_rows if not r.has_active]
            active_rows = [r for r in sec.frequency_rows if r.has_active]
            return len(black_rows) >= 2 and len(active_rows) >= 1

        return self._resolve_slot(
            "deleted_multi_black_vodafone",
            ("VODAFONE ESPAÑA, S.A.U. - 214723",),
            pred,
        )

    @property
    def deleted_mixed_merged_vodafone(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if ant["op"] != "vodafone" or len(ant.get("mergedGids") or []) < 2:
                return False
            if ant["id"] not in self.eliminaciones_by_ant:
                return False
            if not any(self.antenas[m]["op"] == "movistar" for m in self.site_members_by_idx[idx]):
                return False
            sec = self._build_section(idx)
            return any(
                r.has_active and any(not d.is_active for d in r.declarations)
                for r in sec.frequency_rows
            )

        return self._resolve_slot(
            "deleted_mixed_merged_vodafone",
            ("VODAFONE ESPAÑA, S.A.U. - 214722",),
            pred,
        )

    @property
    def mmwave_26ghz_orange(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if ant["op"] != "orange" or not self._is_isolated(idx) or "N258" not in self.band_sets[idx]:
                return False
            sec = self._build_section(idx)
            mm_rows = [r for r in sec.frequency_rows if is_mmwave_26ghz_range(r.normalized_freq)]
            if not mm_rows:
                return False
            mm_year = mm_rows[0].oldest_year
            same_year_rows = [r for r in sec.frequency_rows if r.oldest_year == mm_year]
            return len(same_year_rows) >= 2

        return self._resolve_slot(
            "mmwave_26ghz_orange",
            ("ORANGE ESPAGNE, S.A.U. - ANDR0826A",),
            pred,
        )

    @property
    def mmwave_26ghz_movistar(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if ant["op"] != "movistar" or not self._is_isolated(idx) or "N258" not in self.band_sets[idx]:
                return False
            sec = self._build_section(idx)
            mm_rows = [r for r in sec.frequency_rows if is_mmwave_26ghz_range(r.normalized_freq)]
            if not mm_rows:
                return False
            mm_year = mm_rows[0].oldest_year
            same_year_rows = [r for r in sec.frequency_rows if r.oldest_year == mm_year]
            return len(same_year_rows) >= 2

        return self._resolve_slot(
            "mmwave_26ghz_movistar",
            ("TELEFONICA MOVILES ESPAÑA, S.A.U. - 4604417",),
            pred,
        )

    @property
    def mmwave_26ghz_single_multi_year(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if ant["op"] != "movistar" or not self._is_isolated(idx) or "N258" not in self.band_sets[idx]:
                return False
            sec = self._build_section(idx)
            mhz_order = [r.sort_freq_mhz for r in sec.frequency_rows]
            return (
                len(sec.frequency_rows) >= 5
                and mhz_order != sorted(mhz_order)
                and any(len(r.declarations) >= 3 for r in sec.frequency_rows)
            )

        return self._resolve_slot(
            "mmwave_26ghz_single_multi_year",
            ("TELEFONICA MOVILES ESPAÑA, S.A.U. - 3300033",),
            pred,
        )

    @property
    def mmwave_26ghz_tiebreak_shared(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if ant["op"] != "movistar" or "N258" not in self.band_sets[idx]:
                return False
            if len(self.site_members_by_idx[idx]) < 2:
                return False
            sec = self._build_section(idx)
            mm_rows = [r for r in sec.frequency_rows if is_mmwave_26ghz_range(r.normalized_freq)]
            if not mm_rows:
                return False
            mm_year = mm_rows[0].oldest_year
            return sum(1 for r in sec.frequency_rows if r.oldest_year == mm_year) >= 3

        return self._resolve_slot(
            "mmwave_26ghz_tiebreak_shared",
            ("TELEFONICA MOVILES ESPAÑA, S.A.U. - 2803833",),
            pred,
        )

    @property
    def empty_concesiones(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            return (
                self._is_isolated(idx)
                and isinstance(ant.get("concesiones"), list)
                and len(ant["concesiones"]) == 0
                and ant["id"] not in self.eliminaciones_by_ant
            )

        return self._resolve_slot(
            "empty_concesiones",
            (
                "TELEFONICA MOVILES ESPAÑA, S.A.U. - 1502140",
                "TELEFONICA MOVILES ESPAÑA, S.A.U. - 1502141",
            ),
            pred,
        )

    @property
    def empty_dir_single(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            return (
                self._is_isolated(idx)
                and not (ant.get("dir") or "").strip()
                and bool((ant.get("mun") or "").strip())
                and bool((ant.get("prov") or "").strip())
                and len(ant.get("concesiones") or []) >= 1
            )

        return self._resolve_slot(
            "empty_dir_single",
            (
                "ORANGE ESPAGNE, S.A.U. - CLMR2100A",
                "VODAFONE ESPAÑA, S.A. - 28839",
            ),
            pred,
        )

    @property
    def empty_dir_vodafone(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if (
                ant["op"] != "vodafone"
                or not self._is_isolated(idx)
                or (ant.get("dir") or "").strip()
            ):
                return False
            sec = self._build_section(idx)
            return any(r.oldest_year == 2004 for r in sec.frequency_rows)

        return self._resolve_slot(
            "empty_dir_vodafone",
            ("VODAFONE ESPAÑA, S.A. - 28839",),
            pred,
        )

    @property
    def empty_dir_shared(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            return (
                len(self.site_members_by_idx[idx]) >= 2
                and not (ant.get("dir") or "").strip()
                and bool((ant.get("mun") or "").strip())
                and bool((ant.get("prov") or "").strip())
            )

        return self._resolve_slot(
            "empty_dir_shared",
            ("ORANGE ESPAGNE, S.A.U. - EXTR0568A",),
            pred,
        )

    @property
    def novedad_first_seen(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if not self._is_isolated(idx) or ant["id"] not in self.novedades_by_ant:
                return False
            sec = self._build_section(idx)
            return any(
                r.extra_count >= 1
                and any(d.first_seen != "—" for d in r.declarations)
                and any(d.first_seen == "—" for d in r.declarations)
                for r in sec.frequency_rows
            )

        return self._resolve_slot(
            "novedad_first_seen",
            ("ORANGE ESPAGNE, S.A.U. - ARAR0045D",),
            pred,
        )

    @property
    def novedad_and_deleted_combo(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            aid = ant["id"]
            if aid not in self.novedades_by_ant or aid not in self.eliminaciones_by_ant:
                return False
            sec = self._build_section(idx)
            has_nov = any(d.first_seen != "—" for r in sec.frequency_rows for d in r.declarations)
            has_del = any(not d.is_active for r in sec.frequency_rows for d in r.declarations)
            return has_nov and has_del

        return self._resolve_slot(
            "novedad_and_deleted_combo",
            ("ORANGE ESPAGNE, S.A.U. - CYLR0008A",),
            pred,
        )

    ALL_SLOT_NAMES: tuple[str, ...] = (
        "single_movistar",
        "single_digi",
        "single_orange",
        "single_vodafone",
        "single_otros",
        "cartel_5g_b3",
        "cartel_5g_b7",
        "cartel_5g_near_unico",
        "merged_2gid_vodafone",
        "merged_2gid_vodafone_shared",
        "merged_2gid_movistar",
        "merged_3gid_orange",
        "merged_5gid_orange",
        "merged_6gid_orange",
        "shared_2op_mov_digi",
        "shared_3op_mov_digi_ora",
        "shared_4op",
        "shared_5op",
        "unico_fase1",
        "unico_fase1_orange",
        "unico_fase1_shared_movistar",
        "unico_fase2",
        "unico_shared_mixed_fases",
        "rmr_meters",
        "rmr_km",
        "extreme_das_plus62",
        "deleted_mixed_and_black",
        "deleted_mixed_and_black_secondary",
        "deleted_older_than_active",
        "deleted_pure_black_vodafone",
        "deleted_multi_black_vodafone",
        "deleted_mixed_merged_vodafone",
        "mmwave_26ghz_orange",
        "mmwave_26ghz_movistar",
        "mmwave_26ghz_single_multi_year",
        "mmwave_26ghz_tiebreak_shared",
        "empty_concesiones",
        "empty_dir_single",
        "empty_dir_vodafone",
        "empty_dir_shared",
        "novedad_first_seen",
        "novedad_and_deleted_combo",
    )

    def validate_all(self) -> dict[str, ExpectedCard]:
        return {name: getattr(self, name) for name in self.ALL_SLOT_NAMES}


@functools.lru_cache(maxsize=2)
def _load_fixture_catalog_resolved(resolved: Path) -> FixtureCatalog:
    return FixtureCatalog(resolved)


def load_fixture_catalog(data_dir: str | Path | None = None) -> FixtureCatalog:
    resolved = resolve_data_dir(data_dir)
    return _load_fixture_catalog_resolved(resolved)


def _main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Validate all E2E real-data fixture slots against public/data or dist/data."
    )
    parser.add_argument(
        "--data-dir",
        type=Path,
        default=None,
        help="Path to data directory containing antenas.json (default: auto-discover).",
    )
    args = parser.parse_args(argv)

    t0 = time.perf_counter()
    try:
        catalog = load_fixture_catalog(args.data_dir)
    except FileNotFoundError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    resolved = catalog.validate_all()
    elapsed = time.perf_counter() - t0

    print(
        f"Loaded {catalog.total_antenas} antennas from {catalog.data_dir} "
        f"(active_last_seen={catalog.active_last_seen_date}, "
        f"carteles_5g={len(catalog.cartel_indices)}, "
        f"unico={len(catalog.unico_matches)}, rmr={len(catalog.rmr_matches)}) "
        f"in {catalog.load_seconds:.2f}s"
    )
    print(f"Validated {len(resolved)}/{len(catalog.ALL_SLOT_NAMES)} fixture slots in {elapsed:.2f}s total:\n")
    print(f"{'Slot':<34} {'GID':<12} {'Ops':<36} {'Rows':>4} {'Badges'}")
    print("-" * 112)
    for name, card in resolved.items():
        prim = card.primary_section
        ops_str = "->".join(card.operator_order)
        badges: list[str] = []
        if prim.is_cartel_5g:
            badges.append("Cartel5G")
        if prim.unico_fase:
            badges.append(f"UNICO-F{prim.unico_fase}({prim.unico_distance_text})")
        if prim.rmr_distance_text:
            badges.append(f"RMR({prim.rmr_distance_text})")
        if len(prim.antenna_codes) > 1:
            badges.append(f"merged={len(prim.antenna_codes)}")
        max_extra = max((r.extra_count for r in prim.frequency_rows), default=0)
        if max_extra > 0:
            badges.append(f"max+{max_extra}")
        del_rows = sum(1 for r in prim.frequency_rows if not r.has_active)
        if del_rows:
            badges.append(f"black={del_rows}")
        mixed_rows = sum(
            1
            for r in prim.frequency_rows
            if r.has_active and any(not d.is_active for d in r.declarations)
        )
        if mixed_rows:
            badges.append(f"mixed={mixed_rows}")
        print(
            f"{name:<34} {card.primary_gid:<12} {ops_str:<36} "
            f"{len(prim.frequency_rows):>4} {', '.join(badges) or '-'}"
        )
    return 0


if __name__ == "__main__":
    sys.exit(_main())
