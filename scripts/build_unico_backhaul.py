#!/usr/bin/env python3
"""
Generador determinista del dataset público `public/data/unico-backhaul.json`
a partir del fichero oficial del Programa UNICO 5G Backhaul (Convocatoria 2022):
  - `unico_5g_backhaul_2022_asignados.xlsx` (hoja `Emplazamientos`, 8.156 emplazamientos)

Reglas de negocio:
  1. Se excluye por completo el código interno `codigo_seteleco` (nunca se emite
     ningún identificador de emplazamiento ni propietario).
  2. Mapeo de las 8 entidades beneficiarias a 7 claves de operador ordenadas por volumen:
     - `LYNTIA NETWORKS, S.A.` -> `op="lyntia"`, `empresa="Lyntia"`
     - `AVATEL TELECOM S.A.` -> `op="avatel"`, `empresa="Avatel"`
     - `ADAMO TELECOM IBERIA SA` -> `op="adamo"`, `empresa="ADAMO"`
     - `TELEFONICA DE ESPAÑA, S.A.` -> `op="movistar"`, `empresa="Telefonica"`
     - `GURBTEC TELECOM, S.L.` -> `op="gurbtec"`, `empresa="GURBTEC"`
     - `ORANGE ESPAÑA COMUNICACIONES FIJAS S.L.U.` -> `op="orange"`, `empresa="Orange"`
     - `TOTEM TOWERCO SPAIN S.L.U.` -> `op="orange"`, `empresa="Orange (Totem)"`
     - `TRADIA TELECOM, S.A.` -> `op="tradia"`, `empresa="Tradia ( Cellnex )"`
  3. Normalización territorial:
     - `(prov, ccaa)` se derivan siempre de la columna `provincia` vía
       `normalize_province_and_ccaa()` (nunca de `cmun_ine[:2]`).
     - `mun` se resuelve en `scripts/ine_municipios.json` únicamente cuando
       `cmun_ine[:2]` coincide con el código provincial INE canónico de `prov`;
       en caso contrario se limpia el texto de `municipio` (eliminando prefijos
       insulares como `(GRAN CANARIA) ` y aplicando capitalización española).
  4. Emparejamiento 1-a-1 por operadora (`movistar`, `orange`) contra el censo real
     (`antenas.json`) en `<= 500 m` (`0,5 km`), cualquier banda/tecnología y cualquier
     año de declaración, excluyendo Carteles 5G de Movistar y antenas Micro, e
     independiente de UNICO 5G Redes Activas y 5G Redes Muy Rurales.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import heapq
import json
import math
from pathlib import Path
import re
from typing import Any

try:
    from scripts.build_unico_5g import (
        GRID_CELL_DEG,
        _meta_blocks_strict_equal,
        _safe_meta_str,
        _safe_nonneg_int,
        _write_compact_json_atomic,
        compute_antenna_rf_band_mask_raw,
        compute_micro_mask_for_antenas,
        haversine_distance_km,
        is_cartel_5g_band_mask,
        normalize_province_and_ccaa,
        parse_wgs84_coord,
        read_xlsx_sheet_rows,
        resolve_real_station_unico_op,
        strip_accents_sort_key,
    )
    from scripts.build_redes_muy_rurales_5g import INE_PROVINCE_CODE_TO_CANONICAL
except ImportError:
    from build_unico_5g import (  # type: ignore[no-redef]
        GRID_CELL_DEG,
        _meta_blocks_strict_equal,
        _safe_meta_str,
        _safe_nonneg_int,
        _write_compact_json_atomic,
        compute_antenna_rf_band_mask_raw,
        compute_micro_mask_for_antenas,
        haversine_distance_km,
        is_cartel_5g_band_mask,
        normalize_province_and_ccaa,
        parse_wgs84_coord,
        read_xlsx_sheet_rows,
        resolve_real_station_unico_op,
        strip_accents_sort_key,
    )
    from build_redes_muy_rurales_5g import (  # type: ignore[no-redef]
        INE_PROVINCE_CODE_TO_CANONICAL,
    )

BACKHAUL_PROGRAM_NAME = "UNICO 5G Backhaul"
BACKHAUL_OPERATOR_ORDER: tuple[str, ...] = (
    "lyntia",
    "avatel",
    "adamo",
    "movistar",
    "gurbtec",
    "orange",
    "tradia",
)
BACKHAUL_MATCHABLE_OPERATORS: tuple[str, ...] = ("movistar", "orange")
BACKHAUL_MAX_MATCH_DISTANCE_KM = 0.5

BACKHAUL_OPERATOR_LABELS: dict[str, str] = {
    "lyntia": "Lyntia",
    "avatel": "Avatel",
    "adamo": "ADAMO",
    "movistar": "Telefonica",
    "gurbtec": "GURBTEC",
    "orange": "Orange",
    "tradia": "Tradia ( Cellnex )",
}

CANONICAL_PROVINCE_TO_INE_CODE: dict[str, str] = {
    canonical_prov: ine_code
    for ine_code, canonical_prov in INE_PROVINCE_CODE_TO_CANONICAL.items()
}

_ISLAND_PREFIX_RE = re.compile(r"^\([^)]+\)\s*")
_WORD_SPLIT_RE = re.compile(r"(\s+|[-/()])")
_LOWERCASE_CONNECTORS: frozenset[str] = frozenset(
    {
        "a",
        "al",
        "as",
        "da",
        "das",
        "de",
        "del",
        "dels",
        "des",
        "do",
        "dos",
        "e",
        "el",
        "els",
        "en",
        "es",
        "i",
        "la",
        "las",
        "les",
        "los",
        "o",
        "os",
        "sa",
        "ses",
        "y",
    }
)


def _collapse_norm(text: str) -> str:
    return " ".join(strip_accents_sort_key(text).split())


def normalize_backhaul_entity(raw_entity: str) -> tuple[str, str]:
    """
    Normaliza la `entidad_beneficiaria` del Excel de UNICO 5G Backhaul a `(op, empresa)`.
    """
    upper = _collapse_norm(raw_entity)
    if not upper:
        raise ValueError("Entidad beneficiaria vacía en UNICO 5G Backhaul")
    if "LYNTIA" in upper:
        return "lyntia", "Lyntia"
    if "AVATEL" in upper:
        return "avatel", "Avatel"
    if "ADAMO" in upper:
        return "adamo", "ADAMO"
    if "TELEFONICA" in upper or "MOVISTAR" in upper:
        return "movistar", "Telefonica"
    if "GURBTEC" in upper:
        return "gurbtec", "GURBTEC"
    if "TOTEM" in upper:
        return "orange", "Orange (Totem)"
    if "ORANGE" in upper:
        return "orange", "Orange"
    if "TRADIA" in upper or "CELLNEX" in upper:
        return "tradia", "Tradia ( Cellnex )"
    raise ValueError(f"Entidad beneficiaria no reconocida en UNICO 5G Backhaul: {raw_entity!r}")


def _title_case_token(token: str, is_first_word: bool) -> str:
    if not token:
        return token
    lower = token.lower()
    if "'" in lower:
        prefix, rest = lower.split("'", 1)
        cap_prefix = prefix.capitalize() if is_first_word else prefix
        cap_rest = rest.capitalize() if rest else ""
        return f"{cap_prefix}'{cap_rest}"
    if not is_first_word and lower in _LOWERCASE_CONNECTORS:
        return lower
    return lower.capitalize()


def clean_municipality_name(raw_mun: str) -> str:
    """
    Limpia el nombre de municipio procedente del Excel cuando no puede resolverse
    mediante `scripts/ine_municipios.json`: elimina prefijos insulares como
    `(GRAN CANARIA) `, `(GOMERA) `, `(LA PALMA) `, colapsa espacios y aplica
    capitalización española limpia.
    """
    cleaned = _ISLAND_PREFIX_RE.sub("", raw_mun.strip())
    cleaned = " ".join(cleaned.split())
    if not cleaned:
        return ""

    parts = _WORD_SPLIT_RE.split(cleaned)
    out: list[str] = []
    seen_word = False
    after_hard_sep = False
    for part in parts:
        if not part:
            continue
        if _WORD_SPLIT_RE.fullmatch(part):
            out.append(part)
            if part in ("-", "/", "("):
                after_hard_sep = True
            continue
        is_start = (not seen_word) or after_hard_sep
        out.append(_title_case_token(part, is_first_word=is_start))
        seen_word = True
        after_hard_sep = False
    return "".join(out).strip()


def resolve_backhaul_municipality(
    raw_cmun: str,
    raw_mun: str,
    canonical_prov: str,
    ine_map: dict[str, str],
) -> str:
    """
    Resuelve el nombre oficial del municipio usando `scripts/ine_municipios.json`
    ÚNICAMENTE si `cmun_ine[:2]` coincide con el código provincial INE canónico de
    `canonical_prov` (evitando códigos homónimos de otra provincia como `06118` en
    Salamanca). En caso contrario, limpia y formatea `raw_mun`.
    """
    expected_prov_code = CANONICAL_PROVINCE_TO_INE_CODE.get(canonical_prov)
    cmun_clean = raw_cmun.strip()
    if expected_prov_code and cmun_clean.isdigit():
        ine5 = cmun_clean.zfill(5)
        if len(ine5) == 5 and ine5[:2] == expected_prov_code:
            official = ine_map.get(ine5)
            if isinstance(official, str) and official.strip():
                return official.strip()
    return clean_municipality_name(raw_mun)


def build_unico_backhaul_dataset(
    excel_path: Path,
    ine_municipios_path: Path,
    updated_at: str | None = None,
) -> dict[str, Any]:
    """
    Construye el dataset base de `UNICO 5G Backhaul` desde la hoja `Emplazamientos`
    de `unico_5g_backhaul_2022_asignados.xlsx`.
    """
    ine_map: dict[str, str] = json.loads(
        ine_municipios_path.read_text(encoding="utf-8")
    )

    rows = read_xlsx_sheet_rows(excel_path, "Emplazamientos")
    if not rows:
        raise ValueError("Hoja 'Emplazamientos' vacía en Excel de UNICO 5G Backhaul")

    header = rows[0]
    if (
        _collapse_norm(header.get("A", "")) != "CODIGO_SETELECO"
        or _collapse_norm(header.get("B", "")) != "LAT"
        or _collapse_norm(header.get("C", "")) != "LON"
        or _collapse_norm(header.get("D", "")) != "CMUN_INE"
        or _collapse_norm(header.get("E", "")) != "MUNICIPIO"
        or _collapse_norm(header.get("F", "")) != "PROVINCIA"
        or _collapse_norm(header.get("G", "")) != "COMUNIDAD_AUTONOMA"
        or _collapse_norm(header.get("H", "")) != "ENTIDAD_BENEFICIARIA"
    ):
        raise ValueError(
            f"Cabecera inesperada en hoja 'Emplazamientos' de UNICO 5G Backhaul: {header!r}"
        )

    raw_records: list[dict[str, Any]] = []
    for idx, row in enumerate(rows[1:], start=1):
        # Columna A (`codigo_seteleco`) se omite deliberadamente para no exponer códigos internos.
        raw_lat = row.get("B", "").strip()
        raw_lon = row.get("C", "").strip()
        raw_cmun = row.get("D", "").strip()
        raw_mun = row.get("E", "").strip()
        raw_prov = row.get("F", "").strip()
        raw_entity = row.get("H", "").strip()
        if not raw_lat or not raw_lon or not raw_prov or not raw_entity:
            continue

        op, empresa = normalize_backhaul_entity(raw_entity)
        prov, ccaa = normalize_province_and_ccaa(raw_prov)
        lat, lon = parse_wgs84_coord(raw_lon, raw_lat)
        mun = resolve_backhaul_municipality(raw_cmun, raw_mun, prov, ine_map)
        if not mun:
            raise ValueError(
                f"Municipio vacío tras normalización en fila {idx + 1}: cmun={raw_cmun!r}, mun={raw_mun!r}"
            )

        raw_records.append(
            {
                "op": op,
                "empresa": empresa,
                "ccaa": ccaa,
                "prov": prov,
                "mun": mun,
                "lat": lat,
                "lon": lon,
                "_srcIdx": idx,
            }
        )

    raw_records.sort(
        key=lambda r: (
            strip_accents_sort_key(r["ccaa"]),
            strip_accents_sort_key(r["prov"]),
            strip_accents_sort_key(r["mun"]),
            BACKHAUL_OPERATOR_ORDER.index(r["op"]),
            strip_accents_sort_key(r["empresa"]),
            r["lat"],
            r["lon"],
            r["_srcIdx"],
        )
    )

    antenas: list[dict[str, Any]] = []
    operators_counts: dict[str, int] = {op_key: 0 for op_key in BACKHAUL_OPERATOR_ORDER}
    for seq_idx, rec in enumerate(raw_records, start=1):
        operators_counts[rec["op"]] += 1
        antenas.append(
            {
                "id": f"ubh-{seq_idx}",
                "op": rec["op"],
                "empresa": rec["empresa"],
                "ccaa": rec["ccaa"],
                "prov": rec["prov"],
                "mun": rec["mun"],
                "lat": rec["lat"],
                "lon": rec["lon"],
            }
        )

    return {
        "schemaVersion": 1,
        "program": BACKHAUL_PROGRAM_NAME,
        "updatedAt": updated_at
        or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "total": len(antenas),
        "operators": operators_counts,
        "antenas": antenas,
    }


def match_backhaul_declared_antennas_masks(
    backhaul_antenas: list[dict[str, Any]],
    real_antenas: list[dict[str, Any]],
) -> list[int]:
    """
    Emparejamiento 1-a-1 por operadora (`movistar`, `orange`) entre emplazamientos
    de UNICO 5G Backhaul y antenas reales (`antenas.json`):
    - Únicamente los emplazamientos de `movistar` y `orange` son elegibles; el resto
      de operadoras (`lyntia`, `avatel`, `adamo`, `gurbtec`, `tradia`) devuelven `0`.
    - Radio máximo `<= 500 m` (`0,5 km`, Haversine), cualquier banda/tecnología y
      cualquier año de declaración.
    - Exclusión de Carteles 5G de Movistar (`N78 + B3` o `N78 + B7` exclusivos) y de
      cualquier antena Micro (`compute_micro_mask_for_antenas`, incluyendo la exclusión
      a 0 m de una macro).
    - Independiente de UNICO 5G Redes Activas y 5G Redes Muy Rurales (no excluye
      estaciones reclamadas por otros programas).
    - Heap mínimo global por operadora ordenado por `(dist_km, project_idx, antenna_idx)`.
    """
    n_bh = len(backhaul_antenas)
    result = [0] * n_bh
    if n_bh == 0 or not real_antenas:
        return result

    raw_masks = [
        compute_antenna_rf_band_mask_raw(ant) if isinstance(ant, dict) else 0
        for ant in real_antenas
    ]
    micro_mask = compute_micro_mask_for_antenas(
        real_antenas,
        precomputed_raw_masks=raw_masks,
    )

    spatial_buckets: dict[str, dict[int, list[tuple[int, str, float, float]]]] = {
        op_key: {} for op_key in BACKHAUL_MATCHABLE_OPERATORS
    }

    for station_idx, ant in enumerate(real_antenas):
        if not isinstance(ant, dict):
            continue
        target_op = resolve_real_station_unico_op(ant)
        if target_op not in spatial_buckets:
            continue

        raw_lat = ant.get("lat")
        raw_lon = ant.get("lon")
        if (
            raw_lat is None
            or raw_lon is None
            or isinstance(raw_lat, bool)
            or isinstance(raw_lon, bool)
        ):
            continue
        try:
            lat = float(raw_lat)
            lon = float(raw_lon)
        except (TypeError, ValueError):
            continue
        if not (math.isfinite(lat) and math.isfinite(lon)):
            continue

        raw_mask = raw_masks[station_idx]
        if target_op == "movistar" and is_cartel_5g_band_mask(raw_mask):
            continue
        if micro_mask[station_idx]:
            continue

        raw_id = ant.get("id")
        ant_id = raw_id if isinstance(raw_id, str) else ""
        gx = math.floor(lat / GRID_CELL_DEG)
        gy = math.floor(lon / GRID_CELL_DEG)
        cell_key = (gx + 10000) * 100000 + (gy + 20000)
        map_for_op = spatial_buckets[target_op]
        entry = (station_idx, ant_id, lat, lon)
        bucket = map_for_op.get(cell_key)
        if bucket is None:
            map_for_op[cell_key] = [entry]
        else:
            bucket.append(entry)

    max_dist_km = BACKHAUL_MAX_MATCH_DISTANCE_KM
    candidates_by_proj: list[list[tuple[float, int, str]]] = [[] for _ in range(n_bh)]
    proj_ops: list[str] = [""] * n_bh
    heap: list[tuple[float, int, int, int]] = []

    for proj_idx, rec in enumerate(backhaul_antenas):
        if not isinstance(rec, dict):
            continue
        op_key = str(rec.get("op") or "")
        proj_ops[proj_idx] = op_key
        map_for_op = spatial_buckets.get(op_key)
        if not map_for_op:
            continue

        raw_p_lat = rec.get("lat")
        raw_p_lon = rec.get("lon")
        if (
            raw_p_lat is None
            or raw_p_lon is None
            or isinstance(raw_p_lat, bool)
            or isinstance(raw_p_lon, bool)
        ):
            continue
        try:
            p_lat = float(raw_p_lat)
            p_lon = float(raw_p_lon)
        except (TypeError, ValueError):
            continue
        if not (math.isfinite(p_lat) and math.isfinite(p_lon)):
            continue

        gx = math.floor(p_lat / GRID_CELL_DEG)
        gy = math.floor(p_lon / GRID_CELL_DEG)
        cands: list[tuple[float, int, str]] = []

        for dx in (-1, 0, 1):
            row_base = (gx + dx + 10000) * 100000
            for dy in (-1, 0, 1):
                bucket = map_for_op.get(row_base + (gy + dy + 20000))
                if not bucket:
                    continue
                for station_idx, ant_id, cand_lat, cand_lon in bucket:
                    dist_km = haversine_distance_km(p_lat, p_lon, cand_lat, cand_lon)
                    if dist_km <= max_dist_km:
                        cands.append((dist_km, station_idx, ant_id))

        if cands:
            cands.sort(key=lambda item: (item[0], item[1]))
            candidates_by_proj[proj_idx] = cands
            heapq.heappush(heap, (cands[0][0], proj_idx, cands[0][1], 0))

    claimed_by_op: dict[str, set[int]] = {
        op_key: set() for op_key in BACKHAUL_MATCHABLE_OPERATORS
    }
    claimed_ids_by_op: dict[str, set[str]] = {
        op_key: set() for op_key in BACKHAUL_MATCHABLE_OPERATORS
    }
    resolved = [False] * n_bh

    while heap:
        _, proj_idx, _, cand_pos = heapq.heappop(heap)
        if resolved[proj_idx]:
            continue
        op_key = proj_ops[proj_idx]
        claimed_for_op = claimed_by_op.get(op_key)
        claimed_ids_for_op = claimed_ids_by_op.get(op_key)
        if claimed_for_op is None or claimed_ids_for_op is None:
            resolved[proj_idx] = True
            continue

        cands = candidates_by_proj[proj_idx]
        _, station_idx, ant_id = cands[cand_pos]
        if station_idx in claimed_for_op or (
            ant_id != "" and ant_id in claimed_ids_for_op
        ):
            next_pos = cand_pos + 1
            if next_pos < len(cands):
                next_cand = cands[next_pos]
                heapq.heappush(heap, (next_cand[0], proj_idx, next_cand[1], next_pos))
            else:
                resolved[proj_idx] = True
            continue

        resolved[proj_idx] = True
        claimed_for_op.add(station_idx)
        if ant_id != "":
            claimed_ids_for_op.add(ant_id)
        result[proj_idx] = 1

    return result


def compute_backhaul_declared_summary(
    backhaul_antenas: list[dict[str, Any]],
    declared_masks: list[int],
) -> dict[str, Any]:
    """Calcula el resumen de antenas reales enlazadas (<= 500 m) para `movistar` y `orange`."""
    by_operator: dict[str, dict[str, int]] = {
        op_key: {"total": 0, "declared": 0}
        for op_key in BACKHAUL_MATCHABLE_OPERATORS
    }

    eligible_total = 0
    total_declared = 0

    for i, rec in enumerate(backhaul_antenas):
        op_key = str(rec.get("op") or "") if isinstance(rec, dict) else ""
        op_stats = by_operator.get(op_key)
        if op_stats is None:
            continue
        eligible_total += 1
        op_stats["total"] += 1

        mask = declared_masks[i] if i < len(declared_masks) else 0
        if mask != 0:
            total_declared += 1
            op_stats["declared"] += 1

    return {
        "eligibleTotal": eligible_total,
        "declared": total_declared,
        "byOperator": by_operator,
    }


def apply_backhaul_declarations(
    backhaul_dataset: dict[str, Any],
    antenas_dataset: dict[str, Any],
) -> dict[str, Any]:
    """
    Devuelve una copia actualizada de `backhaul_dataset` con `declaredUpdatedAt`,
    `declaredSummary` y `declaredMasks` calculados frente a `antenas_dataset`.
    """
    backhaul_antenas = backhaul_dataset.get("antenas") or []
    real_antenas = antenas_dataset.get("antenas") or []
    declared_masks = match_backhaul_declared_antennas_masks(
        backhaul_antenas,
        real_antenas,
    )
    declared_summary = compute_backhaul_declared_summary(
        backhaul_antenas,
        declared_masks,
    )

    raw_updated_at = antenas_dataset.get("updatedAt")
    declared_updated_at = (
        raw_updated_at.strip()
        if isinstance(raw_updated_at, str) and raw_updated_at.strip()
        else datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    )

    updated: dict[str, Any] = {
        k: v
        for k, v in backhaul_dataset.items()
        if k not in ("declaredUpdatedAt", "declaredSummary", "declaredMasks", "antenas")
    }
    updated["declaredUpdatedAt"] = declared_updated_at
    updated["declaredSummary"] = declared_summary
    updated["declaredMasks"] = declared_masks
    updated["antenas"] = backhaul_antenas
    return updated


def backhaul_declarations_need_update(
    backhaul_dataset: dict[str, Any],
    antenas_dataset: dict[str, Any],
    prior_updated_at: str | None = None,
) -> bool:
    """
    Compara en memoria (sin escribir a disco) si los enlaces Backhaul (`declaredMasks`,
    `declaredSummary` o `declaredUpdatedAt`) requieren actualizarse frente a `antenas_dataset`.
    """
    backhaul_antenas = backhaul_dataset.get("antenas") or []
    real_antenas = antenas_dataset.get("antenas") or []
    expected_masks = match_backhaul_declared_antennas_masks(
        backhaul_antenas,
        real_antenas,
    )
    if backhaul_dataset.get("declaredMasks") != expected_masks:
        return True

    expected_summary = compute_backhaul_declared_summary(
        backhaul_antenas,
        expected_masks,
    )
    if backhaul_dataset.get("declaredSummary") != expected_summary:
        return True

    raw_existing_at = backhaul_dataset.get("declaredUpdatedAt")
    existing_at = (
        raw_existing_at.strip()
        if isinstance(raw_existing_at, str) and raw_existing_at.strip()
        else ""
    )
    if not existing_at:
        return True

    if prior_updated_at is not None:
        norm_prior = (
            prior_updated_at.strip()
            if isinstance(prior_updated_at, str) and prior_updated_at.strip()
            else ""
        )
        if norm_prior and existing_at != norm_prior:
            return True

    return False


def compute_backhaul_declarations_changed(
    backhaul_path: Path | str,
    antenas_dataset: dict[str, Any],
    prior_updated_at: str | None = None,
) -> bool:
    """
    Carga `backhaul_path` en solo lectura y determina en memoria si los enlaces Backhaul
    han cambiado respecto a `antenas_dataset` o si `declaredUpdatedAt` estaba desincronizado
    respecto a `prior_updated_at`. Nunca modifica archivos en disco.
    """
    target_path = Path(backhaul_path)
    if not target_path.exists():
        return False
    existing_bh = json.loads(target_path.read_text(encoding="utf-8"))
    if not isinstance(existing_bh, dict):
        return True
    return backhaul_declarations_need_update(
        existing_bh,
        antenas_dataset,
        prior_updated_at=prior_updated_at,
    )


def sync_unico_backhaul_declarations_file(
    backhaul_path: Path | str,
    antenas_source: Path | str | dict[str, Any],
) -> dict[str, Any]:
    """
    Carga `backhaul_path`, recalcula enlaces Backhaul frente a `antenas_source`,
    escribe el JSON compacto de forma atómica y devuelve el dataset actualizado.
    """
    target_path = Path(backhaul_path)
    backhaul_dataset = json.loads(target_path.read_text(encoding="utf-8"))
    if isinstance(antenas_source, (Path, str)):
        antenas_dataset = json.loads(Path(antenas_source).read_text(encoding="utf-8"))
    else:
        antenas_dataset = antenas_source

    updated = apply_backhaul_declarations(backhaul_dataset, antenas_dataset)
    _write_compact_json_atomic(target_path, updated)
    return updated


def update_dataset_meta_backhaul(
    meta_path: Path | str,
    backhaul_dataset: dict[str, Any],
    antenas_dataset: dict[str, Any] | None = None,
    *,
    generated_at: str | None = None,
) -> dict[str, Any]:
    """
    Actualiza de forma atómica el bloque `unicoBackhaul` (y `antenas` si se aporta)
    en `meta.json` preservando los bloques existentes (`novedades`, `eliminaciones`,
    `unico5g` y `redesMuyRurales5g`).
    """
    target = Path(meta_path)
    existing: dict[str, Any] = {}
    if target.exists():
        try:
            loaded = json.loads(target.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                existing = loaded
        except Exception:
            existing = {}

    def _clean_antenas_block(raw: Any) -> dict[str, Any]:
        if isinstance(raw, dict):
            return {
                "total": _safe_nonneg_int(raw.get("total"), 0),
                "updatedAt": _safe_meta_str(raw.get("updatedAt")),
            }
        return {"total": 0, "updatedAt": ""}

    def _clean_latest_block(raw: Any) -> dict[str, Any]:
        if isinstance(raw, dict):
            return {
                "latestScanCount": _safe_nonneg_int(raw.get("latestScanCount"), 0),
                "updatedAt": _safe_meta_str(raw.get("updatedAt")),
            }
        return {"latestScanCount": 0, "updatedAt": ""}

    def _clean_declared_block(raw: Any) -> dict[str, Any]:
        if isinstance(raw, dict):
            raw_decl = raw.get("declaredUpdatedAt")
            return {
                "total": _safe_nonneg_int(raw.get("total"), 0),
                "declaredUpdatedAt": (
                    raw_decl.strip()
                    if isinstance(raw_decl, str) and raw_decl.strip()
                    else None
                ),
            }
        return {"total": 0, "declaredUpdatedAt": None}

    if isinstance(antenas_dataset, dict):
        raw_total = antenas_dataset.get("total")
        if isinstance(raw_total, int) and not isinstance(raw_total, bool):
            ant_total = max(0, raw_total)
        else:
            raw_ant_list = antenas_dataset.get("antenas")
            ant_total = len(raw_ant_list) if isinstance(raw_ant_list, list) else 0
        antenas_block = {
            "total": ant_total,
            "updatedAt": _safe_meta_str(antenas_dataset.get("updatedAt")),
        }
    else:
        antenas_block = _clean_antenas_block(existing.get("antenas"))

    raw_bh_total = backhaul_dataset.get("total")
    if isinstance(raw_bh_total, int) and not isinstance(raw_bh_total, bool):
        bh_total = max(0, raw_bh_total)
    else:
        raw_bh_list = backhaul_dataset.get("antenas")
        bh_total = len(raw_bh_list) if isinstance(raw_bh_list, list) else 0

    raw_decl_at = backhaul_dataset.get("declaredUpdatedAt")
    declared_updated_at = (
        raw_decl_at.strip()
        if isinstance(raw_decl_at, str) and raw_decl_at.strip()
        else None
    )

    novedades_block = _clean_latest_block(existing.get("novedades"))
    eliminaciones_block = _clean_latest_block(existing.get("eliminaciones"))
    unico_block = _clean_declared_block(existing.get("unico5g"))

    has_existing_rmr = "redesMuyRurales5g" in existing
    rmr_block: dict[str, Any] | None = (
        _clean_declared_block(existing.get("redesMuyRurales5g"))
        if isinstance(existing.get("redesMuyRurales5g"), dict)
        else None
    )
    rmr_equal = (rmr_block is None and not has_existing_rmr) or (
        rmr_block is not None
        and _meta_blocks_strict_equal(existing.get("redesMuyRurales5g"), rmr_block)
    )

    backhaul_block = {
        "total": bh_total,
        "declaredUpdatedAt": declared_updated_at,
    }

    if isinstance(generated_at, str) and generated_at.strip():
        ts = generated_at.strip()
    elif (
        type(existing.get("schemaVersion")) is int
        and existing.get("schemaVersion") == 1
        and isinstance(existing.get("generatedAt"), str)
        and existing["generatedAt"].strip()
        and _meta_blocks_strict_equal(existing.get("antenas"), antenas_block)
        and _meta_blocks_strict_equal(existing.get("novedades"), novedades_block)
        and _meta_blocks_strict_equal(existing.get("eliminaciones"), eliminaciones_block)
        and _meta_blocks_strict_equal(existing.get("unico5g"), unico_block)
        and rmr_equal
        and _meta_blocks_strict_equal(existing.get("unicoBackhaul"), backhaul_block)
    ):
        ts = existing["generatedAt"].strip()
    else:
        ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    payload: dict[str, Any] = {
        "schemaVersion": 1,
        "generatedAt": ts,
        "antenas": antenas_block,
        "novedades": novedades_block,
        "eliminaciones": eliminaciones_block,
        "unico5g": unico_block,
    }
    if rmr_block is not None:
        payload["redesMuyRurales5g"] = rmr_block
    payload["unicoBackhaul"] = backhaul_block
    _write_compact_json_atomic(target, payload)
    return payload


def _print_declared_summary(dataset: dict[str, Any]) -> None:
    summary = dataset.get("declaredSummary")
    if not isinstance(summary, dict):
        return
    eligible = int(summary.get("eligibleTotal") or 0)
    declared = int(summary.get("declared") or 0)
    pct_total = (declared / eligible * 100.0) if eligible else 0.0
    print(
        f"Enlazadas en censo real (<= 500 m, Telefonica/Orange): {declared}/{eligible} "
        f"({pct_total:.2f}%) · antenasUpdatedAt={dataset.get('declaredUpdatedAt', '')}"
    )
    by_operator = summary.get("byOperator") or {}
    for op_key in BACKHAUL_MATCHABLE_OPERATORS:
        op_stat = by_operator.get(op_key) or {}
        op_total = int(op_stat.get("total") or 0)
        op_decl = int(op_stat.get("declared") or 0)
        op_pct = (op_decl / op_total * 100.0) if op_total else 0.0
        print(
            f"  - {BACKHAUL_OPERATOR_LABELS[op_key]}: {op_decl}/{op_total} ({op_pct:.2f}%)"
        )


def main(argv: list[str] | None = None) -> None:
    repo_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(
        description="Construye public/data/unico-backhaul.json"
    )
    parser.add_argument(
        "--input",
        "--excel",
        dest="input_path",
        type=Path,
        default=Path("/home/antigravity/unico_5g_backhaul_2022_asignados.xlsx"),
        help="Ruta del Excel oficial de UNICO 5G Backhaul (hoja 'Emplazamientos').",
    )
    parser.add_argument(
        "--ine",
        type=Path,
        default=repo_root / "scripts" / "ine_municipios.json",
    )
    parser.add_argument(
        "--output",
        "--out",
        dest="output_path",
        type=Path,
        default=repo_root / "public" / "data" / "unico-backhaul.json",
    )
    parser.add_argument(
        "--antenas",
        type=Path,
        default=repo_root / "public" / "data" / "antenas.json",
        help="Dataset de antenas reales para sincronizar enlaces Backhaul tras construir desde Excel.",
    )
    parser.add_argument(
        "--sync-antenas",
        type=Path,
        default=None,
        help="Sincroniza los enlaces Backhaul en --backhaul-file frente a antenas.json sin requerir Excel.",
    )
    parser.add_argument(
        "--backhaul-file",
        type=Path,
        default=repo_root / "public" / "data" / "unico-backhaul.json",
        help="Ruta del archivo unico-backhaul.json usado con --sync-antenas.",
    )
    parser.add_argument(
        "--meta-output",
        "--meta-file",
        dest="meta_output",
        type=Path,
        default=None,
        help="Ruta opcional de meta.json a actualizar atómicamente tras construir o sincronizar unico-backhaul.json (si se omite, actualiza el meta.json hermano solo si ya existe).",
    )
    args = parser.parse_args(argv)

    if args.sync_antenas is not None:
        antenas_dataset = json.loads(args.sync_antenas.read_text(encoding="utf-8"))
        updated = sync_unico_backhaul_declarations_file(
            args.backhaul_file,
            antenas_dataset,
        )
        meta_target = (
            args.meta_output
            if args.meta_output is not None
            else args.backhaul_file.parent / "meta.json"
        )
        if args.meta_output is not None or meta_target.exists():
            update_dataset_meta_backhaul(meta_target, updated, antenas_dataset)
        print(
            f"Sincronizado {args.backhaul_file} ({args.backhaul_file.stat().st_size / 1024:.1f} KB)"
        )
        _print_declared_summary(updated)
        return

    dataset = build_unico_backhaul_dataset(
        excel_path=args.input_path,
        ine_municipios_path=args.ine,
    )
    antenas_dataset: dict[str, Any] | None = None
    if args.antenas is not None and args.antenas.exists():
        antenas_dataset = json.loads(args.antenas.read_text(encoding="utf-8"))
        dataset = apply_backhaul_declarations(dataset, antenas_dataset)

    _write_compact_json_atomic(args.output_path, dataset)
    meta_target = (
        args.meta_output
        if args.meta_output is not None
        else args.output_path.parent / "meta.json"
    )
    if args.meta_output is not None or meta_target.exists():
        update_dataset_meta_backhaul(meta_target, dataset, antenas_dataset)

    print(
        f"Generado {args.output_path} ({args.output_path.stat().st_size / 1024:.1f} KB) · "
        f"Total={dataset['total']}"
    )
    for op_key in BACKHAUL_OPERATOR_ORDER:
        cnt = dataset["operators"][op_key]
        pct = (cnt / dataset["total"]) * 100 if dataset["total"] else 0.0
        print(f"  - {BACKHAUL_OPERATOR_LABELS[op_key]}: {cnt} ({pct:.2f}%)")
    if "declaredSummary" in dataset:
        _print_declared_summary(dataset)


if __name__ == "__main__":
    main()
