#!/usr/bin/env python3
"""
Generador determinista del dataset público `public/data/redes-muy-rurales-5g.json`
a partir del fichero oficial del Programa 5G Redes Muy Rurales:
  - `5G_REDES_MUY_RURALES.xlsx` (hoja `Definitiva`, 129 emplazamientos)

Reglas de negocio:
  1. Columnas del Excel: A=`Beneficiario`, B=`Ámbito de concurrencia`,
     C=`LATITUD`, D=`LONGITUD`, E=`Municipio`.
  2. Resolución territorial determinista e inequívoca `(prov, ccaa)` mediante
     `scripts/ine_municipios.json` y desambiguación por `Ámbito de concurrencia`
     (`GALICIA`, `ASTURIAS`, `CASTILLA LA MANCHA`, `MURCIA`, `CANARIAS`,
     `EXTREMADURA`, `CASTILLA Y LEON`, y `NO FEDER` para CCAA no FEDER).
  3. Emparejamiento 1-a-1 por operadora (`movistar`, `orange`) contra el censo
     real (`antenas.json`) en <= 1.200 m con prioridad `N78`/`N28+` > `N28` y
     exclusión de Carteles 5G.
  4. Regla cruzada inter-programa: cualquier estación real ya reclamada por
     UNICO 5G Redes Activas para la MISMA operadora queda excluida del
     emparejamiento de 5G Redes Muy Rurales. Operadoras distintas sobre un
     emplazamiento compartido se resuelven de forma independiente.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import heapq
import json
import math
from pathlib import Path
from typing import Any

try:
    from scripts.build_unico_5g import (
        BIT_N28,
        BIT_N28_PLUS,
        BIT_N78,
        CANONICAL_PROVINCE_TO_CCAA,
        GRID_CELL_DEG,
        OPERATOR_LABELS,
        UNICO_DECLARED_ANY_MASK,
        UNICO_MAX_MATCH_DISTANCE_KM,
        UNICO_PREFERRED_BAND_MASK,
        _meta_blocks_strict_equal,
        _safe_meta_str,
        _safe_nonneg_int,
        _write_compact_json_atomic,
        compute_antenna_rf_band_mask_raw,
        has_eligible_5g_declaration_in_year_range,
        haversine_distance_km,
        is_cartel_5g_band_mask,
        compute_micro_mask_for_antenas,
        match_unico_declared_antennas_detailed,
        normalize_unico_operator,
        parse_wgs84_coord,
        read_xlsx_sheet_rows,
        resolve_real_station_unico_op,
        strip_accents_sort_key,
    )
except ImportError:
    from build_unico_5g import (  # type: ignore[no-redef]
        BIT_N28,
        BIT_N28_PLUS,
        BIT_N78,
        CANONICAL_PROVINCE_TO_CCAA,
        GRID_CELL_DEG,
        OPERATOR_LABELS,
        UNICO_DECLARED_ANY_MASK,
        UNICO_MAX_MATCH_DISTANCE_KM,
        UNICO_PREFERRED_BAND_MASK,
        _meta_blocks_strict_equal,
        _safe_meta_str,
        _safe_nonneg_int,
        _write_compact_json_atomic,
        compute_antenna_rf_band_mask_raw,
        has_eligible_5g_declaration_in_year_range,
        haversine_distance_km,
        is_cartel_5g_band_mask,
        compute_micro_mask_for_antenas,
        match_unico_declared_antennas_detailed,
        normalize_unico_operator,
        parse_wgs84_coord,
        read_xlsx_sheet_rows,
        resolve_real_station_unico_op,
        strip_accents_sort_key,
    )

RMR_PROGRAM_NAME = "5G Redes Muy Rurales"
RMR_OPERATOR_ORDER: tuple[str, ...] = ("movistar", "orange")
RMR_ELIGIBLE_5G_MIN_YEAR = 2026
RMR_ELIGIBLE_5G_MAX_YEAR = 2029

INE_PROVINCE_CODE_TO_CANONICAL: dict[str, str] = {
    "01": "ÁLAVA",
    "02": "ALBACETE",
    "03": "ALICANTE",
    "04": "ALMERÍA",
    "05": "ÁVILA",
    "06": "BADAJOZ",
    "07": "ILLES BALEARS",
    "08": "BARCELONA",
    "09": "BURGOS",
    "10": "CÁCERES",
    "11": "CÁDIZ",
    "12": "CASTELLÓN",
    "13": "CIUDAD REAL",
    "14": "CÓRDOBA",
    "15": "A CORUÑA",
    "16": "CUENCA",
    "17": "GIRONA",
    "18": "GRANADA",
    "19": "GUADALAJARA",
    "20": "GIPUZKOA",
    "21": "HUELVA",
    "22": "HUESCA",
    "23": "JAÉN",
    "24": "LEÓN",
    "25": "LLEIDA",
    "26": "LA RIOJA",
    "27": "LUGO",
    "28": "MADRID",
    "29": "MÁLAGA",
    "30": "MURCIA",
    "31": "NAVARRA",
    "32": "OURENSE",
    "33": "ASTURIAS",
    "34": "PALENCIA",
    "35": "LAS PALMAS",
    "36": "PONTEVEDRA",
    "37": "SALAMANCA",
    "38": "SANTA CRUZ DE TENERIFE",
    "39": "CANTABRIA",
    "40": "SEGOVIA",
    "41": "SEVILLA",
    "42": "SORIA",
    "43": "TARRAGONA",
    "44": "TERUEL",
    "45": "TOLEDO",
    "46": "VALENCIA",
    "47": "VALLADOLID",
    "48": "BIZKAIA",
    "49": "ZAMORA",
    "50": "ZARAGOZA",
    "51": "CEUTA",
    "52": "MELILLA",
}

AMBITO_TO_CCAA: dict[str, str] = {
    "GALICIA": "Galicia",
    "ASTURIAS": "Principado de Asturias",
    "CASTILLA LA MANCHA": "Castilla-La Mancha",
    "CASTILLA-LA MANCHA": "Castilla-La Mancha",
    "MURCIA": "Región de Murcia",
    "CANARIAS": "Canarias",
    "EXTREMADURA": "Extremadura",
    "CASTILLA Y LEON": "Castilla y León",
}

FEDER_CCAAS: frozenset[str] = frozenset(AMBITO_TO_CCAA.values())


def _collapse_norm(text: str) -> str:
    return " ".join(strip_accents_sort_key(text).split())


def _add_comma_article_variants(segment: str, out: set[str]) -> None:
    norm_seg = _collapse_norm(segment)
    if not norm_seg:
        return
    out.add(norm_seg)
    if "," in norm_seg:
        base, article = (part.strip() for part in norm_seg.split(",", 1))
        if base and article:
            out.add(f"{article} {base}")
            if article.endswith("'"):
                out.add(f"{article}{base}")


def municipality_name_variants(name: str) -> set[str]:
    """
    Genera variantes normalizadas (sin tildes, mayúsculas) de un nombre de municipio INE
    o Excel, cubriendo artículos pospuestos tras coma (`Vicedo, O`, `Gudiña, A`, `Baña, A`,
    `Barco de Valdeorras, O`, `Coruña, A`, `Palmas, Las`, `Hospitalet..., L'`) y nombres
    bilingües separados por `/`.
    """
    variants: set[str] = set()
    _add_comma_article_variants(name, variants)
    if "/" in name:
        for segment in name.split("/"):
            _add_comma_article_variants(segment, variants)
    return variants


def build_ine_municipality_index(
    ine_map: dict[str, str],
) -> dict[str, list[tuple[str, str, str, str]]]:
    """
    Indexa `scripts/ine_municipios.json` por variantes normalizadas del nombre del municipio.
    Cada entrada almacena `(ine5, official_name, canonical_prov, canonical_ccaa)`.
    """
    index: dict[str, list[tuple[str, str, str, str]]] = {}
    seen_per_variant: dict[str, set[str]] = {}
    for raw_code, official_name in ine_map.items():
        code = str(raw_code).strip().zfill(5)
        prov_code = code[:2]
        canonical_prov = INE_PROVINCE_CODE_TO_CANONICAL.get(prov_code)
        if not canonical_prov:
            raise ValueError(f"Código provincial INE no reconocido: {raw_code!r}")
        canonical_ccaa = CANONICAL_PROVINCE_TO_CCAA[canonical_prov]
        entry = (code, str(official_name).strip(), canonical_prov, canonical_ccaa)
        for variant in municipality_name_variants(official_name):
            seen_codes = seen_per_variant.setdefault(variant, set())
            if code not in seen_codes:
                seen_codes.add(code)
                index.setdefault(variant, []).append(entry)
    return index


def resolve_rmr_municipality_territory(
    raw_mun: str,
    raw_ambito: str,
    mun_index: dict[str, list[tuple[str, str, str, str]]],
) -> tuple[str, str]:
    """
    Resuelve inequívocamente `(prov, ccaa)` canónicos para un municipio y su
    `Ámbito de concurrencia` (`GALICIA`, `ASTURIAS`, ..., o `NO FEDER`).
    """
    ambito_key = _collapse_norm(raw_ambito)
    if ambito_key in AMBITO_TO_CCAA:
        target_ccaa: str | None = AMBITO_TO_CCAA[ambito_key]
        is_no_feder = False
    elif ambito_key == "NO FEDER":
        target_ccaa = None
        is_no_feder = True
    else:
        raise ValueError(
            f"Ámbito de concurrencia no reconocido en 5G Redes Muy Rurales: {raw_ambito!r}"
        )

    candidates: list[tuple[str, str, str, str]] = []
    seen_codes: set[str] = set()
    for variant in municipality_name_variants(raw_mun):
        for cand in mun_index.get(variant, ()):
            if cand[0] not in seen_codes:
                seen_codes.add(cand[0])
                candidates.append(cand)

    if is_no_feder:
        filtered = [c for c in candidates if c[3] not in FEDER_CCAAS]
    else:
        filtered = [c for c in candidates if c[3] == target_ccaa]

    if not filtered:
        raise ValueError(
            f"Municipio no resuelto en INE: mun={raw_mun!r}, ambito={raw_ambito!r} "
            f"(candidatos sin filtrar={candidates!r})"
        )
    if len(filtered) > 1:
        raise ValueError(
            f"Municipio ambiguo en INE: mun={raw_mun!r}, ambito={raw_ambito!r} "
            f"(candidatos={filtered!r})"
        )

    _, _, canonical_prov, canonical_ccaa = filtered[0]
    return canonical_prov, canonical_ccaa


def build_redes_muy_rurales_5g_dataset(
    excel_path: Path,
    ine_municipios_path: Path,
    updated_at: str | None = None,
) -> dict[str, Any]:
    """
    Construye el dataset base de `5G Redes Muy Rurales` desde la hoja `Definitiva`
    de `5G_REDES_MUY_RURALES.xlsx`.
    """
    ine_map: dict[str, str] = json.loads(ine_municipios_path.read_text(encoding="utf-8"))
    mun_index = build_ine_municipality_index(ine_map)

    rows = read_xlsx_sheet_rows(excel_path, "Definitiva")
    if not rows:
        raise ValueError("Hoja 'Definitiva' vacía en Excel de 5G Redes Muy Rurales")

    header = rows[0]
    if (
        _collapse_norm(header.get("A", "")) != "BENEFICIARIO"
        or _collapse_norm(header.get("B", "")) != "AMBITO DE CONCURRENCIA"
        or _collapse_norm(header.get("C", "")) != "LATITUD"
        or _collapse_norm(header.get("D", "")) != "LONGITUD"
        or _collapse_norm(header.get("E", "")) != "MUNICIPIO"
    ):
        raise ValueError(
            f"Cabecera inesperada en hoja 'Definitiva' de 5G Redes Muy Rurales: {header!r}"
        )

    raw_records: list[dict[str, Any]] = []
    for idx, row in enumerate(rows[1:], start=1):
        empresa = row.get("A", "").strip()
        ambito = row.get("B", "").strip()
        # ATENCIÓN: en 5G Redes Muy Rurales la columna C es LATITUD y D es LONGITUD
        # (orden inverso al de UNICO 5G Fase 1).
        raw_lat = row.get("C", "").strip()
        raw_lon = row.get("D", "").strip()
        mun = row.get("E", "").strip()
        if not empresa or not ambito or not raw_lat or not raw_lon or not mun:
            continue

        op = normalize_unico_operator(empresa)
        if op not in RMR_OPERATOR_ORDER:
            raise ValueError(
                f"Operador fuera del programa 5G Redes Muy Rurales: {empresa!r} -> {op!r}"
            )
        prov, ccaa = resolve_rmr_municipality_territory(mun, ambito, mun_index)
        lat, lon = parse_wgs84_coord(raw_lon, raw_lat)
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
            RMR_OPERATOR_ORDER.index(r["op"]),
            r["_srcIdx"],
        )
    )

    antenas: list[dict[str, Any]] = []
    for seq_idx, rec in enumerate(raw_records, start=1):
        antenas.append(
            {
                "id": f"rmr-{seq_idx}",
                "op": rec["op"],
                "empresa": rec["empresa"],
                "ccaa": rec["ccaa"],
                "prov": rec["prov"],
                "mun": rec["mun"],
                "lat": rec["lat"],
                "lon": rec["lon"],
            }
        )

    operators_summary: dict[str, Any] = {}
    for op_key in RMR_OPERATOR_ORDER:
        op_items = [a for a in antenas if a["op"] == op_key]
        entities_counts: dict[str, int] = {}
        for a in op_items:
            ent = a["empresa"]
            entities_counts[ent] = entities_counts.get(ent, 0) + 1
        entities_list = [
            {"empresa": ent_name, "total": cnt}
            for ent_name, cnt in sorted(
                entities_counts.items(),
                key=lambda item: strip_accents_sort_key(item[0]),
            )
        ]
        operators_summary[op_key] = {
            "key": op_key,
            "label": OPERATOR_LABELS[op_key],
            "total": len(op_items),
            "entities": entities_list,
        }

    return {
        "schemaVersion": 1,
        "program": RMR_PROGRAM_NAME,
        "updatedAt": updated_at
        or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "total": len(antenas),
        "operators": operators_summary,
        "antenas": antenas,
    }


def _resolve_excluded_stations_by_op(
    real_antenas: list[dict[str, Any]],
    *,
    unico_antenas: list[dict[str, Any]] | None = None,
    unico_dataset: dict[str, Any] | None = None,
    excluded_station_indices_by_op: dict[str, set[int]] | None = None,
    excluded_antenna_ids_by_op: dict[str, set[str]] | None = None,
) -> tuple[dict[str, set[int]], dict[str, set[str]]]:
    excl_indices: dict[str, set[int]] = {op_key: set() for op_key in RMR_OPERATOR_ORDER}
    excl_ids: dict[str, set[str]] = {op_key: set() for op_key in RMR_OPERATOR_ORDER}

    effective_unico_antenas: list[dict[str, Any]] | None = unico_antenas
    if effective_unico_antenas is None and isinstance(unico_dataset, dict):
        raw_u = unico_dataset.get("antenas")
        if isinstance(raw_u, list):
            effective_unico_antenas = raw_u

    if effective_unico_antenas:
        _, u_claimed_idx, u_claimed_ids = match_unico_declared_antennas_detailed(
            effective_unico_antenas,
            real_antenas,
        )
        for op_key in RMR_OPERATOR_ORDER:
            excl_indices[op_key].update(u_claimed_idx.get(op_key, ()))
            excl_ids[op_key].update(u_claimed_ids.get(op_key, ()))

    if excluded_station_indices_by_op:
        for op_key in RMR_OPERATOR_ORDER:
            excl_indices[op_key].update(excluded_station_indices_by_op.get(op_key, ()))
    if excluded_antenna_ids_by_op:
        for op_key in RMR_OPERATOR_ORDER:
            excl_ids[op_key].update(excluded_antenna_ids_by_op.get(op_key, ()))

    return excl_indices, excl_ids


def match_rmr_declared_antennas_masks(
    rmr_antenas: list[dict[str, Any]],
    real_antenas: list[dict[str, Any]],
    *,
    unico_antenas: list[dict[str, Any]] | None = None,
    unico_dataset: dict[str, Any] | None = None,
    excluded_station_indices_by_op: dict[str, set[int]] | None = None,
    excluded_antenna_ids_by_op: dict[str, set[str]] | None = None,
) -> list[int]:
    """
    Emparejamiento 1-a-1 por operadora entre emplazamientos de 5G Redes Muy Rurales
    y antenas reales (`antenas.json`), aplicando:
    - Radio máximo <= 1.200 m (Haversine) y bandas requeridas `N28`, `N28+` o `N78`,
      exigiendo al menos una concesión de esas bandas 5G declarada entre 2026 y 2029
      según el código de concesión `ref` (conservando todas sus bandas 5G activas).
    - Prioridad `N78`/`N28+` (nivel 0) frente a solo `N28` (nivel 1) y distancia mínima global.
    - Exclusión de Carteles 5G de Movistar (`N78 + B3` o `N78 + B7` exclusivos) y de
      cualquier antena "Micro" (`compute_micro_mask_for_antenas`, incluyendo la exclusión a 0 m de
      una macro) en todas las operadoras elegibles.
    - Exclusión cruzada inter-programa: ninguna estación real ya reclamada por UNICO 5G
      para la MISMA operadora (`target_op`) puede asignarse a 5G Redes Muy Rurales.
      Operadoras distintas sobre un emplazamiento compartido se resuelven de forma independiente.
    """
    n_rmr = len(rmr_antenas)
    result = [0] * n_rmr
    if n_rmr == 0 or not real_antenas:
        return result

    excl_indices_by_op, excl_ids_by_op = _resolve_excluded_stations_by_op(
        real_antenas,
        unico_antenas=unico_antenas,
        unico_dataset=unico_dataset,
        excluded_station_indices_by_op=excluded_station_indices_by_op,
        excluded_antenna_ids_by_op=excluded_antenna_ids_by_op,
    )

    raw_masks = [
        compute_antenna_rf_band_mask_raw(ant) if isinstance(ant, dict) else 0
        for ant in real_antenas
    ]
    micro_mask = compute_micro_mask_for_antenas(
        real_antenas,
        precomputed_raw_masks=raw_masks,
    )

    spatial_buckets: dict[str, dict[int, list[tuple[int, str, float, float, int, int]]]] = {
        op_key: {} for op_key in RMR_OPERATOR_ORDER
    }

    for station_idx, ant in enumerate(real_antenas):
        if not isinstance(ant, dict):
            continue
        target_op = resolve_real_station_unico_op(ant)
        if target_op not in spatial_buckets:
            continue

        raw_id = ant.get("id")
        ant_id = raw_id if isinstance(raw_id, str) else ""
        if station_idx in excl_indices_by_op[target_op]:
            continue
        if ant_id != "" and ant_id in excl_ids_by_op[target_op]:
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
        declared_bits = raw_mask & UNICO_DECLARED_ANY_MASK
        if declared_bits == 0:
            continue
        if target_op == "movistar" and is_cartel_5g_band_mask(raw_mask):
            continue
        if micro_mask[station_idx]:
            continue
        if not has_eligible_5g_declaration_in_year_range(
            ant, RMR_ELIGIBLE_5G_MIN_YEAR, RMR_ELIGIBLE_5G_MAX_YEAR
        ):
            continue

        priority_tier = 0 if (declared_bits & UNICO_PREFERRED_BAND_MASK) != 0 else 1
        gx = math.floor(lat / GRID_CELL_DEG)
        gy = math.floor(lon / GRID_CELL_DEG)
        cell_key = (gx + 10000) * 100000 + (gy + 20000)
        map_for_op = spatial_buckets[target_op]
        entry = (station_idx, ant_id, lat, lon, declared_bits, priority_tier)
        bucket = map_for_op.get(cell_key)
        if bucket is None:
            map_for_op[cell_key] = [entry]
        else:
            bucket.append(entry)

    max_dist_km = UNICO_MAX_MATCH_DISTANCE_KM
    candidates_by_rmr: list[list[tuple[int, float, int, str, int]]] = [[] for _ in range(n_rmr)]
    rmr_ops: list[str] = [""] * n_rmr
    heap: list[tuple[int, float, int, int]] = []

    for i, rec in enumerate(rmr_antenas):
        if not isinstance(rec, dict):
            continue
        op_key = str(rec.get("op") or "")
        rmr_ops[i] = op_key
        map_for_op = spatial_buckets.get(op_key)
        if not map_for_op:
            continue
        raw_r_lat = rec.get("lat")
        raw_r_lon = rec.get("lon")
        if (
            raw_r_lat is None
            or raw_r_lon is None
            or isinstance(raw_r_lat, bool)
            or isinstance(raw_r_lon, bool)
        ):
            continue
        try:
            r_lat = float(raw_r_lat)
            r_lon = float(raw_r_lon)
        except (TypeError, ValueError):
            continue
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
                for station_idx, ant_id, cand_lat, cand_lon, cand_bits, priority_tier in bucket:
                    dist_km = haversine_distance_km(r_lat, r_lon, cand_lat, cand_lon)
                    if dist_km <= max_dist_km:
                        cands.append((priority_tier, dist_km, station_idx, ant_id, cand_bits))

        if cands:
            cands.sort(key=lambda item: (item[0], item[1], item[2]))
            candidates_by_rmr[i] = cands
            heapq.heappush(heap, (cands[0][0], cands[0][1], i, 0))

    claimed_by_op: dict[str, set[int]] = {op_key: set() for op_key in RMR_OPERATOR_ORDER}
    claimed_ids_by_op: dict[str, set[str]] = {op_key: set() for op_key in RMR_OPERATOR_ORDER}
    resolved = [False] * n_rmr

    while heap:
        _, _, r_idx, cand_pos = heapq.heappop(heap)
        if resolved[r_idx]:
            continue
        op_key = rmr_ops[r_idx]
        claimed_for_op = claimed_by_op.get(op_key)
        claimed_ids_for_op = claimed_ids_by_op.get(op_key)
        if claimed_for_op is None or claimed_ids_for_op is None:
            resolved[r_idx] = True
            continue

        cands = candidates_by_rmr[r_idx]
        _, _, station_idx, ant_id, declared_bits = cands[cand_pos]
        if (
            declared_bits == 0
            or station_idx in claimed_for_op
            or (ant_id != "" and ant_id in claimed_ids_for_op)
        ):
            next_pos = cand_pos + 1
            if next_pos < len(cands):
                next_cand = cands[next_pos]
                heapq.heappush(heap, (next_cand[0], next_cand[1], r_idx, next_pos))
            else:
                resolved[r_idx] = True
            continue

        resolved[r_idx] = True
        claimed_for_op.add(station_idx)
        if ant_id != "":
            claimed_ids_for_op.add(ant_id)
        result[r_idx] = declared_bits

    return result


def compute_rmr_declared_summary(
    rmr_antenas: list[dict[str, Any]],
    declared_masks: list[int],
) -> dict[str, Any]:
    """Calcula el resumen global, por banda y por operador de declaraciones 5G Redes Muy Rurales."""
    by_operator: dict[str, dict[str, int]] = {
        op_key: {
            "total": 0,
            "declared": 0,
            "N78": 0,
            "N28": 0,
            "N28+": 0,
        }
        for op_key in RMR_OPERATOR_ORDER
    }

    total_declared = 0
    total_n78 = 0
    total_n28 = 0
    total_n28_plus = 0

    for i, rec in enumerate(rmr_antenas):
        op_key = str(rec.get("op") or "")
        op_stats = by_operator.get(op_key)
        if op_stats is not None:
            op_stats["total"] += 1

        mask = declared_masks[i] if i < len(declared_masks) else 0
        if (mask & UNICO_DECLARED_ANY_MASK) != 0:
            total_declared += 1
            if op_stats is not None:
                op_stats["declared"] += 1
        if (mask & BIT_N78) != 0:
            total_n78 += 1
            if op_stats is not None:
                op_stats["N78"] += 1
        if (mask & BIT_N28) != 0:
            total_n28 += 1
            if op_stats is not None:
                op_stats["N28"] += 1
        if (mask & BIT_N28_PLUS) != 0:
            total_n28_plus += 1
            if op_stats is not None:
                op_stats["N28+"] += 1

    return {
        "total": len(rmr_antenas),
        "declared": total_declared,
        "byBand": {
            "all": total_declared,
            "N78": total_n78,
            "N28": total_n28,
            "N28+": total_n28_plus,
        },
        "byOperator": by_operator,
    }


def apply_rmr_declarations(
    rmr_dataset: dict[str, Any],
    antenas_dataset: dict[str, Any],
    unico_dataset: dict[str, Any] | None = None,
    *,
    excluded_station_indices_by_op: dict[str, set[int]] | None = None,
    excluded_antenna_ids_by_op: dict[str, set[str]] | None = None,
) -> dict[str, Any]:
    """
    Devuelve una copia actualizada de `rmr_dataset` con `declaredUpdatedAt`,
    `declaredSummary` y `declaredMasks` calculados frente a `antenas_dataset`
    (excluyendo por operador las estaciones ya reclamadas por UNICO 5G).
    """
    rmr_antenas = rmr_dataset.get("antenas") or []
    real_antenas = antenas_dataset.get("antenas") or []
    declared_masks = match_rmr_declared_antennas_masks(
        rmr_antenas,
        real_antenas,
        unico_dataset=unico_dataset,
        excluded_station_indices_by_op=excluded_station_indices_by_op,
        excluded_antenna_ids_by_op=excluded_antenna_ids_by_op,
    )
    declared_summary = compute_rmr_declared_summary(rmr_antenas, declared_masks)

    raw_updated_at = antenas_dataset.get("updatedAt")
    declared_updated_at = (
        raw_updated_at.strip()
        if isinstance(raw_updated_at, str) and raw_updated_at.strip()
        else datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    )

    updated: dict[str, Any] = {
        k: v
        for k, v in rmr_dataset.items()
        if k not in ("declaredUpdatedAt", "declaredSummary", "declaredMasks", "antenas")
    }
    updated["declaredUpdatedAt"] = declared_updated_at
    updated["declaredSummary"] = declared_summary
    updated["declaredMasks"] = declared_masks
    updated["antenas"] = rmr_antenas
    return updated


def rmr_declarations_need_update(
    rmr_dataset: dict[str, Any],
    antenas_dataset: dict[str, Any],
    unico_dataset: dict[str, Any] | None = None,
    prior_updated_at: str | None = None,
    *,
    excluded_station_indices_by_op: dict[str, set[int]] | None = None,
    excluded_antenna_ids_by_op: dict[str, set[str]] | None = None,
) -> bool:
    """
    Compara en memoria (sin escribir a disco) si las declaraciones 5G (`declaredMasks`,
    `declaredSummary` o `declaredUpdatedAt`) requieren actualizarse frente a
    `antenas_dataset` y `unico_dataset`.
    """
    rmr_antenas = rmr_dataset.get("antenas") or []
    real_antenas = antenas_dataset.get("antenas") or []
    expected_masks = match_rmr_declared_antennas_masks(
        rmr_antenas,
        real_antenas,
        unico_dataset=unico_dataset,
        excluded_station_indices_by_op=excluded_station_indices_by_op,
        excluded_antenna_ids_by_op=excluded_antenna_ids_by_op,
    )
    if rmr_dataset.get("declaredMasks") != expected_masks:
        return True

    expected_summary = compute_rmr_declared_summary(rmr_antenas, expected_masks)
    if rmr_dataset.get("declaredSummary") != expected_summary:
        return True

    raw_existing_at = rmr_dataset.get("declaredUpdatedAt")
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


def _load_unico_source_optional(
    unico_source: Path | str | dict[str, Any] | None,
    fallback_dir: Path | None = None,
) -> dict[str, Any] | None:
    if isinstance(unico_source, dict):
        return unico_source
    if isinstance(unico_source, (Path, str)):
        u_path = Path(unico_source)
        if u_path.exists():
            loaded = json.loads(u_path.read_text(encoding="utf-8"))
            return loaded if isinstance(loaded, dict) else None
        return None
    if fallback_dir is not None:
        sibling = fallback_dir / "unico-5g.json"
        if sibling.exists():
            loaded = json.loads(sibling.read_text(encoding="utf-8"))
            return loaded if isinstance(loaded, dict) else None
    return None


def compute_rmr_declarations_changed(
    rmr_path: Path | str,
    antenas_dataset: dict[str, Any],
    unico_source: Path | str | dict[str, Any] | None = None,
    prior_updated_at: str | None = None,
) -> bool:
    """
    Carga `rmr_path` en solo lectura y determina en memoria si las declaraciones 5G
    han cambiado respecto a `antenas_dataset` (y `unico_source`) o si `declaredUpdatedAt`
    estaba desincronizado respecto a `prior_updated_at`. Nunca modifica archivos en disco.
    """
    target_path = Path(rmr_path)
    if not target_path.exists():
        return False
    existing_rmr = json.loads(target_path.read_text(encoding="utf-8"))
    if not isinstance(existing_rmr, dict):
        return True
    unico_dataset = _load_unico_source_optional(unico_source, fallback_dir=target_path.parent)
    return rmr_declarations_need_update(
        existing_rmr,
        antenas_dataset,
        unico_dataset=unico_dataset,
        prior_updated_at=prior_updated_at,
    )


def sync_rmr_5g_declarations_file(
    rmr_path: Path | str,
    antenas_source: Path | str | dict[str, Any],
    unico_source: Path | str | dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    Carga `rmr_path`, calcula declaraciones 5G frente a `antenas_source` (excluyendo
    estaciones reclamadas por `unico_source` para la misma operadora), escribe el JSON
    compacto de forma atómica y devuelve el dataset actualizado.
    """
    target_path = Path(rmr_path)
    rmr_dataset = json.loads(target_path.read_text(encoding="utf-8"))
    if isinstance(antenas_source, (Path, str)):
        antenas_dataset = json.loads(Path(antenas_source).read_text(encoding="utf-8"))
    else:
        antenas_dataset = antenas_source

    unico_dataset = _load_unico_source_optional(unico_source, fallback_dir=target_path.parent)
    updated = apply_rmr_declarations(rmr_dataset, antenas_dataset, unico_dataset=unico_dataset)
    _write_compact_json_atomic(target_path, updated)
    return updated


def update_dataset_meta_rmr(
    meta_path: Path | str,
    rmr_dataset: dict[str, Any],
    antenas_dataset: dict[str, Any] | None = None,
    *,
    generated_at: str | None = None,
) -> dict[str, Any]:
    """
    Actualiza de forma atómica el bloque `redesMuyRurales5g` (y `antenas` si se aporta)
    en `meta.json` preservando los bloques existentes de `novedades`, `eliminaciones` y `unico5g`.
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

    raw_rmr_total = rmr_dataset.get("total")
    if isinstance(raw_rmr_total, int) and not isinstance(raw_rmr_total, bool):
        rmr_total = max(0, raw_rmr_total)
    else:
        raw_rmr_list = rmr_dataset.get("antenas")
        rmr_total = len(raw_rmr_list) if isinstance(raw_rmr_list, list) else 0

    raw_decl_at = rmr_dataset.get("declaredUpdatedAt")
    declared_updated_at = (
        raw_decl_at.strip()
        if isinstance(raw_decl_at, str) and raw_decl_at.strip()
        else None
    )

    novedades_block = _clean_latest_block(existing.get("novedades"))
    eliminaciones_block = _clean_latest_block(existing.get("eliminaciones"))
    unico_block = _clean_declared_block(existing.get("unico5g"))
    rmr_block = {
        "total": rmr_total,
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
        and _meta_blocks_strict_equal(existing.get("redesMuyRurales5g"), rmr_block)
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
        "redesMuyRurales5g": rmr_block,
    }
    _write_compact_json_atomic(target, payload)
    return payload


def _print_declared_summary(dataset: dict[str, Any]) -> None:
    summary = dataset.get("declaredSummary")
    if not isinstance(summary, dict):
        return
    total = int(summary.get("total") or 0)
    declared = int(summary.get("declared") or 0)
    pct_total = (declared / total * 100.0) if total else 0.0
    by_band = summary.get("byBand") or {}
    print(
        f"Declaradas 5G (<= 1,2 km, excl. UNICO 5G mismo operador): {declared}/{total} ({pct_total:.2f}%) "
        f"[N78={by_band.get('N78', 0)}, N28={by_band.get('N28', 0)}, N28+={by_band.get('N28+', 0)}] · "
        f"antenasUpdatedAt={dataset.get('declaredUpdatedAt', '')}"
    )
    by_operator = summary.get("byOperator") or {}
    for op_key in RMR_OPERATOR_ORDER:
        op_stat = by_operator.get(op_key) or {}
        op_total = int(op_stat.get("total") or 0)
        op_decl = int(op_stat.get("declared") or 0)
        op_pct = (op_decl / op_total * 100.0) if op_total else 0.0
        print(
            f"  - {OPERATOR_LABELS[op_key]}: {op_decl}/{op_total} ({op_pct:.2f}%) "
            f"[N78={op_stat.get('N78', 0)}, N28={op_stat.get('N28', 0)}, N28+={op_stat.get('N28+', 0)}]"
        )


def main(argv: list[str] | None = None) -> None:
    repo_root = Path(__file__).resolve().parent.parent
    parser = argparse.ArgumentParser(
        description="Construye public/data/redes-muy-rurales-5g.json"
    )
    parser.add_argument(
        "--excel",
        type=Path,
        default=Path("/home/antigravity/5G_REDES_MUY_RURALES.xlsx"),
    )
    parser.add_argument(
        "--ine",
        type=Path,
        default=repo_root / "scripts" / "ine_municipios.json",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=repo_root / "public" / "data" / "redes-muy-rurales-5g.json",
    )
    parser.add_argument(
        "--antenas",
        type=Path,
        default=repo_root / "public" / "data" / "antenas.json",
        help="Dataset de antenas reales para sincronizar declaraciones automáticamente tras construir desde Excel.",
    )
    parser.add_argument(
        "--unico-file",
        type=Path,
        default=None,
        help="Ruta opcional de unico-5g.json para excluir estaciones ya reclamadas por UNICO 5G del mismo operador (por defecto <dir_salida>/unico-5g.json si existe).",
    )
    parser.add_argument(
        "--sync-antenas",
        type=Path,
        default=None,
        help="Sincroniza las declaraciones 5G en --rmr-file frente al archivo antenas.json indicado sin requerir Excel.",
    )
    parser.add_argument(
        "--rmr-file",
        type=Path,
        default=repo_root / "public" / "data" / "redes-muy-rurales-5g.json",
        help="Ruta del archivo redes-muy-rurales-5g.json usado con --sync-antenas.",
    )
    parser.add_argument(
        "--meta-file",
        type=Path,
        default=None,
        help="Ruta opcional de meta.json a actualizar atómicamente tras construir o sincronizar redes-muy-rurales-5g.json (si se omite, actualiza el meta.json hermano solo si ya existe).",
    )
    args = parser.parse_args(argv)

    if args.sync_antenas is not None:
        antenas_dataset = json.loads(args.sync_antenas.read_text(encoding="utf-8"))
        unico_source = (
            args.unico_file
            if args.unico_file is not None
            else args.rmr_file.parent / "unico-5g.json"
        )
        updated = sync_rmr_5g_declarations_file(
            args.rmr_file,
            antenas_dataset,
            unico_source=unico_source,
        )
        meta_target = (
            args.meta_file
            if args.meta_file is not None
            else args.rmr_file.parent / "meta.json"
        )
        if args.meta_file is not None or meta_target.exists():
            update_dataset_meta_rmr(meta_target, updated, antenas_dataset)
        print(
            f"Sincronizado {args.rmr_file} ({args.rmr_file.stat().st_size / 1024:.1f} KB)"
        )
        _print_declared_summary(updated)
        return

    dataset = build_redes_muy_rurales_5g_dataset(
        excel_path=args.excel,
        ine_municipios_path=args.ine,
    )
    antenas_dataset: dict[str, Any] | None = None
    if args.antenas is not None and args.antenas.exists():
        antenas_dataset = json.loads(args.antenas.read_text(encoding="utf-8"))
        unico_path = (
            args.unico_file
            if args.unico_file is not None
            else args.out.parent / "unico-5g.json"
        )
        unico_dataset = _load_unico_source_optional(unico_path)
        dataset = apply_rmr_declarations(
            dataset,
            antenas_dataset,
            unico_dataset=unico_dataset,
        )

    _write_compact_json_atomic(args.out, dataset)
    meta_target = (
        args.meta_file
        if args.meta_file is not None
        else args.out.parent / "meta.json"
    )
    if args.meta_file is not None or meta_target.exists():
        update_dataset_meta_rmr(meta_target, dataset, antenas_dataset)

    print(
        f"Generado {args.out} ({args.out.stat().st_size / 1024:.1f} KB) · "
        f"Total={dataset['total']}"
    )
    for op_key in RMR_OPERATOR_ORDER:
        op_info = dataset["operators"][op_key]
        pct = (op_info["total"] / dataset["total"]) * 100 if dataset["total"] else 0.0
        print(f"  - {op_info['label']}: {op_info['total']} ({pct:.2f}%)")
    if "declaredSummary" in dataset:
        _print_declared_summary(dataset)


if __name__ == "__main__":
    main()
