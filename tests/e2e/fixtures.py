"""Dynamic real-data fixture discovery and ground-truth expectations for E2E tests.

Uses only Python 3.12 standard library modules and derives all expected UI
values directly from ``dist/data/*.json`` (or ``public/data/*.json``) according
to the public contracts documented in ``PROJECT.md`` and ``ORIGINAL_REQUEST.md``.
"""

from __future__ import annotations

import argparse
import functools
import heapq
import json
import math
import os
import re
import sys
import time
import unicodedata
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
EARTH_RADIUS_KM = 6371.0088
DEG_TO_RAD = math.pi / 180.0
GRID_CELL_DEG = 0.02

# Canonical RF bitmask constants (exact parity with scripts/build_unico_5g.py & src/utils/rfBands.ts)
BIT_N28 = 1 << 0
BIT_N28_PLUS = 1 << 1
BIT_B20 = 1 << 2
BIT_G9 = 1 << 3
BIT_B3 = 1 << 4
BIT_B1 = 1 << 5
BIT_B38 = 1 << 6
BIT_B7 = 1 << 7
BIT_B7_PLUS = 1 << 8
BIT_N78 = 1 << 9
BIT_N258 = 1 << 10
CARTEL_5G_MASK_N78_B3 = BIT_N78 | BIT_B3
CARTEL_5G_MASK_N78_B7 = BIT_N78 | BIT_B7
BIT_SAW_2600_RANGE = 1 << 11
BIT_SAW_700_RANGE = 1 << 12
BIT_EXPLICIT_N28_CODE = 1 << 13
BIT_HAS_UNKNOWN_BAND = 1 << 14
BIT_HAS_UNRECOGNIZED_1900 = 1 << 15
BIT_HAS_ANY_UNKNOWN_BAND = BIT_HAS_UNKNOWN_BAND | BIT_HAS_UNRECOGNIZED_1900
RF_BAND_BITS_MASK = 0x7FF
RF_BAND_RAW_BITS_MASK = RF_BAND_BITS_MASK | BIT_HAS_ANY_UNKNOWN_BAND
UNICO_PREFERRED_BAND_MASK = BIT_N28_PLUS | BIT_N78
UNICO_DECLARED_ANY_MASK = BIT_N28 | BIT_N28_PLUS | BIT_N78

MICRO_BAND_MASKS: frozenset[int] = frozenset(
    {
        BIT_B7,
        BIT_B3,
        BIT_N78,
        BIT_N78 | BIT_B7,
        BIT_N78 | BIT_B7 | BIT_B3,
        BIT_B1 | BIT_B3,
        BIT_B1 | BIT_B3 | BIT_G9,
        BIT_N78 | BIT_B1 | BIT_B3 | BIT_G9,
        BIT_B1,
        BIT_N78 | BIT_B3,
        BIT_N78 | BIT_B3 | BIT_G9,
        BIT_N78 | BIT_B7 | BIT_G9,
        BIT_N78 | BIT_B7 | BIT_B1 | BIT_B3 | BIT_G9,
        BIT_B7 | BIT_G9,
    }
)

BAND_BIT_TO_CODE: tuple[tuple[int, str], ...] = (
    (BIT_N28, "N28"),
    (BIT_N28_PLUS, "N28+"),
    (BIT_B20, "B20"),
    (BIT_G9, "G9"),
    (BIT_B3, "B3"),
    (BIT_B1, "B1"),
    (BIT_B38, "B38"),
    (BIT_B7, "B7"),
    (BIT_B7_PLUS, "B7+"),
    (BIT_N78, "N78"),
    (BIT_N258, "N258"),
)

FREQ_NUM_TOKEN_RE = re.compile(r"\d+(?:[.,]\d+)?", re.ASCII)
GHZ_UNIT_RE = re.compile(r"ghz", re.IGNORECASE)
PLUS_COLLAPSE_RE = re.compile(r"\s*\+\s*")
DIGI_WORD_RE = re.compile(r"\bDIGI\b")

DIRECT_BAND_CODE_BITS: dict[str, int] = {
    "n258": BIT_N258,
    "n78": BIT_N78,
    "b7+": BIT_B7_PLUS,
    "b7": BIT_B7,
    "b38": BIT_B38,
    "b1": BIT_B1,
    "b3": BIT_B3,
    "g9": BIT_G9,
    "b20": BIT_B20,
    "n28+": BIT_N28_PLUS,
    "n28": BIT_N28 | BIT_EXPLICIT_N28_CODE,
}

XFERA_LEGAL_ENTITY_TOKENS: tuple[str, ...] = (
    "XFERA",
    "MASMOVIL",
    "YOIGO",
    "EUSKALTEL",
    "R CABLE",
    "TELECABLE",
)

# Synthetic 5-op macro route-overlay constants (4900019 Benavente)
SYNTHETIC_5OP_PRIMARY_ID = "TELEFONICA MOVILES ESPAÑA, S.A.U. - 4900019"
SYNTHETIC_5OP_OTROS_ID = "DESARROLLOS URBANOS LAURENTINO CORDERO SL - 4900019"
SYNTHETIC_5OP_EXTRA_CONCESION: dict[str, str] = {
    "ref": "SYNTH-B38-26",
    "freq": "2575.00 - 2595.00",
}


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


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Exact geodesic Haversine distance in kilometers matching build_unico_5g.py & geo.ts."""
    d_lat = (lat2 - lat1) * DEG_TO_RAD
    d_lon = (lon2 - lon1) * DEG_TO_RAD
    sin_dlat = math.sin(d_lat / 2.0)
    sin_dlon = math.sin(d_lon / 2.0)
    a = (
        sin_dlat * sin_dlat
        + math.cos(lat1 * DEG_TO_RAD) * math.cos(lat2 * DEG_TO_RAD) * sin_dlon * sin_dlon
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return EARTH_RADIUS_KM * c


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    return haversine_km(lat1, lon1, lat2, lon2) * 1000.0


def strip_accents_sort_key(text: str) -> str:
    normalized = unicodedata.normalize("NFD", text)
    without_marks = "".join(ch for ch in normalized if unicodedata.category(ch) != "Mn")
    return without_marks.upper().strip()


def lookup_direct_band_code_bits(trimmed: str) -> int | None:
    lower = trimmed.lower()
    direct = DIRECT_BAND_CODE_BITS.get(lower)
    if direct is not None:
        return direct
    if "+" in lower:
        return DIRECT_BAND_CODE_BITS.get(PLUS_COLLAPSE_RE.sub("+", lower))
    return None


def parse_decimal_token(token: str) -> float:
    return float(token.replace(",", ".")) if "," in token else float(token)


def classify_frequency_range_bits(raw: str) -> int:
    """Self-contained exact bitmask mirror of scripts/build_unico_5g.py & src/utils/rfBands.ts."""
    if not isinstance(raw, str):
        return 0
    trimmed = raw.strip()
    if not trimmed:
        return 0
    direct_bit = lookup_direct_band_code_bits(trimmed)
    if direct_bit is not None:
        return direct_bit

    m1 = FREQ_NUM_TOKEN_RE.search(trimmed)
    if m1 is None:
        return BIT_HAS_UNKNOWN_BAND
    m2 = FREQ_NUM_TOKEN_RE.search(trimmed, m1.end())
    a = parse_decimal_token(m1.group(0))
    b = parse_decimal_token(m2.group(0)) if m2 is not None else a
    if not (math.isfinite(a) and math.isfinite(b)):
        return BIT_HAS_UNKNOWN_BAND

    lo, hi = (a, b) if a <= b else (b, a)
    if GHZ_UNIT_RE.search(trimmed) and hi < 1000:
        lo *= 1000.0
        hi *= 1000.0

    if (24 <= lo and hi <= 29.5) or (24000 <= lo and hi <= 29500):
        return BIT_N258
    if 3300 <= lo and hi <= 3900:
        return BIT_N78
    if 2490 <= lo and hi <= 2700:
        if (
            m2 is not None
            and 2679.5 <= lo <= 2680.5
            and 2689.5 <= hi <= 2690.5
        ):
            return BIT_B7_PLUS | BIT_SAW_2600_RANGE
        if (
            (m2 is not None and 2570 <= lo and hi <= 2620)
            or (m2 is None and lo > 2570 and hi < 2620 and lo != 2600)
        ):
            return BIT_B38 | BIT_SAW_2600_RANGE
        return BIT_B7 | BIT_SAW_2600_RANGE
    if 1920 <= lo and hi <= 2170:
        return BIT_B1
    if 1900 <= lo and hi <= 1920:
        return BIT_HAS_UNRECOGNIZED_1900
    if 1710 <= lo and hi <= 1880:
        return BIT_B3
    if 880 <= lo and hi <= 960:
        return BIT_G9
    if 791 <= lo and hi <= 862:
        return BIT_B20
    if 698 <= lo and hi <= 788.5:
        if (
            m2 is not None
            and 757.5 <= lo <= 758.5
            and 787.5 <= hi <= 788.5
        ):
            return BIT_N28_PLUS | BIT_SAW_700_RANGE
        return BIT_N28 | BIT_SAW_700_RANGE
    return BIT_HAS_UNKNOWN_BAND


def classify_commercial_band_label_bits(
    raw_label: str,
    saw_2600_range: bool,
    saw_700_range: bool,
) -> int:
    """Self-contained exact mirror of classify_commercial_band_label_bits."""
    if not isinstance(raw_label, str):
        return 0
    trimmed = raw_label.strip()
    if not trimmed:
        return 0
    direct_bit = lookup_direct_band_code_bits(trimmed)
    if direct_bit is not None:
        return direct_bit

    m1 = FREQ_NUM_TOKEN_RE.search(trimmed)
    if m1 is None:
        return BIT_HAS_UNKNOWN_BAND
    m2 = FREQ_NUM_TOKEN_RE.search(trimmed, m1.end())
    if m2 is not None:
        range_bits = classify_frequency_range_bits(trimmed)
        return range_bits if range_bits != 0 else BIT_HAS_UNKNOWN_BAND

    val = parse_decimal_token(m1.group(0))
    if not math.isfinite(val):
        return BIT_HAS_UNKNOWN_BAND
    if GHZ_UNIT_RE.search(trimmed) and val < 1000:
        val *= 1000.0

    if (24 <= val <= 29.5) or (24000 <= val <= 29500):
        return BIT_N258
    if 3300 <= val <= 3900:
        return BIT_N78
    if 2490 <= val <= 2700:
        if 2570 < val < 2620 and val != 2600:
            return BIT_B38
        return 0 if saw_2600_range else BIT_B7
    if 1920 <= val <= 2170:
        return BIT_B1
    if 1900 <= val < 1920:
        return BIT_HAS_UNRECOGNIZED_1900
    if 1710 <= val <= 1880:
        return BIT_B3
    if 880 <= val <= 960:
        return BIT_G9
    if 791 <= val <= 862:
        return BIT_B20
    if 698 <= val <= 788.5:
        return 0 if saw_700_range else BIT_N28
    return BIT_HAS_UNKNOWN_BAND


def compute_antenna_rf_band_mask_raw(ant: dict[str, Any]) -> int:
    """Bit-for-bit mirror of compute_antenna_rf_band_mask_raw / computeAntennaRfBandMaskRaw."""
    frecuencias = ant.get("frecuencias")
    concesiones = ant.get("concesiones")
    bandas = ant.get("bandas")
    has_freqs = isinstance(frecuencias, list) and len(frecuencias) > 0
    has_concs = isinstance(concesiones, list) and len(concesiones) > 0
    has_bandas = isinstance(bandas, list) and len(bandas) > 0
    if not has_freqs and not has_concs and not has_bandas:
        return 0

    mask = 0
    if has_freqs:
        for freq in frecuencias:
            if isinstance(freq, str):
                mask |= classify_frequency_range_bits(freq)
    elif has_concs:
        for item in concesiones:
            if isinstance(item, dict):
                freq = item.get("freq")
                if isinstance(freq, str):
                    mask |= classify_frequency_range_bits(freq)
    if (mask & BIT_N28_PLUS) != 0 and (mask & BIT_EXPLICIT_N28_CODE) == 0:
        mask &= ~BIT_N28
    if has_bandas:
        saw_2600_range = (mask & BIT_SAW_2600_RANGE) != 0
        saw_700_range = (mask & BIT_SAW_700_RANGE) != 0
        for label in bandas:
            if isinstance(label, str):
                mask |= classify_commercial_band_label_bits(
                    label,
                    saw_2600_range,
                    saw_700_range,
                )
        if (mask & BIT_N28_PLUS) != 0 and (mask & BIT_EXPLICIT_N28_CODE) == 0:
            mask &= ~BIT_N28

    return mask & RF_BAND_RAW_BITS_MASK


def compute_antenna_rf_band_mask(ant: dict[str, Any]) -> int:
    """Canonical 11-bit RF band mask (bits 0..10)."""
    return compute_antenna_rf_band_mask_raw(ant) & RF_BAND_BITS_MASK


def band_codes_from_mask(mask: int) -> frozenset[str]:
    canonical = mask & RF_BAND_BITS_MASK
    return frozenset(code for bit, code in BAND_BIT_TO_CODE if (canonical & bit) != 0)


def classify_bands(antenna: dict[str, Any], raw_mask: int | None = None) -> frozenset[str]:
    effective = (
        compute_antenna_rf_band_mask(antenna)
        if raw_mask is None
        else (raw_mask & RF_BAND_BITS_MASK)
    )
    return band_codes_from_mask(effective)


def _classify_operator_text_key(text_upper: str) -> str | None:
    if not text_upper:
        return None
    if "AVATEL" in text_upper or any(
        tok in text_upper for tok in XFERA_LEGAL_ENTITY_TOKENS
    ):
        return "orange"
    if "DS MOBILE" in text_upper or DIGI_WORD_RE.search(text_upper) is not None:
        return "digi"
    if "TELEFONICA" in text_upper or "MOVISTAR" in text_upper:
        return "movistar"
    if "ORANGE" in text_upper or "MASORANGE" in text_upper:
        return "orange"
    if "VODAFONE" in text_upper:
        return "vodafone"
    return None


def resolve_canonical_operator_key(ant: dict[str, Any]) -> str:
    """Canonical operator key avoiding substring false positives on DIGI (e.g. TELEAST DIGITAL)."""
    if not isinstance(ant, dict):
        return ""
    raw_op = ant.get("op")
    op = raw_op.strip().lower() if isinstance(raw_op, str) else ""
    op_upper = (
        strip_accents_sort_key(raw_op)
        if isinstance(raw_op, str) and raw_op.strip()
        else ""
    )
    raw_op_name = ant.get("opRaw")
    op_raw_upper = (
        strip_accents_sort_key(raw_op_name)
        if isinstance(raw_op_name, str) and raw_op_name.strip()
        else ""
    )

    if op == "masmovil" or (
        op_raw_upper
        and (
            "AVATEL" in op_raw_upper
            or any(tok in op_raw_upper for tok in XFERA_LEGAL_ENTITY_TOKENS)
        )
    ):
        return "orange"
    if op == "digi" or (
        op_raw_upper
        and ("DS MOBILE" in op_raw_upper or DIGI_WORD_RE.search(op_raw_upper) is not None)
    ):
        return "digi"
    if op in ("movistar", "orange", "vodafone", "otros"):
        return op
    if op_upper:
        classified_op = _classify_operator_text_key(op_upper)
        if classified_op is not None:
            return classified_op
    if op_raw_upper:
        classified_raw = _classify_operator_text_key(op_raw_upper)
        return classified_raw if classified_raw is not None else "otros"
    return "otros" if op_upper else ""


def resolve_real_station_unico_op(ant: dict[str, Any]) -> str | None:
    """Exact mirror of resolve_real_station_unico_op in scripts/build_unico_5g.py."""
    op = ant.get("op")
    if op == "movistar":
        return "movistar"
    if op == "vodafone":
        return "vodafone"
    if op in ("orange", "masmovil"):
        return "orange"
    raw_op_name = ant.get("opRaw")
    if isinstance(raw_op_name, str) and raw_op_name:
        op_raw = strip_accents_sort_key(raw_op_name)
        if "AVATEL" in op_raw or any(tok in op_raw for tok in XFERA_LEGAL_ENTITY_TOKENS):
            return "orange"
    return None


def is_cartel_5g_band_mask(raw_mask: int) -> bool:
    normalized = raw_mask & RF_BAND_RAW_BITS_MASK
    return normalized in (CARTEL_5G_MASK_N78_B3, CARTEL_5G_MASK_N78_B7)


def is_cartel_5g(antenna: dict[str, Any], raw_mask: int | None = None) -> bool:
    if not isinstance(antenna, dict) or resolve_canonical_operator_key(antenna) != "movistar":
        return False
    effective_raw_mask = (
        compute_antenna_rf_band_mask_raw(antenna) if raw_mask is None else raw_mask
    )
    return is_cartel_5g_band_mask(effective_raw_mask)


def is_micro_band_mask(raw_mask: int) -> bool:
    normalized = raw_mask & RF_BAND_RAW_BITS_MASK
    if (normalized & BIT_HAS_UNKNOWN_BAND) != 0:
        return False
    canonical = normalized & RF_BAND_BITS_MASK
    has_1900 = (normalized & BIT_HAS_UNRECOGNIZED_1900) != 0
    if canonical == 0:
        return has_1900
    return canonical in MICRO_BAND_MASKS


MICRO_CONFIRMABLE_B3_G9_MASK = BIT_B3 | BIT_G9


def is_comunidad_de_madrid_province(prov: Any) -> bool:
    if not isinstance(prov, str) or not prov.strip():
        return False
    norm = " ".join(strip_accents_sort_key(prov).split())
    return norm in ("MADRID", "COMUNIDAD DE MADRID")


def is_micro_b3_g9_candidate_antenna(
    antenna: dict[str, Any],
    precomputed_raw_mask: int | None = None,
) -> bool:
    if not isinstance(antenna, dict):
        return False
    if resolve_canonical_operator_key(antenna) == "digi":
        return False
    raw_mask = (
        compute_antenna_rf_band_mask_raw(antenna)
        if precomputed_raw_mask is None
        else precomputed_raw_mask
    )
    normalized = raw_mask & RF_BAND_RAW_BITS_MASK
    if (normalized & BIT_HAS_UNKNOWN_BAND) != 0:
        return False
    return (normalized & RF_BAND_BITS_MASK) == MICRO_CONFIRMABLE_B3_G9_MASK


def is_micro_antenna(
    antenna: dict[str, Any],
    precomputed_raw_mask: int | None = None,
) -> bool:
    """Exact mirror of is_micro_antenna / isMicroAntenna (post-same-operator-fusion)."""
    if not isinstance(antenna, dict):
        return False
    canonical_op = resolve_canonical_operator_key(antenna)
    if canonical_op == "digi":
        return False

    raw_mask = (
        compute_antenna_rf_band_mask_raw(antenna)
        if precomputed_raw_mask is None
        else precomputed_raw_mask
    )
    if canonical_op == "movistar" and is_cartel_5g_band_mask(raw_mask):
        return False

    normalized = raw_mask & RF_BAND_RAW_BITS_MASK
    if normalized == 0:
        concesiones = antenna.get("concesiones")
        return (
            isinstance(concesiones, list)
            and len(concesiones) == 0
            and not antenna.get("frecuencias")
            and not antenna.get("bandas")
        )
    if is_micro_band_mask(normalized):
        return True
    return (
        (normalized & BIT_HAS_UNKNOWN_BAND) == 0
        and (normalized & RF_BAND_BITS_MASK) == BIT_G9
        and is_comunidad_de_madrid_province(antenna.get("prov"))
    )


def matches_small_cell_modes(
    is_cartel: bool,
    is_micro: bool,
    carteles5g_mode: str,
    micros_mode: str,
) -> bool:
    """Exact 9-cell truth table for (carteles5gMode x microsMode) from PROJECT.md § Contract #3."""
    if carteles5g_mode == "exclusive" or micros_mode == "exclusive":
        return (carteles5g_mode == "exclusive" and is_cartel) or (
            micros_mode == "exclusive" and is_micro
        )
    if carteles5g_mode == "hide" and is_cartel:
        return False
    if micros_mode == "hide" and is_micro:
        return False
    return True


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
    is_micro: bool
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
    micro_indices: set[int],
) -> dict[int, list[int]]:
    """Exact < 18 m 3-class multi-operator complete-linkage clustering (max 1 per operator).

    - Carteles 5G stay strictly isolated (0 edges).
    - Micros ONLY form edges with distinct-operator Micros.
    - Macros ONLY form edges with distinct-operator Macros.
    """
    canonical_ops = [
        resolve_canonical_operator_key(a) or str(a.get("op") or "")
        for a in antenas
    ]
    cell_deg = max(0.0006, MULTI_OP_CLUSTER_RADIUS_M / 111_320.0 / 0.65)
    grid: dict[tuple[int, int], list[int]] = {}
    for idx, ant in enumerate(antenas):
        if idx in cartel_indices:
            continue
        gx = math.floor(ant["lat"] / cell_deg)
        gy = math.floor(ant["lon"] / cell_deg)
        grid.setdefault((gx, gy), []).append(idx)

    # Collect all cross-operator same-class (Micro<->Micro or Macro<->Macro) pairs strictly within < 18.0 m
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
                    op_i = canonical_ops[i]
                    i_is_micro = i in micro_indices
                    for j in neighbor_bucket:
                        if j <= i:
                            continue
                        if i_is_micro != (j in micro_indices):
                            continue
                        if op_i == canonical_ops[j]:
                            continue
                        aj = antenas[j]
                        d = haversine_m(ai["lat"], ai["lon"], aj["lat"], aj["lon"])
                        if d < MULTI_OP_CLUSTER_RADIUS_M:
                            key = (i, j)
                            if key not in pair_dist:
                                pair_dist[key] = d
                                edges.append((d, i, j))

    edges.sort(
        key=lambda e: (
            e[0],
            min(str(antenas[e[1]].get("id") or ""), str(antenas[e[2]].get("id") or "")),
            max(str(antenas[e[1]].get("id") or ""), str(antenas[e[2]].get("id") or "")),
            e[1],
            e[2],
        )
    )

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
        oi = cluster_ops.get(ci, {canonical_ops[i]})
        oj = cluster_ops.get(cj, {canonical_ops[j]})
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


UNICO_ELIGIBLE_5G_MIN_YEAR = 2023
UNICO_ELIGIBLE_5G_MAX_YEAR = 2026
RMR_ELIGIBLE_5G_MIN_YEAR = 2026
RMR_ELIGIBLE_5G_MAX_YEAR = 2029


def _has_eligible_5g_declaration_in_year_range(
    ant: dict[str, Any],
    min_year: int,
    max_year: int,
) -> bool:
    concesiones = ant.get("concesiones")
    if not isinstance(concesiones, list) or not concesiones:
        return False
    for item in concesiones:
        if not isinstance(item, dict):
            continue
        freq = item.get("freq")
        if not isinstance(freq, str):
            continue
        if (classify_frequency_range_bits(freq) & UNICO_DECLARED_ANY_MASK) == 0:
            continue
        year = extract_declaration_year(str(item.get("ref") or ""))
        if year is not None and min_year <= year <= max_year:
            return True
    return False


def _greedy_subsidy_match(
    antenas: list[dict[str, Any]],
    raw_masks: list[int],
    cartel_indices: set[int],
    micro_indices: set[int],
    records: list[dict[str, Any]],
    excluded_by_op: dict[str, set[int]] | None = None,
    excluded_ids_by_op: dict[str, set[str]] | None = None,
    *,
    eligible_min_year: int | None = None,
    eligible_max_year: int | None = None,
) -> tuple[
    dict[str, tuple[dict[str, Any], float]],
    dict[str, set[int]],
    dict[str, set[str]],
]:
    """Exact bit-for-bit mirror of UNICO 5G & 5G RMR 1-to-1 matching (excludes Carteles 5G & Micros)."""
    spatial_buckets: dict[str, dict[int, list[tuple[int, str, float, float, int, int]]]] = {}
    for idx, ant in enumerate(antenas):
        if idx in cartel_indices or idx in micro_indices:
            continue
        target_op = resolve_real_station_unico_op(ant)
        if not target_op:
            continue
        raw_id = ant.get("id")
        ant_id = raw_id if isinstance(raw_id, str) else ""
        if excluded_by_op and idx in excluded_by_op.get(target_op, ()):
            continue
        if excluded_ids_by_op and ant_id != "" and ant_id in excluded_ids_by_op.get(target_op, ()):
            continue

        declared_bits = raw_masks[idx] & UNICO_DECLARED_ANY_MASK
        if declared_bits == 0:
            continue
        if eligible_min_year is not None and eligible_max_year is not None:
            if not _has_eligible_5g_declaration_in_year_range(ant, eligible_min_year, eligible_max_year):
                continue
        lat = float(ant["lat"])
        lon = float(ant["lon"])
        if not (math.isfinite(lat) and math.isfinite(lon)):
            continue
        priority_tier = 0 if (declared_bits & UNICO_PREFERRED_BAND_MASK) != 0 else 1
        gx = math.floor(lat / GRID_CELL_DEG)
        gy = math.floor(lon / GRID_CELL_DEG)
        cell_key = (gx + 10000) * 100000 + (gy + 20000)
        spatial_buckets.setdefault(target_op, {}).setdefault(cell_key, []).append(
            (idx, ant_id, lat, lon, declared_bits, priority_tier)
        )

    n_rec = len(records)
    candidates_by_rec: list[list[tuple[int, float, int, str, int]]] = [[] for _ in range(n_rec)]
    rec_ops: list[str] = [""] * n_rec
    heap: list[tuple[int, float, int, int]] = []

    for r_idx, rec in enumerate(records):
        op_key = str(rec.get("op") or "")
        rec_ops[r_idx] = op_key
        map_for_op = spatial_buckets.get(op_key)
        if not map_for_op:
            continue
        r_lat = float(rec["lat"])
        r_lon = float(rec["lon"])
        if not (math.isfinite(r_lat) and math.isfinite(r_lon)):
            continue
        gx = math.floor(r_lat / GRID_CELL_DEG)
        gy = math.floor(r_lon / GRID_CELL_DEG)
        cands: list[tuple[int, float, int, str, int]] = []
        for dx in (-1, 0, 1):
            row_base = (gx + dx + 10000) * 100000
            for dy in (-1, 0, 1):
                bucket = map_for_op.get(row_base + (gy + dy + 20000))
                if not bucket:
                    continue
                for s_idx, ant_id, slat, slon, cand_bits, priority_tier in bucket:
                    dist_km = haversine_km(r_lat, r_lon, slat, slon)
                    if dist_km <= SUBSIDY_MAX_KM:
                        cands.append((priority_tier, dist_km, s_idx, ant_id, cand_bits))
        if cands:
            cands.sort(key=lambda item: (item[0], item[1], item[2]))
            candidates_by_rec[r_idx] = cands
            heapq.heappush(heap, (cands[0][0], cands[0][1], r_idx, 0))

    resolved = [False] * n_rec
    used_stations: dict[str, set[int]] = {}
    used_ids: dict[str, set[str]] = {}
    matches: dict[str, tuple[dict[str, Any], float]] = {}

    while heap:
        _, dist_km, r_idx, cand_pos = heapq.heappop(heap)
        if resolved[r_idx]:
            continue
        op_key = rec_ops[r_idx]
        op_used = used_stations.setdefault(op_key, set())
        op_used_ids = used_ids.setdefault(op_key, set())
        cands = candidates_by_rec[r_idx]
        _, _, s_idx, ant_id, declared_bits = cands[cand_pos]
        if (
            declared_bits == 0
            or s_idx in op_used
            or (ant_id != "" and ant_id in op_used_ids)
        ):
            next_pos = cand_pos + 1
            if next_pos < len(cands):
                next_cand = cands[next_pos]
                heapq.heappush(heap, (next_cand[0], next_cand[1], r_idx, next_pos))
            else:
                resolved[r_idx] = True
            continue

        resolved[r_idx] = True
        op_used.add(s_idx)
        if ant_id != "":
            op_used_ids.add(ant_id)
        matches[antenas[s_idx]["id"]] = (records[r_idx], dist_km)

    return matches, used_stations, used_ids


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
        self.raw_masks: list[int] = []
        self.band_sets: list[frozenset[str]] = []
        self.cartel_indices: set[int] = set()
        self.micro_indices: set[int] = set()

        def _exact_coord_key(ant_rec: dict[str, Any]) -> tuple[float, float] | None:
            lat_v = ant_rec.get("lat")
            lon_v = ant_rec.get("lon")
            if isinstance(lat_v, bool) or isinstance(lon_v, bool):
                return None
            if not isinstance(lat_v, (int, float)) or not isinstance(lon_v, (int, float)):
                return None
            if not (math.isfinite(lat_v) and math.isfinite(lon_v)):
                return None
            lat_f = 0.0 if lat_v == 0 else float(lat_v)
            lon_f = 0.0 if lon_v == 0 else float(lon_v)
            return (lat_f, lon_f)

        raw_intrinsic_micro_indices: list[int] = []
        b3_g9_candidates: list[int] = []
        exact_macro_coords: set[tuple[float, float]] = set()
        for idx, ant in enumerate(self.antenas):
            self.by_id[ant["id"]] = idx
            self.by_gid.setdefault(ant["gid"], []).append(idx)
            for mg in ant.get("mergedGids") or ():
                if mg != ant["gid"]:
                    self.by_gid.setdefault(mg, []).append(idx)
            raw_mask = compute_antenna_rf_band_mask_raw(ant)
            self.raw_masks.append(raw_mask)
            self.band_sets.append(band_codes_from_mask(raw_mask))
            if is_cartel_5g(ant, raw_mask):
                self.cartel_indices.add(idx)
            elif is_micro_antenna(ant, raw_mask):
                raw_intrinsic_micro_indices.append(idx)
            elif is_micro_b3_g9_candidate_antenna(ant, raw_mask):
                b3_g9_candidates.append(idx)
            else:
                coord_key = _exact_coord_key(ant)
                if coord_key is not None:
                    exact_macro_coords.add(coord_key)

        for m_idx in raw_intrinsic_micro_indices:
            coord_key = _exact_coord_key(self.antenas[m_idx])
            if coord_key is None or coord_key not in exact_macro_coords:
                self.micro_indices.add(m_idx)

        if b3_g9_candidates and self.micro_indices:
            cell_deg = max(0.0006, 18.0 / 111320.0 / 0.65)
            max_lat_diff_deg = (18.0 / 110_500.0) * 1.05
            micro_grid: dict[tuple[int, int], list[tuple[str, float, float]]] = {}
            for m_idx in self.micro_indices:
                m_ant = self.antenas[m_idx]
                m_coord = _exact_coord_key(m_ant)
                if m_coord is None:
                    continue
                m_lat, m_lon = m_coord
                m_op = resolve_canonical_operator_key(m_ant) or str(m_ant.get("op") or "")
                row = math.floor((m_lat + 90.0) / cell_deg)
                col = math.floor((m_lon + 180.0) / cell_deg)
                micro_grid.setdefault((row, col), []).append((m_op, m_lat, m_lon))
            for c_idx in b3_g9_candidates:
                c_ant = self.antenas[c_idx]
                c_coord = _exact_coord_key(c_ant)
                if c_coord is None or c_coord in exact_macro_coords:
                    continue
                c_lat, c_lon = c_coord
                c_op = resolve_canonical_operator_key(c_ant) or str(c_ant.get("op") or "")
                row = math.floor((c_lat + 90.0) / cell_deg)
                col = math.floor((c_lon + 180.0) / cell_deg)
                confirmed = False
                for dr in (-1, 0, 1):
                    for dc in (-1, 0, 1):
                        for m_op, m_lat, m_lon in micro_grid.get((row + dr, col + dc), ()):
                            if m_op == c_op:
                                continue
                            if abs(c_lat - m_lat) > max_lat_diff_deg:
                                continue
                            if haversine_m(c_lat, c_lon, m_lat, m_lon) < 18.0:
                                confirmed = True
                                break
                        if confirmed:
                            break
                    if confirmed:
                        break
                if confirmed:
                    self.micro_indices.add(c_idx)

        self.site_members_by_idx = _cluster_multi_op_18m(
            self.antenas,
            self.cartel_indices,
            self.micro_indices,
        )

        # Count distinct multi-operator Micro-Micro shared sites
        seen_micro_shared_roots: set[int] = set()
        micro_2op = 0
        micro_3op = 0
        for idx in self.micro_indices:
            members = self.site_members_by_idx[idx]
            if len(members) >= 2:
                root = min(members)
                if root not in seen_micro_shared_roots:
                    seen_micro_shared_roots.add(root)
                    if len(members) == 2:
                        micro_2op += 1
                    elif len(members) == 3:
                        micro_3op += 1
        self.micro_shared_site_count: int = len(seen_micro_shared_roots)
        self.micro_shared_2op_count: int = micro_2op
        self.micro_shared_3op_count: int = micro_3op

        self.unico_matches, unico_used, unico_used_ids = _greedy_subsidy_match(
            self.antenas,
            self.raw_masks,
            self.cartel_indices,
            self.micro_indices,
            unico_payload.get("antenas", []),
            eligible_min_year=UNICO_ELIGIBLE_5G_MIN_YEAR,
            eligible_max_year=UNICO_ELIGIBLE_5G_MAX_YEAR,
        )
        self.rmr_matches, _, _ = _greedy_subsidy_match(
            self.antenas,
            self.raw_masks,
            self.cartel_indices,
            self.micro_indices,
            rmr_payload.get("antenas", []),
            excluded_by_op=unico_used,
            excluded_ids_by_op=unico_used_ids,
            eligible_min_year=RMR_ELIGIBLE_5G_MIN_YEAR,
            eligible_max_year=RMR_ELIGIBLE_5G_MAX_YEAR,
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

    @property
    def cartel_count(self) -> int:
        return len(self.cartel_indices)

    @property
    def micro_count(self) -> int:
        return len(self.micro_indices)

    @property
    def macro_count(self) -> int:
        return len(self.antenas) - len(self.cartel_indices) - len(self.micro_indices)

    def expected_visible_count(self, carteles5g_mode: str, micros_mode: str) -> int:
        count = 0
        for idx in range(len(self.antenas)):
            if matches_small_cell_modes(
                idx in self.cartel_indices,
                idx in self.micro_indices,
                carteles5g_mode,
                micros_mode,
            ):
                count += 1
        return count

    def expected_operator_counts(
        self,
        carteles5g_mode: str = "show",
        micros_mode: str = "show",
    ) -> dict[str, int]:
        counts: dict[str, int] = {op: 0 for op in SHARED_SITE_OPERATOR_ORDER}
        for idx, ant in enumerate(self.antenas):
            if matches_small_cell_modes(
                idx in self.cartel_indices,
                idx in self.micro_indices,
                carteles5g_mode,
                micros_mode,
            ):
                op = ant.get("op", "otros")
                counts[op] = counts.get(op, 0) + 1
        return counts

    def expected_band_count(
        self,
        band_code: str,
        *,
        operator_key: str | None = None,
        carteles5g_mode: str = "show",
        micros_mode: str = "show",
    ) -> int:
        count = 0
        is_n28 = band_code == "N28"
        n28_any_mask = BIT_N28 | BIT_N28_PLUS
        for idx, ant in enumerate(self.antenas):
            if operator_key is not None and ant.get("op") != operator_key:
                continue
            if not matches_small_cell_modes(
                idx in self.cartel_indices,
                idx in self.micro_indices,
                carteles5g_mode,
                micros_mode,
            ):
                continue
            if is_n28:
                if (self.raw_masks[idx] & n28_any_mask) != 0:
                    count += 1
            elif band_code in self.band_sets[idx]:
                count += 1
        return count

    def _resolve_live_antenna_id(self, antenna_id: str, codigo: str, op: str) -> str | None:
        if antenna_id in self.by_id:
            return antenna_id
        if codigo and codigo in self.by_gid:
            for idx in self.by_gid[codigo]:
                if not op or self.antenas[idx]["op"] == op:
                    return self.antenas[idx]["id"]
        return None

    def _build_section_from_ant(
        self,
        ant: dict[str, Any],
        *,
        is_cartel: bool,
        is_micro: bool,
    ) -> ExpectedOperatorSection:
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

        return ExpectedOperatorSection(
            antenna_id=aid,
            gid=ant["gid"],
            operator_key=op,
            display_name=display_name,
            op_raw=op_raw,
            brand_color=brand_color,
            is_cartel_5g=is_cartel,
            is_micro=is_micro,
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

    def _build_section(self, idx: int) -> ExpectedOperatorSection:
        cached = self._section_cache.get(idx)
        if cached is not None:
            return cached
        section = self._build_section_from_ant(
            self.antenas[idx],
            is_cartel=(idx in self.cartel_indices),
            is_micro=(idx in self.micro_indices),
        )
        self._section_cache[idx] = section
        return section

    def build_synthetic_5op_card(self) -> ExpectedCard:
        """Compute exact 5-op ExpectedCard for 4900019 with synthetic B38 added to 'otros'."""
        primary_idx = self.by_id[SYNTHETIC_5OP_PRIMARY_ID]
        otros_idx = self.by_id[SYNTHETIC_5OP_OTROS_ID]
        site_members = list(self.site_members_by_idx[primary_idx])
        macro_ops = {self.antenas[m]["op"] for m in site_members}
        if macro_ops == {"movistar", "digi", "orange", "vodafone", "otros"} and otros_idx in site_members:
            macro_members = [m for m in site_members if m != otros_idx]
        elif macro_ops == {"movistar", "digi", "orange", "vodafone"}:
            macro_members = site_members
        else:
            raise RuntimeError(
                f"Expected 4-op or 5-op macro site at {SYNTHETIC_5OP_PRIMARY_ID}, got ops={sorted(macro_ops)}"
            )
        otros_raw = self.antenas[otros_idx]
        for m in macro_members:
            dist = haversine_m(
                otros_raw["lat"],
                otros_raw["lon"],
                self.antenas[m]["lat"],
                self.antenas[m]["lon"],
            )
            if dist >= MULTI_OP_CLUSTER_RADIUS_M:
                raise RuntimeError(
                    f"Synthetic 5-op member {SYNTHETIC_5OP_OTROS_ID} is {dist:.2f}m from {self.antenas[m]['id']}"
                )

        synthetic_otros_ant = {
            **otros_raw,
            "concesiones": [
                *(otros_raw.get("concesiones") or ()),
                dict(SYNTHETIC_5OP_EXTRA_CONCESION),
            ],
        }
        synthetic_otros_ant.pop("bandas", None)
        synthetic_otros_ant.pop("frecuencias", None)
        if is_micro_antenna(synthetic_otros_ant):
            raise RuntimeError("Synthetic 5-op 'otros' station unexpectedly remained a Micro")

        sections_list = [self._build_section(m_idx) for m_idx in macro_members]
        sections_list.append(
            self._build_section_from_ant(
                synthetic_otros_ant,
                is_cartel=False,
                is_micro=False,
            )
        )
        sections_list.sort(
            key=lambda sec: (
                OPERATOR_ORDER_INDEX.get(sec.operator_key, 99),
                sec.antenna_id,
            )
        )
        primary = self.antenas[primary_idx]
        all_ants = [self.antenas[m] for m in macro_members] + [synthetic_otros_ant]
        site_lat = sum(float(a["lat"]) for a in all_ants) / len(all_ants)
        site_lon = sum(float(a["lon"]) for a in all_ants) / len(all_ants)
        return ExpectedCard(
            primary_id=primary["id"],
            primary_gid=primary["gid"],
            deep_link_hash=deep_link_hash(primary["gid"], primary["id"]),
            site_lat=site_lat,
            site_lon=site_lon,
            sections=tuple(sections_list),
            has_mobile_quick_jump=True,
            google_maps_url=google_maps_pin_url(site_lat, site_lon),
            street_view_url=street_view_url(site_lat, site_lon),
        )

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
            if (
                ant["op"] != "movistar"
                or not self._is_isolated(idx)
                or idx in self.cartel_indices
                or idx in self.micro_indices
            ):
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
                and idx not in self.micro_indices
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
            if (
                ant["op"] != "orange"
                or not self._is_isolated(idx)
                or idx in self.micro_indices
                or ant.get("mergedGids")
            ):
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
            if (
                ant["op"] != "vodafone"
                or not self._is_isolated(idx)
                or idx in self.micro_indices
                or ant.get("mergedGids")
            ):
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
                and idx not in self.micro_indices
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
    def micro_single(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            return (
                idx in self.micro_indices
                and idx not in self.cartel_indices
                and self._is_isolated(idx)
                and len(ant.get("concesiones") or []) >= 1
                and not ant.get("mergedGids")
                and self._has_no_subsidy(ant)
                and self._has_no_history(ant)
                and len(self.by_gid.get(ant["gid"], ())) == 1
            )

        return self._resolve_slot("micro_single", (), pred)

    @property
    def micro_empty_concesiones(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            if (
                idx not in self.micro_indices
                or not self._is_isolated(idx)
                or not isinstance(ant.get("concesiones"), list)
                or len(ant["concesiones"]) != 0
                or ant["id"] in self.eliminaciones_by_ant
            ):
                return False
            return self._build_section(idx).concesiones_state == "empty"

        return self._resolve_slot(
            "micro_empty_concesiones",
            (
                "TELEFONICA MOVILES ESPAÑA, S.A.U. - 1502140",
                "TELEFONICA MOVILES ESPAÑA, S.A.U. - 1502141",
            ),
            pred,
        )

    @property
    def micro_shared_2op(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            members = self.site_members_by_idx[idx]
            return (
                idx in self.micro_indices
                and len(members) == 2
                and all(m in self.micro_indices for m in members)
                and all(len(self.antenas[m].get("concesiones") or []) >= 1 for m in members)
            )

        return self._resolve_slot(
            "micro_shared_2op",
            (
                "TELEFONICA MOVILES ESPAÑA, S.A.U. - 4601394",
                "VODAFONE ESPAÑA, S.A.U. - 59950",
            ),
            pred,
        )

    @property
    def micro_shared_3op(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            members = self.site_members_by_idx[idx]
            return (
                idx in self.micro_indices
                and len(members) == 3
                and all(m in self.micro_indices for m in members)
                and all(len(self.antenas[m].get("concesiones") or []) >= 1 for m in members)
            )

        return self._resolve_slot(
            "micro_shared_3op",
            (
                "TELEFONICA MOVILES ESPAÑA, S.A.U. - 3001270",
                "ORANGE ESPAGNE, S.A.U. - MURR1294V",
                "VODAFONE ESPAÑA, S.A.U. - 81507",
            ),
            pred,
        )

    def _resolve_near_colocated_micro_and_4op_macro_pair(self) -> tuple[int, int]:
        """Find an isolated real Micro within (0 m, 5 m) of a 4-op Macro site (0 m is forbidden by the rule)."""
        preferred_micro_id = "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2807256"
        preferred_macro_id = "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2801545"
        if preferred_micro_id in self.by_id and preferred_macro_id in self.by_id:
            mi = self.by_id[preferred_micro_id]
            mai = self.by_id[preferred_macro_id]
            m_members = self.site_members_by_idx[mai]
            m_ops = {self.antenas[x]["op"] for x in m_members}
            if (
                mi in self.micro_indices
                and self._is_isolated(mi)
                and len(m_members) == 4
                and m_ops == {"movistar", "digi", "orange", "vodafone"}
                and all(x not in self.micro_indices for x in m_members)
                and 0.0 < haversine_m(
                    self.antenas[mi]["lat"],
                    self.antenas[mi]["lon"],
                    self.antenas[mai]["lat"],
                    self.antenas[mai]["lon"],
                ) < 5.0
            ):
                return mi, mai

        best: tuple[float, int, int] | None = None
        macros_by_grid: dict[tuple[int, int], list[int]] = {}
        for idx, ant in enumerate(self.antenas):
            if idx in self.micro_indices or idx in self.cartel_indices:
                continue
            members = self.site_members_by_idx[idx]
            if len(members) != 4:
                continue
            ops = {self.antenas[x]["op"] for x in members}
            if ops != {"movistar", "digi", "orange", "vodafone"}:
                continue
            if ant["op"] != "movistar":
                continue
            k = (int(float(ant["lat"]) * 1000), int(float(ant["lon"]) * 1000))
            macros_by_grid.setdefault(k, []).append(idx)

        for mi in sorted(self.micro_indices):
            if not self._is_isolated(mi):
                continue
            m_ant = self.antenas[mi]
            gx, gy = int(float(m_ant["lat"]) * 1000), int(float(m_ant["lon"]) * 1000)
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for mai in macros_by_grid.get((gx + dx, gy + dy), ()):
                        mac_members = self.site_members_by_idx[mai]
                        clat = sum(float(self.antenas[x]["lat"]) for x in mac_members) / len(mac_members)
                        clon = sum(float(self.antenas[x]["lon"]) for x in mac_members) / len(mac_members)
                        dist = haversine_m(float(m_ant["lat"]), float(m_ant["lon"]), clat, clon)
                        if 0.0 < dist < 5.0 and (best is None or dist < best[0]):
                            best = (dist, mi, mai)
        if best is not None:
            return best[1], best[2]
        raise RuntimeError("Could not find a near-colocated isolated Micro within (0 m, 5 m) of a 4-op Macro site")

    @property
    def micro_colocated_macro_near(self) -> ExpectedCard:
        mi, _mai = self._resolve_near_colocated_micro_and_4op_macro_pair()
        return self.build_card_for_idx(mi)

    @property
    def macro_4op_colocated_with_micro_near(self) -> ExpectedCard:
        _mi, mai = self._resolve_near_colocated_micro_and_4op_macro_pair()
        return self.build_card_for_idx(mai)

    @property
    def micro_non_movistar_n78_b3_or_b7(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            return (
                ant["op"] != "movistar"
                and idx in self.micro_indices
                and idx not in self.cartel_indices
                and self._is_isolated(idx)
                and is_cartel_5g_band_mask(self.raw_masks[idx])
            )

        return self._resolve_slot(
            "micro_non_movistar_n78_b3_or_b7",
            (
                "ORANGE ESPAGNE, S.A.U. - GALR0032A",
                "ORANGE ESPAGNE, S.A.U. - GALR0191A",
            ),
            pred,
        )

    @property
    def micro_near_unico(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            return (
                idx in self.micro_indices
                and self._is_isolated(idx)
                and "N78" in self.band_sets[idx]
                and self._has_no_subsidy(ant)
            )

        return self._resolve_slot(
            "micro_near_unico",
            ("TELEFONICA MOVILES ESPAÑA, S.A.U. - 4400468",),
            pred,
        )

    @property
    def micro_gordoncillo_excluded(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            return (
                ant["op"] == "orange"
                and idx in self.micro_indices
                and "N78" in self.band_sets[idx]
                and self._has_no_subsidy(ant)
            )

        return self._resolve_slot(
            "micro_gordoncillo_excluded",
            ("ORANGE ESPAGNE, S.A.U. - CYLR1401A",),
            pred,
        )

    @property
    def macro_gordoncillo_unico_cascade(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            m = self.unico_matches.get(ant["id"])
            return (
                ant["op"] == "orange"
                and idx not in self.micro_indices
                and m is not None
                and int(m[0]["fase"]) == 2
            )

        return self._resolve_slot(
            "macro_gordoncillo_unico_cascade",
            ("ORANGE ESPAGNE, S.A.U. - CYLR0433A",),
            pred,
        )

    @property
    def digi_non_micro(self) -> ExpectedCard:
        def pred(idx: int, ant: dict[str, Any]) -> bool:
            bs = self.band_sets[idx]
            return (
                ant["op"] == "digi"
                and idx not in self.micro_indices
                and self._is_isolated(idx)
                and (bs == frozenset(("B1", "B3")) or bs == frozenset(("B3",)))
            )

        return self._resolve_slot(
            "digi_non_micro",
            (
                "DS MOBILE NETWORKS, S.L. - BI830002",
                "DS MOBILE NETWORKS, S.L. - MI810000",
            ),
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
        "micro_single",
        "micro_empty_concesiones",
        "micro_shared_2op",
        "micro_shared_3op",
        "micro_colocated_macro_near",
        "macro_4op_colocated_with_micro_near",
        "micro_non_movistar_n78_b3_or_b7",
        "micro_near_unico",
        "micro_gordoncillo_excluded",
        "macro_gordoncillo_unico_cascade",
        "digi_non_micro",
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
        f"micros={len(catalog.micro_indices)}, "
        f"micro_shared_sites={catalog.micro_shared_site_count}, "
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
        if prim.is_micro:
            badges.append("Micro")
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
