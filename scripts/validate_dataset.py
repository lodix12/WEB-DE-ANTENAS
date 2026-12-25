#!/usr/bin/env python3
"""
Validador rápido y autónomo (solo stdlib Python) de invariantes del dataset `public/data/`.

Comprueba los 6 grupos obligatorios de invariantes en < 2 s sobre 61.000+ estaciones:
1. Estructura y limpieza de esquema (v1 / v2 / auto).
2. Integridad de identificadores y campos núcleo (0 vacíos, 0 duplicados `id`/`(op, gid)`).
3. Cobertura geográfica (52/52 provincias INE canónicas, límites WGS84 de España).
4. Coherencia `concesiones` <-> bandas/frecuencias + guardia anti-truncado (`<= max_empty_ratio`).
5. Agregados internos exactos (`operators` y `provinces`).
6. Coherencia cruzada multi-archivo (`meta.json`, `novedades.json`, `eliminaciones.json`, `unico-5g.json`, `redes-muy-rurales-5g.json`).
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import re
import sys
import time
from typing import Any

OPERATOR_ORDER: tuple[str, ...] = (
    "movistar",
    "orange",
    "vodafone",
    "digi",
    "otros",
)
VALID_OPERATORS: frozenset[str] = frozenset(OPERATOR_ORDER)

# Exact 52 canonical INE province / autonomous city names matching scripts/fetch_antenas.py:154-207
INE_PROVINCES: frozenset[str] = frozenset(
    {
        "ÁLAVA",
        "ALBACETE",
        "ALICANTE",
        "ALMERÍA",
        "ÁVILA",
        "BADAJOZ",
        "ILLES BALEARS",
        "BARCELONA",
        "BURGOS",
        "CÁCERES",
        "CÁDIZ",
        "CASTELLÓN",
        "CIUDAD REAL",
        "CÓRDOBA",
        "A CORUÑA",
        "CUENCA",
        "GIRONA",
        "GRANADA",
        "GUADALAJARA",
        "GIPUZKOA",
        "HUELVA",
        "HUESCA",
        "JAÉN",
        "LEÓN",
        "LLEIDA",
        "LA RIOJA",
        "LUGO",
        "MADRID",
        "MÁLAGA",
        "MURCIA",
        "NAVARRA",
        "OURENSE",
        "ASTURIAS",
        "PALENCIA",
        "LAS PALMAS",
        "PONTEVEDRA",
        "SALAMANCA",
        "SANTA CRUZ DE TENERIFE",
        "CANTABRIA",
        "SEGOVIA",
        "SEVILLA",
        "SORIA",
        "TARRAGONA",
        "TERUEL",
        "TOLEDO",
        "VALENCIA",
        "VALLADOLID",
        "BIZKAIA",
        "ZAMORA",
        "ZARAGOZA",
        "CEUTA",
        "MELILLA",
    }
)

V2_FORBIDDEN_KEYS: frozenset[str] = frozenset(
    {"bandsScannedAt", "bandas", "frecuencias"}
)
REQUIRED_CORE_STR_FIELDS: tuple[str, ...] = (
    "id",
    "gid",
    "op",
    "opRaw",
    "mun",
    "prov",
)

FREQ_RANGE_RE = re.compile(
    r"^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)(?:\s*(?:MHz|GHz))?$",
    re.IGNORECASE,
)
_MMWAVE_26GHZ_LABEL_RE = re.compile(r"^(?:26|27)\s*(?:MHz|GHz)$", re.IGNORECASE)
_BAND_SORT_RE = re.compile(r"^(\d+(?:\.\d+)?)\s*(GHz|MHz)$", re.IGNORECASE)


def _is_strict_int(value: Any) -> bool:
    return type(value) is int


def _is_finite_number(value: Any) -> bool:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    return math.isfinite(float(value))


def _is_in_spain_bounds(lat: float, lon: float) -> bool:
    # Península, Baleares, Ceuta y Melilla, o Islas Canarias
    return (35.0 <= lat <= 44.0 and -9.5 <= lon <= 4.6) or (
        27.5 <= lat <= 29.6 and -18.5 <= lon <= -13.2
    )


def _format_mhz(val: float) -> str:
    rounded_2 = round(val, 2)
    if abs(val - rounded_2) < 1e-6:
        return f"{rounded_2:.2f}"
    return f"{round(val, 4):.4f}".rstrip("0").rstrip(".")


def _scale_freq_range_mhz(
    raw_text: str | None, lo: float, hi: float
) -> tuple[float, float]:
    """Escala `(lo, hi)` de GHz a MHz cuando `raw_text` declara unidad `GHz` y `hi < 1000`."""
    if raw_text and "ghz" in raw_text.lower() and hi < 1000.0:
        return lo * 1000.0, hi * 1000.0
    return lo, hi


def _format_freq_range_canonical(
    raw_text: str | None, lo: float, hi: float
) -> str:
    """Formatea un rango `(lo, hi)` preservando el sufijo `' GHz'` si `raw_text` declara `GHz` y `hi < 1000`."""
    base = f"{_format_mhz(lo)} - {_format_mhz(hi)}"
    if raw_text and "ghz" in raw_text.lower() and hi < 1000.0:
        return f"{base} GHz"
    return base


def classify_frequency_band(min_mhz: float, max_mhz: float) -> str:
    """Paridad exacta con `scripts/fetch_antenas.py:classify_frequency_band`."""
    lo = min(float(min_mhz), float(max_mhz))
    hi = max(float(min_mhz), float(max_mhz))
    mid = (lo + hi) / 2.0
    if (24.0 <= lo <= 29.5 and 24.0 <= hi <= 29.5) or 24000.0 <= mid <= 29500.0:
        return "26 GHz"
    if 700.0 <= mid <= 790.0:
        return "700 MHz"
    if 790.0 < mid <= 870.0:
        return "800 MHz"
    if 875.0 <= mid <= 965.0:
        return "900 MHz"
    if 1420.0 <= mid <= 1520.0:
        return "1500 MHz"
    if 1700.0 <= mid <= 1890.0:
        return "1800 MHz"
    if 1900.0 <= lo < 1920.0 and hi <= 1920.0:
        return "1900 MHz"
    if lo >= 1920.0 and mid <= 2200.0:
        return "2100 MHz"
    if 2490.0 <= mid <= 2700.0:
        return "2600 MHz"
    if 3300.0 <= mid <= 3900.0:
        return "3500 MHz"
    rounded_mid = round(mid)
    if 1900 <= rounded_mid <= 2170:
        if lo < hi:
            lo_label = round(lo)
            hi_label = round(hi)
            if (lo_label >= 1920 and hi_label <= 2170) or (
                1900 <= lo_label and hi_label <= 1920
            ):
                lo_label = math.floor(lo)
                hi_label = math.ceil(hi)
            return f"{lo_label}-{hi_label} MHz"
        return f"{math.floor(lo)} MHz"
    return f"{rounded_mid} MHz"


def _normalize_band_label(label: str) -> str:
    cleaned = " ".join(label.strip().split())
    if not cleaned:
        return ""
    if _MMWAVE_26GHZ_LABEL_RE.match(cleaned):
        return "26 GHz"
    return cleaned


def _band_sort_key(label: str) -> tuple[float, str]:
    text = _normalize_band_label(label)
    m = _BAND_SORT_RE.match(text)
    if m:
        value = float(m.group(1))
        unit = m.group(2).upper()
        mhz = value * 1000.0 if unit == "GHZ" else value
        return (mhz, text)
    return (float("inf"), text)


def _safe_scan_timestamp_ms(value: Any) -> float:
    if not isinstance(value, str) or not value.strip():
        return 0.0
    cleaned = value.strip()
    if cleaned.endswith(("Z", "z")):
        cleaned = cleaned[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(cleaned)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        ms = parsed.astimezone(timezone.utc).timestamp() * 1000.0
        return ms if math.isfinite(ms) else 0.0
    except ValueError:
        return 0.0


def _compute_latest_scan_count(doc: dict[str, Any], rows_key: str) -> int:
    if bool(doc.get("isBaselineScan")):
        return 0
    raw_rows = doc.get(rows_key)
    rows = raw_rows if isinstance(raw_rows, list) else []
    if len(rows) == 0:
        raw_total = doc.get("total")
        return max(0, raw_total) if _is_strict_int(raw_total) else 0
    target_scan_id = str(doc.get("scanId") or "").strip()
    prev_cutoff_ms = _safe_scan_timestamp_ms(doc.get("previousScanAt"))
    count = 0
    for row in rows:
        if not isinstance(row, dict):
            continue
        row_scan_id = str(row.get("scanId") or "").strip()
        if row_scan_id and target_scan_id:
            is_latest = row_scan_id == target_scan_id
        else:
            row_ms = _safe_scan_timestamp_ms(row.get("scannedAt"))
            if prev_cutoff_ms > 0.0 and row_ms > 0.0:
                is_latest = row_ms > prev_cutoff_ms
            else:
                is_latest = True
        if is_latest and row.get("tipo") in ("antena", "frecuencia"):
            count += 1
    return count


def _load_json_strict(path: Path, errors: list[str], label: str) -> dict[str, Any] | None:
    try:
        raw_text = path.read_text(encoding="utf-8")
        parsed = json.loads(raw_text)
    except Exception as exc:
        errors.append(f"{label}: JSON inválido o ilegible ({exc})")
        return None
    if not isinstance(parsed, dict):
        errors.append(f"{label}: el documento raíz debe ser un objeto JSON")
        return None
    return parsed


def validate_dataset_dir(
    data_dir: Path | str,
    *,
    expect_schema_version: str = "auto",
    allow_partial: bool = False,
    min_antenas: int = 50000,
    max_empty_ratio: float = 0.05,
) -> dict[str, Any]:
    """
    Valida todos los invariantes del directorio de datasets y devuelve un informe estructurado:
    `{"ok": bool, "errors": list[str], "warnings": list[str], "metrics": dict[str, Any]}`.
    """
    t0 = time.monotonic()
    root = Path(data_dir)
    errors: list[str] = []
    warnings: list[str] = []
    metrics: dict[str, Any] = {
        "dataDir": str(root),
        "expectSchemaVersion": expect_schema_version,
        "detectedSchemaVersion": None,
        "allowPartial": bool(allow_partial),
        "totalAntenas": 0,
        "provincesCount": 0,
        "emptyConcesionesCount": 0,
        "emptyConcesionesRatio": 0.0,
        "unscannedCount": 0,
        "uniqueFreqStrings": 0,
        "filesChecked": [],
        "durationSeconds": 0.0,
    }

    antenas_path = root / "antenas.json"
    if not antenas_path.exists():
        errors.append(f"antenas.json no existe en {root}")
        metrics["durationSeconds"] = round(time.monotonic() - t0, 3)
        return {"ok": False, "errors": errors, "warnings": warnings, "metrics": metrics}

    metrics["filesChecked"].append("antenas.json")
    antenas_doc = _load_json_strict(antenas_path, errors, "antenas.json")
    if antenas_doc is None:
        metrics["durationSeconds"] = round(time.monotonic() - t0, 3)
        return {"ok": False, "errors": errors, "warnings": warnings, "metrics": metrics}

    # --- Grupo 1: Estructura y limpieza de esquema ---
    raw_sv = antenas_doc.get("schemaVersion")
    effective_sv: int | None = None
    if expect_schema_version == "auto":
        if raw_sv is None or (_is_strict_int(raw_sv) and raw_sv == 1):
            effective_sv = 1
        elif _is_strict_int(raw_sv) and raw_sv == 2:
            effective_sv = 2
        else:
            errors.append(f"Grupo 1: schemaVersion no soportado en antenas.json: {raw_sv!r}")
    elif expect_schema_version == "1":
        if raw_sv is None or (_is_strict_int(raw_sv) and raw_sv == 1):
            effective_sv = 1
        else:
            errors.append(f"Grupo 1: se esperaba schemaVersion=1 (o ausente), encontrado {raw_sv!r}")
    elif expect_schema_version == "2":
        if _is_strict_int(raw_sv) and raw_sv == 2:
            effective_sv = 2
        else:
            errors.append(f"Grupo 1: se esperaba schemaVersion=2, encontrado {raw_sv!r}")
    else:
        errors.append(f"Grupo 1: --expect-schema-version inválido: {expect_schema_version!r}")

    metrics["detectedSchemaVersion"] = effective_sv

    antenas_updated_at = antenas_doc.get("updatedAt")
    if not isinstance(antenas_updated_at, str) or not antenas_updated_at.strip():
        errors.append("Grupo 1: antenas.json carece de updatedAt válido")
        antenas_updated_at = ""

    raw_antenas = antenas_doc.get("antenas")
    if not isinstance(raw_antenas, list):
        errors.append("Grupo 1: antenas.json['antenas'] debe ser una lista")
        metrics["durationSeconds"] = round(time.monotonic() - t0, 3)
        return {"ok": False, "errors": errors, "warnings": warnings, "metrics": metrics}

    total_actual = len(raw_antenas)
    metrics["totalAntenas"] = total_actual
    raw_total = antenas_doc.get("total")
    if not _is_strict_int(raw_total) or raw_total != total_actual:
        errors.append(
            f"Grupo 1: antenas.json['total']={raw_total!r} no coincide con len(antenas)={total_actual}"
        )
    if total_actual < min_antenas:
        errors.append(
            f"Grupo 1: total de antenas ({total_actual}) por debajo del mínimo requerido ({min_antenas})"
        )

    # --- Recorrido único O(N) para Grupos 1, 2, 3, 4 y 5 ---
    seen_ids: set[str] = set()
    seen_op_gids: set[tuple[str, str]] = set()
    by_id: set[str] = set()
    by_gid: set[str] = set()

    dup_id_count = 0
    dup_op_gid_count = 0
    v2_forbidden_key_records = 0
    empty_core_field_errors = 0
    invalid_op_count = 0
    bad_merged_gids_count = 0
    unknown_prov_records = 0
    sin_provincia_count = 0
    out_of_bounds_coords = 0
    missing_concesiones_count = 0
    invalid_concesiones_count = 0
    empty_concesiones_count = 0
    v1_mismatch_count = 0

    observed_provinces: set[str] = set()
    unknown_provinces_sample: list[str] = []
    op_counts: dict[str, int] = {k: 0 for k in OPERATOR_ORDER}
    op_entities: dict[str, set[str]] = {k: set() for k in OPERATOR_ORDER}
    prov_counts: dict[str, int] = {}
    prov_by_op: dict[str, dict[str, int]] = {}

    # Caché por cadena `freq` única (~38 entradas para 298k concesiones):
    # guarda `(lo, hi, formatted, norm_band, band_sort_key)` o `None` si es inválida.
    freq_cache: dict[str, tuple[float, float, str, str, tuple[float, str]] | None] = {}
    v1_combo_cache: dict[tuple[str, ...], tuple[list[str], list[str]]] = {}

    def _parse_freq_slow(
        freq_str: str,
    ) -> tuple[float, float, str, str, tuple[float, str]] | None:
        m = FREQ_RANGE_RE.match(freq_str.strip())
        if not m:
            freq_cache[freq_str] = None
            return None
        try:
            lo = float(m.group(1))
            hi = float(m.group(2))
        except ValueError:
            freq_cache[freq_str] = None
            return None
        if not (math.isfinite(lo) and math.isfinite(hi)) or lo <= 0.0 or hi <= 0.0 or lo > hi:
            freq_cache[freq_str] = None
            return None
        band_lo, band_hi = _scale_freq_range_mhz(freq_str, lo, hi)
        band = classify_frequency_band(band_lo, band_hi)
        if not band or not band.strip():
            freq_cache[freq_str] = None
            return None
        norm_band = _normalize_band_label(band)
        formatted = _format_freq_range_canonical(freq_str, lo, hi)
        res = (lo, hi, formatted, norm_band, _band_sort_key(norm_band))
        freq_cache[freq_str] = res
        return res

    sample_errors: list[str] = []

    def _note_sample(msg: str) -> None:
        if len(sample_errors) < 10:
            sample_errors.append(msg)

    is_v1 = effective_sv == 1
    is_v2 = effective_sv == 2
    valid_ops = VALID_OPERATORS
    ine_provs = INE_PROVINCES
    v2_forbidden = V2_FORBIDDEN_KEYS
    freq_get = freq_cache.get
    v1_combo_get = v1_combo_cache.get
    isfinite = math.isfinite

    for idx, rec in enumerate(raw_antenas):
        if type(rec) is not dict:
            empty_core_field_errors += 1
            _note_sample(f"Registro #{idx} no es un objeto JSON")
            continue

        # Grupo 1: Limpieza estricta v2
        if is_v2:
            for k in rec:
                if k in v2_forbidden or k.startswith("_"):
                    v2_forbidden_key_records += 1
                    bad_keys = [
                        rk for rk in rec if rk in v2_forbidden or rk.startswith("_")
                    ]
                    _note_sample(
                        f"v2 clave prohibida en #{idx} ({rec.get('id')!r}): {bad_keys}"
                    )
                    break

        # Grupo 2: Identificadores y campos núcleo
        rec_id = rec.get("id")
        rec_gid = rec.get("gid")
        rec_op = rec.get("op")
        rec_op_raw = rec.get("opRaw")
        rec_mun = rec.get("mun")
        rec_prov = rec.get("prov")

        if (
            type(rec_id) is not str
            or not rec_id
            or not rec_id.strip()
            or type(rec_gid) is not str
            or not rec_gid
            or not rec_gid.strip()
            or type(rec_op) is not str
            or not rec_op
            or not rec_op.strip()
            or type(rec_op_raw) is not str
            or not rec_op_raw
            or not rec_op_raw.strip()
            or type(rec_mun) is not str
            or not rec_mun
            or not rec_mun.strip()
            or type(rec_prov) is not str
            or not rec_prov
            or not rec_prov.strip()
        ):
            for field in REQUIRED_CORE_STR_FIELDS:
                val = rec.get(field)
                if not isinstance(val, str) or not val.strip():
                    empty_core_field_errors += 1
                    _note_sample(f"Campo vacío/inválido {field!r} en registro #{idx}")
            rec_id = rec_id if isinstance(rec_id, str) else ""
            rec_gid = rec_gid if isinstance(rec_gid, str) else ""
            rec_op = rec_op if isinstance(rec_op, str) else ""
            rec_op_raw = rec_op_raw if isinstance(rec_op_raw, str) else ""
            rec_prov = rec_prov if isinstance(rec_prov, str) else ""

        if rec_op not in valid_ops:
            invalid_op_count += 1
            _note_sample(f"Operador inválido {rec_op!r} en registro {rec_id!r}")

        if rec_id:
            if rec_id in seen_ids:
                dup_id_count += 1
                _note_sample(f"id duplicado: {rec_id!r}")
            else:
                seen_ids.add(rec_id)
                by_id.add(rec_id.strip())

        if rec_op and rec_gid:
            op_gid_key = (rec_op, rec_gid)
            if op_gid_key in seen_op_gids:
                dup_op_gid_count += 1
                _note_sample(f"(op, gid) duplicado: {op_gid_key!r}")
            else:
                seen_op_gids.add(op_gid_key)
            by_gid.add(rec_gid.strip())

        if "mergedGids" in rec:
            mgids = rec["mergedGids"]
            if (
                type(mgids) is not list
                or len(mgids) < 2
                or any(type(g) is not str or not g.strip() for g in mgids)
                or len(set(mgids)) != len(mgids)
                or (rec_gid and rec_gid not in mgids)
            ):
                bad_merged_gids_count += 1
                _note_sample(f"mergedGids inválido en {rec_id!r}: {mgids!r}")
            else:
                for g in mgids:
                    by_gid.add(g.strip())

        # Grupo 3: Cobertura geográfica y coordenadas WGS84 de España
        if rec_prov in ine_provs:
            observed_provinces.add(rec_prov)
        elif rec_prov == "SIN PROVINCIA":
            sin_provincia_count += 1
            _note_sample(f"'SIN PROVINCIA' en {rec_id!r}")
        else:
            unknown_prov_records += 1
            if len(unknown_provinces_sample) < 5 and rec_prov not in unknown_provinces_sample:
                unknown_provinces_sample.append(rec_prov)

        lat_val = rec.get("lat")
        lon_val = rec.get("lon")
        t_lat = type(lat_val)
        t_lon = type(lon_val)
        if (t_lat is float or t_lat is int) and (t_lon is float or t_lon is int):
            lat_f = float(lat_val)
            lon_f = float(lon_val)
            if not (isfinite(lat_f) and isfinite(lon_f)) or not (
                (35.0 <= lat_f <= 44.0 and -9.5 <= lon_f <= 4.6)
                or (27.5 <= lat_f <= 29.6 and -18.5 <= lon_f <= -13.2)
            ):
                out_of_bounds_coords += 1
                _note_sample(
                    f"Coordenadas fuera de España en {rec_id!r}: ({lat_val}, {lon_val})"
                )
        else:
            out_of_bounds_coords += 1
            _note_sample(f"Coordenadas no finitas en {rec_id!r}: ({lat_val!r}, {lon_val!r})")

        # Grupo 5: Acumuladores de agregados internos
        eff_op = rec_op if rec_op in op_counts else "otros"
        op_counts[eff_op] += 1
        if rec_op_raw:
            op_entities[eff_op].add(rec_op_raw)
        prov_counts[rec_prov] = prov_counts.get(rec_prov, 0) + 1
        by_op_prov = prov_by_op.get(rec_prov)
        if by_op_prov is None:
            prov_by_op[rec_prov] = {eff_op: 1}
        else:
            by_op_prov[eff_op] = by_op_prov.get(eff_op, 0) + 1

        # Grupo 4: Concesiones <-> bandas y anti-truncado
        concs = rec.get("concesiones")
        if concs is None:
            missing_concesiones_count += 1
            if not allow_partial:
                _note_sample(f"concesiones ausente en {rec_id!r} (sin --allow-partial)")
        elif type(concs) is not list:
            invalid_concesiones_count += 1
            _note_sample(f"concesiones no es lista en {rec_id!r}")
        elif not concs:
            empty_concesiones_count += 1
            if is_v1:
                if rec.get("bandas") != [] or rec.get("frecuencias") != []:
                    v1_mismatch_count += 1
                    _note_sample(
                        f"v1 discrepancia bandas/frecuencias vacías en {rec_id!r}"
                    )
        else:
            rec_conc_valid = True
            if is_v1:
                raw_freqs_list: list[str] = []
                for item in concs:
                    if type(item) is not dict:
                        rec_conc_valid = False
                        break
                    c_ref = item.get("ref")
                    c_freq = item.get("freq")
                    if type(c_ref) is not str or type(c_freq) is not str or not c_freq:
                        rec_conc_valid = False
                        break
                    parsed_freq = freq_get(c_freq)
                    if parsed_freq is None and c_freq not in freq_cache:
                        parsed_freq = _parse_freq_slow(c_freq)
                    if parsed_freq is None:
                        rec_conc_valid = False
                        break
                    raw_freqs_list.append(c_freq)
                if not rec_conc_valid:
                    invalid_concesiones_count += 1
                    _note_sample(f"concesiones malformadas en {rec_id!r}")
                else:
                    combo_key = tuple(raw_freqs_list)
                    cached_combo = v1_combo_get(combo_key)
                    if cached_combo is None:
                        parsed_map: dict[
                            str, tuple[float, float, str, tuple[float, str]]
                        ] = {}
                        band_map: dict[str, tuple[float, str]] = {}
                        for f_str in raw_freqs_list:
                            pf = freq_cache[f_str]
                            assert pf is not None
                            if pf[2] not in parsed_map:
                                parsed_map[pf[2]] = (pf[0], pf[1], pf[3], pf[4])
                            band_map[pf[3]] = pf[4]
                        sorted_f = sorted(
                            parsed_map.items(),
                            key=lambda kv: (kv[1][0], kv[1][1], kv[0]),
                        )
                        exp_freqs = [kv[0] for kv in sorted_f]
                        exp_bandas = [
                            b
                            for b, _ in sorted(band_map.items(), key=lambda kv: kv[1])
                        ]
                        cached_combo = (exp_bandas, exp_freqs)
                        v1_combo_cache[combo_key] = cached_combo
                    if (
                        rec.get("bandas") != cached_combo[0]
                        or rec.get("frecuencias") != cached_combo[1]
                    ):
                        v1_mismatch_count += 1
                        _note_sample(
                            f"v1 discrepancia bandas/frecuencias en {rec_id!r}: "
                            f"bandas={rec.get('bandas')!r} vs {cached_combo[0]!r}"
                        )
            else:
                for item in concs:
                    if type(item) is not dict:
                        rec_conc_valid = False
                        break
                    c_ref = item.get("ref")
                    c_freq = item.get("freq")
                    if type(c_ref) is not str or type(c_freq) is not str or not c_freq:
                        rec_conc_valid = False
                        break
                    parsed_freq = freq_get(c_freq)
                    if parsed_freq is None and c_freq not in freq_cache:
                        parsed_freq = _parse_freq_slow(c_freq)
                    if parsed_freq is None:
                        rec_conc_valid = False
                        break
                if not rec_conc_valid:
                    invalid_concesiones_count += 1
                    _note_sample(f"concesiones malformadas en {rec_id!r}")

    metrics["provincesCount"] = len(observed_provinces)
    metrics["emptyConcesionesCount"] = empty_concesiones_count
    metrics["unscannedCount"] = missing_concesiones_count
    metrics["uniqueFreqStrings"] = len(freq_cache)
    empty_ratio = (empty_concesiones_count / total_actual) if total_actual > 0 else 0.0
    metrics["emptyConcesionesRatio"] = round(empty_ratio, 6)

    if v2_forbidden_key_records > 0:
        errors.append(
            f"Grupo 1: {v2_forbidden_key_records} registros v2 contienen claves prohibidas "
            f"(bandsScannedAt/bandas/frecuencias/_*)"
        )
    if empty_core_field_errors > 0:
        errors.append(
            f"Grupo 2: {empty_core_field_errors} campos núcleo vacíos o inválidos (id/gid/op/opRaw/mun/prov)"
        )
    if invalid_op_count > 0:
        errors.append(f"Grupo 2: {invalid_op_count} registros con operador fuera de {sorted(VALID_OPERATORS)}")
    if dup_id_count > 0:
        errors.append(f"Grupo 2: {dup_id_count} identificadores 'id' duplicados")
    if dup_op_gid_count > 0:
        errors.append(f"Grupo 2: {dup_op_gid_count} pares '(op, gid)' duplicados")
    if bad_merged_gids_count > 0:
        errors.append(f"Grupo 2: {bad_merged_gids_count} registros con 'mergedGids' inválido")

    if sin_provincia_count > 0:
        errors.append(f"Grupo 3: {sin_provincia_count} registros con 'SIN PROVINCIA'")
    if unknown_prov_records > 0:
        errors.append(
            f"Grupo 3: {unknown_prov_records} registros con provincia no canónica INE "
            f"(ej.: {unknown_provinces_sample})"
        )
    missing_provinces = sorted(INE_PROVINCES - observed_provinces)
    if missing_provinces:
        errors.append(
            f"Grupo 3: cobertura provincial incompleta ({len(observed_provinces)}/52); "
            f"faltan: {missing_provinces[:10]}"
        )
    if out_of_bounds_coords > 0:
        errors.append(
            f"Grupo 3: {out_of_bounds_coords} registros con coordenadas inválidas o fuera de España"
        )

    if missing_concesiones_count > 0 and not allow_partial:
        errors.append(
            f"Grupo 4: {missing_concesiones_count} registros sin 'concesiones' "
            f"(solo permitido con --allow-partial)"
        )
    if invalid_concesiones_count > 0:
        errors.append(
            f"Grupo 4: {invalid_concesiones_count} registros con 'concesiones' inválidas o frecuencias fuera de formato"
        )
    if v1_mismatch_count > 0:
        errors.append(
            f"Grupo 4: {v1_mismatch_count} registros v1 con discrepancias entre bandas/frecuencias y concesiones"
        )
    if empty_ratio > max_empty_ratio:
        errors.append(
            f"Grupo 4: proporción de estaciones con concesiones=[] ({empty_ratio:.4%}, "
            f"{empty_concesiones_count}/{total_actual}) supera el límite ({max_empty_ratio:.4%})"
        )

    # --- Grupo 5: Agregados internos exactos (`operators` y `provinces`) ---
    raw_operators = antenas_doc.get("operators")
    if not isinstance(raw_operators, dict):
        errors.append("Grupo 5: antenas.json['operators'] debe ser un objeto")
    else:
        if set(raw_operators.keys()) != VALID_OPERATORS:
            errors.append(
                f"Grupo 5: claves de operators {sorted(raw_operators.keys())} != {sorted(VALID_OPERATORS)}"
            )
        for op_key in OPERATOR_ORDER:
            entry = raw_operators.get(op_key)
            if not isinstance(entry, dict):
                errors.append(f"Grupo 5: operators[{op_key!r}] no es un objeto")
                continue
            if not _is_strict_int(entry.get("count")) or entry["count"] != op_counts[op_key]:
                errors.append(
                    f"Grupo 5: operators[{op_key!r}].count={entry.get('count')!r} != real {op_counts[op_key]}"
                )
            expected_entities = sorted(op_entities[op_key])
            if entry.get("legalEntities") != expected_entities:
                errors.append(
                    f"Grupo 5: operators[{op_key!r}].legalEntities no coincide con las razones sociales reales"
                )

    raw_provinces = antenas_doc.get("provinces")
    if not isinstance(raw_provinces, list):
        errors.append("Grupo 5: antenas.json['provinces'] debe ser una lista")
    else:
        seen_summary_provs: set[str] = set()
        for p_entry in raw_provinces:
            if not isinstance(p_entry, dict):
                errors.append("Grupo 5: entrada no-objeto en antenas.json['provinces']")
                continue
            p_name = p_entry.get("provincia")
            if not isinstance(p_name, str) or p_name in seen_summary_provs:
                errors.append(f"Grupo 5: provincia inválida o duplicada en resumen: {p_name!r}")
                continue
            seen_summary_provs.add(p_name)
            actual_p_count = prov_counts.get(p_name, -1)
            if not _is_strict_int(p_entry.get("count")) or p_entry["count"] != actual_p_count:
                errors.append(
                    f"Grupo 5: provinces[{p_name!r}].count={p_entry.get('count')!r} != real {actual_p_count}"
                )
            raw_by_op = prov_by_op.get(p_name, {})
            expected_by_op = {
                k: raw_by_op[k] for k in OPERATOR_ORDER if raw_by_op.get(k, 0) > 0
            }
            if p_entry.get("byOperator") != expected_by_op:
                errors.append(
                    f"Grupo 5: provinces[{p_name!r}].byOperator={p_entry.get('byOperator')!r} != real {expected_by_op!r}"
                )
        if seen_summary_provs != set(prov_counts.keys()):
            errors.append(
                f"Grupo 5: conjunto de provincias en resumen ({len(seen_summary_provs)}) "
                f"!= real ({len(prov_counts)})"
            )

    # --- Grupo 6: Coherencia cruzada multi-archivo ---
    nov_path = root / "novedades.json"
    nov_doc: dict[str, Any] | None = None
    if nov_path.exists():
        metrics["filesChecked"].append("novedades.json")
        nov_doc = _load_json_strict(nov_path, errors, "novedades.json")
        if nov_doc is not None:
            nov_rows = nov_doc.get("novedades")
            if not isinstance(nov_rows, list):
                errors.append("Grupo 6: novedades.json['novedades'] debe ser una lista")
            elif not _is_strict_int(nov_doc.get("total")) or nov_doc["total"] != len(nov_rows):
                errors.append(
                    f"Grupo 6: novedades.json['total']={nov_doc.get('total')!r} != len(novedades)={len(nov_rows)}"
                )

    elim_path = root / "eliminaciones.json"
    elim_doc: dict[str, Any] | None = None
    if elim_path.exists():
        metrics["filesChecked"].append("eliminaciones.json")
        elim_doc = _load_json_strict(elim_path, errors, "eliminaciones.json")
        if elim_doc is not None:
            elim_rows = elim_doc.get("eliminaciones")
            if not isinstance(elim_rows, list):
                errors.append("Grupo 6: eliminaciones.json['eliminaciones'] debe ser una lista")
            else:
                if not _is_strict_int(elim_doc.get("total")) or elim_doc["total"] != len(elim_rows):
                    errors.append(
                        f"Grupo 6: eliminaciones.json['total']={elim_doc.get('total')!r} "
                        f"!= len(eliminaciones)={len(elim_rows)}"
                    )
                elim_presence_mismatches = 0
                for row in elim_rows:
                    if not isinstance(row, dict):
                        elim_presence_mismatches += 1
                        continue
                    ant_id = str(row.get("antennaId") or "").strip()
                    codigo = str(row.get("codigo") or "").strip()
                    expected_exists = bool(
                        (ant_id and ant_id in by_id) or (codigo and codigo in by_gid)
                    )
                    actual_exists = row.get("stillExistsInCensus")
                    if type(actual_exists) is not bool or actual_exists != expected_exists:
                        elim_presence_mismatches += 1
                        _note_sample(
                            f"eliminaciones.json fila {row.get('id')!r}: "
                            f"stillExistsInCensus={actual_exists!r} != esperado {expected_exists!r}"
                        )
                if elim_presence_mismatches > 0:
                    errors.append(
                        f"Grupo 6: eliminaciones.json tiene {elim_presence_mismatches} filas con "
                        f"stillExistsInCensus desactualizado o ausente"
                    )

    unico_path = root / "unico-5g.json"
    unico_doc: dict[str, Any] | None = None
    if unico_path.exists():
        metrics["filesChecked"].append("unico-5g.json")
        unico_doc = _load_json_strict(unico_path, errors, "unico-5g.json")
        if unico_doc is not None:
            u_antenas = unico_doc.get("antenas")
            u_total = unico_doc.get("total")
            if not isinstance(u_antenas, list):
                errors.append("Grupo 6: unico-5g.json['antenas'] debe ser una lista")
            elif not _is_strict_int(u_total) or u_total != len(u_antenas):
                errors.append(
                    f"Grupo 6: unico-5g.json['total']={u_total!r} != len(antenas)={len(u_antenas)}"
                )
            u_decl_at = unico_doc.get("declaredUpdatedAt")
            if u_decl_at != antenas_updated_at:
                errors.append(
                    f"Grupo 6: unico-5g.json['declaredUpdatedAt']={u_decl_at!r} "
                    f"!= antenas.json['updatedAt']={antenas_updated_at!r}"
                )
            u_masks = unico_doc.get("declaredMasks")
            if not isinstance(u_masks, list) or (
                _is_strict_int(u_total) and len(u_masks) != u_total
            ):
                errors.append(
                    f"Grupo 6: len(unico-5g.json['declaredMasks'])="
                    f"{len(u_masks) if isinstance(u_masks, list) else None!r} != total={u_total!r}"
                )

    rmr_path = root / "redes-muy-rurales-5g.json"
    rmr_doc: dict[str, Any] | None = None
    if rmr_path.exists():
        metrics["filesChecked"].append("redes-muy-rurales-5g.json")
        rmr_doc = _load_json_strict(rmr_path, errors, "redes-muy-rurales-5g.json")
        if rmr_doc is not None:
            r_antenas = rmr_doc.get("antenas")
            r_total = rmr_doc.get("total")
            if not isinstance(r_antenas, list):
                errors.append(
                    "Grupo 6: redes-muy-rurales-5g.json['antenas'] debe ser una lista"
                )
            elif not _is_strict_int(r_total) or r_total != len(r_antenas):
                errors.append(
                    f"Grupo 6: redes-muy-rurales-5g.json['total']={r_total!r} "
                    f"!= len(antenas)={len(r_antenas)}"
                )
            r_decl_at = rmr_doc.get("declaredUpdatedAt")
            if r_decl_at != antenas_updated_at:
                errors.append(
                    f"Grupo 6: redes-muy-rurales-5g.json['declaredUpdatedAt']={r_decl_at!r} "
                    f"!= antenas.json['updatedAt']={antenas_updated_at!r}"
                )
            r_masks = rmr_doc.get("declaredMasks")
            if (
                not isinstance(r_masks, list)
                or (isinstance(r_antenas, list) and len(r_masks) != len(r_antenas))
                or (_is_strict_int(r_total) and len(r_masks) != r_total)
            ):
                errors.append(
                    f"Grupo 6: len(redes-muy-rurales-5g.json['declaredMasks'])="
                    f"{len(r_masks) if isinstance(r_masks, list) else None!r} "
                    f"!= total={r_total!r}"
                )

    backhaul_path = root / "unico-backhaul.json"
    backhaul_doc: dict[str, Any] | None = None
    if backhaul_path.exists():
        metrics["filesChecked"].append("unico-backhaul.json")
        backhaul_doc = _load_json_strict(backhaul_path, errors, "unico-backhaul.json")
        if backhaul_doc is not None:
            bh_antenas = backhaul_doc.get("antenas")
            bh_total = backhaul_doc.get("total")
            if not isinstance(bh_antenas, list):
                errors.append(
                    "Grupo 6: unico-backhaul.json['antenas'] debe ser una lista"
                )
            elif not _is_strict_int(bh_total) or bh_total != len(bh_antenas):
                errors.append(
                    f"Grupo 6: unico-backhaul.json['total']={bh_total!r} "
                    f"!= len(antenas)={len(bh_antenas)}"
                )
            bh_decl_at = backhaul_doc.get("declaredUpdatedAt")
            if bh_decl_at != antenas_updated_at:
                errors.append(
                    f"Grupo 6: unico-backhaul.json['declaredUpdatedAt']={bh_decl_at!r} "
                    f"!= antenas.json['updatedAt']={antenas_updated_at!r}"
                )
            bh_masks = backhaul_doc.get("declaredMasks")
            if (
                not isinstance(bh_masks, list)
                or (isinstance(bh_antenas, list) and len(bh_masks) != len(bh_antenas))
                or (_is_strict_int(bh_total) and len(bh_masks) != bh_total)
            ):
                errors.append(
                    f"Grupo 6: len(unico-backhaul.json['declaredMasks'])="
                    f"{len(bh_masks) if isinstance(bh_masks, list) else None!r} "
                    f"!= total={bh_total!r}"
                )
            elif any(not _is_strict_int(m) or m not in (0, 1) for m in bh_masks):
                errors.append(
                    "Grupo 6: unico-backhaul.json['declaredMasks'] contiene valores distintos de 0/1"
                )
            if isinstance(bh_antenas, list):
                bh_forbidden_keys = (
                    "codigo_seteleco",
                    "emplazamiento",
                    "codigoEmplazamiento",
                    "idPropietario",
                )
                if any(
                    isinstance(item, dict) and any(k in item for k in bh_forbidden_keys)
                    for item in bh_antenas
                ):
                    errors.append(
                        "Grupo 6: unico-backhaul.json['antenas'] contiene claves prohibidas "
                        "(codigo_seteleco/emplazamiento/idPropietario)"
                    )

    meta_path = root / "meta.json"
    if meta_path.exists():
        metrics["filesChecked"].append("meta.json")
        meta_size = meta_path.stat().st_size
        if meta_size >= 1024:
            errors.append(f"Grupo 6: meta.json demasiado grande ({meta_size} B >= 1024 B)")
        meta_doc = _load_json_strict(meta_path, errors, "meta.json")
        if meta_doc is not None:
            if not _is_strict_int(meta_doc.get("schemaVersion")) or meta_doc["schemaVersion"] != 1:
                errors.append(
                    f"Grupo 6: meta.json['schemaVersion']={meta_doc.get('schemaVersion')!r} != 1"
                )
            m_ant = meta_doc.get("antenas")
            if not isinstance(m_ant, dict):
                errors.append("Grupo 6: meta.json['antenas'] debe ser un objeto")
            else:
                if m_ant.get("total") != total_actual or not _is_strict_int(m_ant.get("total")):
                    errors.append(
                        f"Grupo 6: meta.json['antenas']['total']={m_ant.get('total')!r} != {total_actual}"
                    )
                if m_ant.get("updatedAt") != antenas_updated_at:
                    errors.append(
                        f"Grupo 6: meta.json['antenas']['updatedAt']={m_ant.get('updatedAt')!r} "
                        f"!= {antenas_updated_at!r}"
                    )
            if nov_doc is not None:
                m_nov = meta_doc.get("novedades")
                exp_nov_cnt = _compute_latest_scan_count(nov_doc, "novedades")
                exp_nov_at = nov_doc.get("updatedAt") if isinstance(nov_doc.get("updatedAt"), str) else ""
                if (
                    not isinstance(m_nov, dict)
                    or not _is_strict_int(m_nov.get("latestScanCount"))
                    or m_nov.get("latestScanCount") != exp_nov_cnt
                    or m_nov.get("updatedAt") != exp_nov_at
                ):
                    errors.append(
                        f"Grupo 6: meta.json['novedades']={m_nov!r} no coincide con novedades.json "
                        f"(latestScanCount={exp_nov_cnt}, updatedAt={exp_nov_at!r})"
                    )
            if elim_doc is not None:
                m_elim = meta_doc.get("eliminaciones")
                exp_elim_cnt = _compute_latest_scan_count(elim_doc, "eliminaciones")
                exp_elim_at = (
                    elim_doc.get("updatedAt") if isinstance(elim_doc.get("updatedAt"), str) else ""
                )
                if (
                    not isinstance(m_elim, dict)
                    or not _is_strict_int(m_elim.get("latestScanCount"))
                    or m_elim.get("latestScanCount") != exp_elim_cnt
                    or m_elim.get("updatedAt") != exp_elim_at
                ):
                    errors.append(
                        f"Grupo 6: meta.json['eliminaciones']={m_elim!r} no coincide con eliminaciones.json "
                        f"(latestScanCount={exp_elim_cnt}, updatedAt={exp_elim_at!r})"
                    )
            if unico_doc is not None:
                m_uni = meta_doc.get("unico5g")
                exp_u_total = unico_doc.get("total")
                exp_u_at = unico_doc.get("declaredUpdatedAt")
                if (
                    not isinstance(m_uni, dict)
                    or not _is_strict_int(m_uni.get("total"))
                    or m_uni.get("total") != exp_u_total
                    or m_uni.get("declaredUpdatedAt") != exp_u_at
                ):
                    errors.append(
                        f"Grupo 6: meta.json['unico5g']={m_uni!r} no coincide con unico-5g.json "
                        f"(total={exp_u_total!r}, declaredUpdatedAt={exp_u_at!r})"
                    )
            if rmr_doc is not None:
                m_rmr = meta_doc.get("redesMuyRurales5g")
                exp_r_total = rmr_doc.get("total")
                exp_r_at = rmr_doc.get("declaredUpdatedAt")
                if (
                    not isinstance(m_rmr, dict)
                    or not _is_strict_int(m_rmr.get("total"))
                    or m_rmr.get("total") != exp_r_total
                    or m_rmr.get("declaredUpdatedAt") != exp_r_at
                ):
                    errors.append(
                        f"Grupo 6: meta.json['redesMuyRurales5g']={m_rmr!r} no coincide con "
                        f"redes-muy-rurales-5g.json (total={exp_r_total!r}, declaredUpdatedAt={exp_r_at!r})"
                    )
            if backhaul_doc is not None:
                m_bh = meta_doc.get("unicoBackhaul")
                exp_bh_total = backhaul_doc.get("total")
                exp_bh_at = backhaul_doc.get("declaredUpdatedAt")
                if (
                    not isinstance(m_bh, dict)
                    or not _is_strict_int(m_bh.get("total"))
                    or m_bh.get("total") != exp_bh_total
                    or m_bh.get("declaredUpdatedAt") != exp_bh_at
                ):
                    errors.append(
                        f"Grupo 6: meta.json['unicoBackhaul']={m_bh!r} no coincide con "
                        f"unico-backhaul.json (total={exp_bh_total!r}, declaredUpdatedAt={exp_bh_at!r})"
                    )

    if sample_errors and errors:
        warnings.extend(sample_errors)

    metrics["durationSeconds"] = round(time.monotonic() - t0, 3)
    return {
        "ok": len(errors) == 0,
        "errors": errors,
        "warnings": warnings,
        "metrics": metrics,
    }


def format_summary_markdown(result: dict[str, Any]) -> str:
    m = result["metrics"]
    status_label = "PASS" if result["ok"] else "FAIL"
    lines = [
        f"### Validación de Dataset — {status_label}",
        "",
        "| Métrica | Valor |",
        "| :--- | :--- |",
        f"| Estado | **{status_label}** |",
        f"| Directorio | `{m['dataDir']}` |",
        f"| Esquema detectado (esperado) | `v{m['detectedSchemaVersion']}` (`{m['expectSchemaVersion']}`) |",
        f"| Total antenas | `{m['totalAntenas']}` |",
        f"| Provincias INE | `{m['provincesCount']}/52` |",
        f"| Estaciones `concesiones: []` | `{m['emptyConcesionesCount']}` (`{m['emptyConcesionesRatio'] * 100:.2f}%`) |",
        f"| Estaciones sin escanear (`allowPartial={m['allowPartial']}`) | `{m['unscannedCount']}` |",
        f"| Ficheros comprobados | `{', '.join(m['filesChecked'])}` |",
        f"| Duración | `{m['durationSeconds']:.3f} s` |",
    ]
    if result["errors"]:
        lines.append("")
        lines.append("#### Invariantes incumplidos")
        for err in result["errors"]:
            lines.append(f"- {err}")
    if result["warnings"]:
        lines.append("")
        lines.append("#### Muestras de diagnóstico")
        for sample in result["warnings"]:
            lines.append(f"- {sample}")
    lines.append("")
    return "\n".join(lines)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Validador rápido de invariantes para public/data/ (v1 y v2)."
    )
    parser.add_argument(
        "--data-dir",
        default="public/data",
        help="Directorio que contiene antenas.json y los datasets auxiliares.",
    )
    parser.add_argument(
        "--expect-schema-version",
        choices=("auto", "1", "2"),
        default="auto",
        help="Versión de esquema esperada en antenas.json ('auto', '1' o '2').",
    )
    parser.add_argument(
        "--allow-partial",
        action="store_true",
        help="Permite antenas sin clave 'concesiones' (ej. handoff parcial Parte 1/2).",
    )
    parser.add_argument(
        "--min-antenas",
        type=int,
        default=50000,
        help="Número mínimo de antenas requerido (por defecto 50000).",
    )
    parser.add_argument(
        "--max-empty-ratio",
        type=float,
        default=0.05,
        help="Proporción máxima tolerada de estaciones con concesiones=[] (por defecto 0.05).",
    )
    parser.add_argument(
        "--summary-output",
        default=None,
        help="Ruta opcional donde escribir un resumen Markdown de la validación.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    result = validate_dataset_dir(
        args.data_dir,
        expect_schema_version=args.expect_schema_version,
        allow_partial=args.allow_partial,
        min_antenas=args.min_antenas,
        max_empty_ratio=args.max_empty_ratio,
    )
    m = result["metrics"]
    if args.summary_output:
        out_path = Path(args.summary_output)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = out_path.with_name(out_path.name + ".tmp")
        tmp_path.write_text(format_summary_markdown(result), encoding="utf-8")
        os.replace(tmp_path, out_path)

    if result["ok"]:
        print(
            f"[OK] Dataset válido en {m['dataDir']} "
            f"(schema=v{m['detectedSchemaVersion']}, antenas={m['totalAntenas']}, "
            f"provincias={m['provincesCount']}/52, vacías={m['emptyConcesionesCount']} "
            f"[{m['emptyConcesionesRatio'] * 100:.2f}%], sin_escanear={m['unscannedCount']}, "
            f"ficheros={len(m['filesChecked'])}, {m['durationSeconds']:.3f}s)"
        )
        return 0

    print(
        f"[FAIL] Validación fallida en {m['dataDir']} "
        f"({len(result['errors'])} error(es), {m['durationSeconds']:.3f}s):",
        file=sys.stderr,
    )
    for err in result["errors"]:
        print(f"  - {err}", file=sys.stderr)
    for sample in result["warnings"]:
        print(f"    [muestra] {sample}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
