import copy
import json
from pathlib import Path
import tempfile
import unittest

from scripts import fetch_antenas as fa
from scripts import validate_dataset as vd


CANARY_PROVINCES = {"LAS PALMAS", "SANTA CRUZ DE TENERIFE"}
SORTED_INE_PROVINCES = sorted(vd.INE_PROVINCES)


def _build_valid_dataset_bundle(
    *,
    schema_version: int | None = 2,
    updated_at: str = "2026-12-01T23:24:46Z",
    extra_records: list[dict] | None = None,
) -> dict[str, dict]:
    """Construye un juego coherente de los 5 ficheros JSON cubriendo 52/52 provincias INE."""
    operators_cycle = ("movistar", "orange", "vodafone", "digi", "otros")
    op_raw_map = {
        "movistar": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
        "orange": "ORANGE ESPAGNE, S.A.U.",
        "vodafone": "VODAFONE ESPAÑA, S.A.U.",
        "digi": "DIGI SPAIN TELECOM, S.L.U.",
        "otros": "AVATEL TELECOM, S.A.",
    }
    op_names = {
        "movistar": "Movistar (Telefónica)",
        "orange": "Orange (MasOrange)",
        "vodafone": "Vodafone España",
        "digi": "DIGI Spain",
        "otros": "Otros Operadores",
    }

    antenas: list[dict] = []
    for idx, prov in enumerate(SORTED_INE_PROVINCES):
        op = operators_cycle[idx % len(operators_cycle)]
        op_raw = op_raw_map[op]
        gid = f"G{10000 + idx}"
        if prov in CANARY_PROVINCES:
            lat, lon = (28.1235, -15.4363) if prov == "LAS PALMAS" else (28.4636, -16.2518)
        else:
            lat, lon = 40.4168, -3.7038

        concesiones = [
            {"ref": f"REF-{idx}-700", "freq": "758.00 - 768.00"},
            {"ref": f"REF-{idx}-3500", "freq": "3600.00 - 3700.00"},
        ]
        # 1 estación vacía legacy (1/52 = 1.92% <= 5%) para probar que vacías dentro del umbral pasan
        if idx == 51:
            concesiones = []

        rec: dict = {
            "id": f"{op_raw} - {gid}",
            "gid": gid,
            "op": op,
            "opRaw": op_raw,
            "lat": lat,
            "lon": lon,
            "dir": f"CALLE MAYOR {idx + 1}",
            "mun": prov,
            "prov": prov,
            "concesiones": concesiones,
        }
        if idx == 0:
            rec["mergedGids"] = [gid, f"M{10000 + idx}"]
        if schema_version in (None, 1):
            if concesiones:
                rec["bandas"] = ["700 MHz", "3500 MHz"]
                rec["frecuencias"] = ["758.00 - 768.00", "3600.00 - 3700.00"]
            else:
                rec["bandas"] = []
                rec["frecuencias"] = []
            rec["bandsScannedAt"] = updated_at
        antenas.append(rec)

    if extra_records:
        antenas.extend(extra_records)

    antenas.sort(key=lambda r: (r["prov"], r["mun"], r["id"]))

    op_counts = {k: 0 for k in vd.OPERATOR_ORDER}
    op_entities: dict[str, set[str]] = {k: set() for k in vd.OPERATOR_ORDER}
    prov_counts: dict[str, int] = {}
    prov_by_op: dict[str, dict[str, int]] = {}
    for rec in antenas:
        k = rec["op"]
        op_counts[k] += 1
        op_entities[k].add(rec["opRaw"])
        p = rec["prov"]
        prov_counts[p] = prov_counts.get(p, 0) + 1
        by_op = prov_by_op.setdefault(p, {})
        by_op[k] = by_op.get(k, 0) + 1

    operators_summary = {
        k: {
            "key": k,
            "name": op_names[k],
            "count": op_counts[k],
            "legalEntities": sorted(op_entities[k]),
        }
        for k in vd.OPERATOR_ORDER
    }
    provinces_summary = [
        {
            "provincia": p,
            "count": cnt,
            "byOperator": {
                k: prov_by_op[p][k] for k in vd.OPERATOR_ORDER if prov_by_op[p].get(k, 0) > 0
            },
        }
        for p, cnt in sorted(prov_counts.items(), key=lambda kv: (-kv[1], kv[0]))
    ]

    antenas_doc: dict = {
        "updatedAt": updated_at,
        "sourceUrl": "https://geoportal.minetur.gob.es/VCTEL/vcne.do",
        "total": len(antenas),
        "crawlStats": {"requestsCount": 196, "bandsPopulatedCount": len(antenas)},
        "operators": operators_summary,
        "provinces": provinces_summary,
        "antenas": antenas,
    }
    if schema_version is not None:
        antenas_doc["schemaVersion"] = schema_version

    novedades_doc = {
        "updatedAt": updated_at,
        "scanId": "scan-1",
        "previousScanAt": "2026-11-30T23:00:00Z",
        "isBaselineScan": False,
        "total": 1,
        "antenasNuevas": 1,
        "frecuenciasNuevas": 0,
        "novedades": [
            {
                "id": f"ant:{antenas[0]['id']}",
                "tipo": "antena",
                "op": antenas[0]["op"],
                "opRaw": antenas[0]["opRaw"],
                "codigo": antenas[0]["gid"],
                "antennaId": antenas[0]["id"],
                "scanId": "scan-1",
                "scannedAt": updated_at,
            }
        ],
    }

    # Fila 1 existe vía mergedGid "M10000"; Fila 2 realmente eliminada
    eliminaciones_doc = {
        "updatedAt": updated_at,
        "scanId": "scan-1",
        "previousScanAt": "2026-11-30T23:00:00Z",
        "isBaselineScan": False,
        "total": 2,
        "antenasEliminadas": 1,
        "frecuenciasEliminadas": 1,
        "eliminaciones": [
            {
                "id": "del-freq:merged-match",
                "tipo": "frecuencia",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "codigo": "M10000",
                "antennaId": "TELEFONICA MOVILES ESPAÑA, S.A.U. - M10000",
                "scanId": "scan-1",
                "scannedAt": updated_at,
                "stillExistsInCensus": True,
            },
            {
                "id": "del-ant:gone-1",
                "tipo": "antena",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "codigo": "GONE999",
                "antennaId": "VODAFONE ESPAÑA, S.A.U. - GONE999",
                "scanId": "scan-1",
                "scannedAt": updated_at,
                "stillExistsInCensus": False,
            },
        ],
    }

    unico_doc = {
        "schemaVersion": 1,
        "program": "UNICO 5G Redes Activas",
        "updatedAt": "2026-11-24T18:07:06Z",
        "total": 2,
        "declaredUpdatedAt": updated_at,
        "declaredMasks": [1, 0],
        "antenas": [
            {"id": "u-1", "op": "movistar", "lat": 40.4168, "lon": -3.7038},
            {"id": "u-2", "op": "orange", "lat": 41.3851, "lon": 2.1734},
        ],
    }

    meta_doc = {
        "schemaVersion": 1,
        "generatedAt": updated_at,
        "antenas": {"total": len(antenas), "updatedAt": updated_at},
        "novedades": {"latestScanCount": 1, "updatedAt": updated_at},
        "eliminaciones": {"latestScanCount": 2, "updatedAt": updated_at},
        "unico5g": {"total": 2, "declaredUpdatedAt": updated_at},
    }

    return {
        "antenas.json": antenas_doc,
        "novedades.json": novedades_doc,
        "eliminaciones.json": eliminaciones_doc,
        "unico-5g.json": unico_doc,
        "meta.json": meta_doc,
    }


def _write_bundle(tmp_dir: Path, bundle: dict[str, dict]) -> None:
    for fname, doc in bundle.items():
        (tmp_dir / fname).write_text(
            json.dumps(doc, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )


class TestValidateDataset(unittest.TestCase):
    def test_valid_v2_and_v1_in_auto_plus_1500mhz_and_summary_output(self) -> None:
        # 1) v2 válido con bandas 1500 MHz y 2300 MHz (máscara RF 0) -> PASS en auto y en 2
        extra_non_mask_bands = [
            {
                "id": "ORANGE ESPAGNE, S.A.U. - SDL1500",
                "gid": "SDL1500",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.4200,
                "lon": -3.7000,
                "dir": "CL TEST 1",
                "mun": "MADRID",
                "prov": "MADRID",
                "concesiones": [
                    {"ref": "R-1500", "freq": "1452.00 - 1492.00"},
                    {"ref": "R-2300", "freq": "2300.00 - 2390.00"},
                ],
            }
        ]
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            summary_path = root / "summary.md"
            bundle_v2 = _build_valid_dataset_bundle(
                schema_version=2, extra_records=extra_non_mask_bands
            )
            _write_bundle(root, bundle_v2)

            rc_auto = vd.main(
                [
                    "--data-dir",
                    str(root),
                    "--expect-schema-version",
                    "auto",
                    "--min-antenas",
                    "50",
                    "--summary-output",
                    str(summary_path),
                ]
            )
            self.assertEqual(rc_auto, 0)
            self.assertTrue(summary_path.exists())
            self.assertFalse(summary_path.with_name(summary_path.name + ".tmp").exists())
            summary_md = summary_path.read_text(encoding="utf-8")
            self.assertIn("PASS", summary_md)
            self.assertIn("`v2`", summary_md)
            self.assertIn("`52/52`", summary_md)

            res_v2 = vd.validate_dataset_dir(
                root, expect_schema_version="2", min_antenas=50
            )
            self.assertTrue(res_v2["ok"], msg=res_v2["errors"])
            self.assertEqual(res_v2["metrics"]["detectedSchemaVersion"], 2)

            res_expect_1 = vd.validate_dataset_dir(
                root, expect_schema_version="1", min_antenas=50
            )
            self.assertFalse(res_expect_1["ok"])

        # 2) v1 válido (schemaVersion ausente) -> PASS en auto y en 1, FAIL en 2
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            bundle_v1 = _build_valid_dataset_bundle(schema_version=None)
            _write_bundle(root, bundle_v1)

            res_auto = vd.validate_dataset_dir(
                root, expect_schema_version="auto", min_antenas=50
            )
            self.assertTrue(res_auto["ok"], msg=res_auto["errors"])
            self.assertEqual(res_auto["metrics"]["detectedSchemaVersion"], 1)

            res_v1 = vd.validate_dataset_dir(
                root, expect_schema_version="1", min_antenas=50
            )
            self.assertTrue(res_v1["ok"], msg=res_v1["errors"])

            res_v2_fail = vd.validate_dataset_dir(
                root, expect_schema_version="2", min_antenas=50
            )
            self.assertFalse(res_v2_fail["ok"])

    def test_allow_partial_permits_unscanned_additions_only_when_enabled(self) -> None:
        unscanned = [
            {
                "id": "DIGI SPAIN TELECOM, S.L.U. - NEW999",
                "gid": "NEW999",
                "op": "digi",
                "opRaw": "DIGI SPAIN TELECOM, S.L.U.",
                "lat": 41.3874,
                "lon": 2.1686,
                "dir": "CL NOVA 1",
                "mun": "BARCELONA",
                "prov": "BARCELONA",
            }
        ]
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            bundle = _build_valid_dataset_bundle(
                schema_version=2, extra_records=unscanned
            )
            _write_bundle(root, bundle)

            res_strict = vd.validate_dataset_dir(
                root, expect_schema_version="2", allow_partial=False, min_antenas=50
            )
            self.assertFalse(res_strict["ok"])
            self.assertTrue(any("sin 'concesiones'" in e for e in res_strict["errors"]))

            res_partial = vd.validate_dataset_dir(
                root, expect_schema_version="2", allow_partial=True, min_antenas=50
            )
            self.assertTrue(res_partial["ok"], msg=res_partial["errors"])
            self.assertEqual(res_partial["metrics"]["unscannedCount"], 1)

    def test_group1_schema_cleanliness_and_structure_failures(self) -> None:
        base = _build_valid_dataset_bundle(schema_version=2)

        cases: list[tuple[str, object]] = [
            ("total_mismatch", lambda b: b["antenas.json"].__setitem__("total", 999)),
            ("v2_has_bandsScannedAt", lambda b: b["antenas.json"]["antenas"][0].__setitem__("bandsScannedAt", "2026-12-01T00:00:00Z")),
            ("v2_has_bandas", lambda b: b["antenas.json"]["antenas"][0].__setitem__("bandas", ["700 MHz"])),
            ("v2_has_frecuencias", lambda b: b["antenas.json"]["antenas"][0].__setitem__("frecuencias", ["758.00 - 768.00"])),
            ("v2_has_underscore_key", lambda b: b["antenas.json"]["antenas"][0].__setitem__("_forceBandRescan", True)),
            ("bad_schema_version_bool", lambda b: b["antenas.json"].__setitem__("schemaVersion", True)),
            ("bad_schema_version_3", lambda b: b["antenas.json"].__setitem__("schemaVersion", 3)),
        ]
        for name, mutator in cases:
            with self.subTest(case=name), tempfile.TemporaryDirectory() as tmpdir:
                b = copy.deepcopy(base)
                mutator(b)
                _write_bundle(Path(tmpdir), b)
                res = vd.validate_dataset_dir(
                    tmpdir, expect_schema_version="auto", min_antenas=50
                )
                self.assertFalse(res["ok"], msg=f"Caso {name} debió fallar")

        # min_antenas failure
        with tempfile.TemporaryDirectory() as tmpdir:
            _write_bundle(Path(tmpdir), base)
            res = vd.validate_dataset_dir(
                tmpdir, expect_schema_version="2", min_antenas=50000
            )
            self.assertFalse(res["ok"])
            self.assertTrue(any("mínimo requerido" in e for e in res["errors"]))

    def test_group2_identifiers_core_fields_and_merged_gids_failures(self) -> None:
        base = _build_valid_dataset_bundle(schema_version=2)

        def _dup_id(b: dict) -> None:
            b["antenas.json"]["antenas"][1]["id"] = b["antenas.json"]["antenas"][0]["id"]

        def _dup_op_gid(b: dict) -> None:
            b["antenas.json"]["antenas"][1]["op"] = b["antenas.json"]["antenas"][0]["op"]
            b["antenas.json"]["antenas"][1]["gid"] = b["antenas.json"]["antenas"][0]["gid"]

        cases: list[tuple[str, object]] = [
            ("empty_id", lambda b: b["antenas.json"]["antenas"][0].__setitem__("id", "")),
            ("empty_gid", lambda b: b["antenas.json"]["antenas"][0].__setitem__("gid", "   ")),
            ("empty_mun", lambda b: b["antenas.json"]["antenas"][0].__setitem__("mun", "")),
            ("empty_opRaw", lambda b: b["antenas.json"]["antenas"][0].__setitem__("opRaw", "")),
            ("invalid_op", lambda b: b["antenas.json"]["antenas"][0].__setitem__("op", "masmovil")),
            ("duplicate_id", _dup_id),
            ("duplicate_op_gid", _dup_op_gid),
            ("mergedGids_len_1", lambda b: b["antenas.json"]["antenas"][1].__setitem__("mergedGids", [b["antenas.json"]["antenas"][1]["gid"]])),
            ("mergedGids_missing_gid", lambda b: b["antenas.json"]["antenas"][1].__setitem__("mergedGids", ["OTHER1", "OTHER2"])),
            ("mergedGids_empty_item", lambda b: b["antenas.json"]["antenas"][1].__setitem__("mergedGids", [b["antenas.json"]["antenas"][1]["gid"], ""])),
            ("mergedGids_non_str", lambda b: b["antenas.json"]["antenas"][1].__setitem__("mergedGids", [b["antenas.json"]["antenas"][1]["gid"], 123])),
        ]
        for name, mutator in cases:
            with self.subTest(case=name), tempfile.TemporaryDirectory() as tmpdir:
                b = copy.deepcopy(base)
                mutator(b)
                _write_bundle(Path(tmpdir), b)
                res = vd.validate_dataset_dir(
                    tmpdir, expect_schema_version="2", min_antenas=50
                )
                self.assertFalse(res["ok"], msg=f"Caso {name} debió fallar")

    def test_group3_geographic_coverage_and_bounds_failures(self) -> None:
        base = _build_valid_dataset_bundle(schema_version=2)

        def _drop_one_province(b: dict) -> None:
            # Quitar la última provincia (51/52) manteniendo consistencia de total
            b["antenas.json"]["antenas"].pop()
            b["antenas.json"]["total"] = len(b["antenas.json"]["antenas"])

        cases: list[tuple[str, object]] = [
            ("missing_province_51_of_52", _drop_one_province),
            ("sin_provincia", lambda b: b["antenas.json"]["antenas"][0].__setitem__("prov", "SIN PROVINCIA")),
            ("unknown_province", lambda b: b["antenas.json"]["antenas"][0].__setitem__("prov", "LA CORUÑA")),
            ("coords_paris", lambda b: (b["antenas.json"]["antenas"][0].__setitem__("lat", 48.8566), b["antenas.json"]["antenas"][0].__setitem__("lon", 2.3522))),
            ("coords_atlantic_gap", lambda b: (b["antenas.json"]["antenas"][0].__setitem__("lat", 32.0), b["antenas.json"]["antenas"][0].__setitem__("lon", -10.5))),
            ("coords_bool", lambda b: b["antenas.json"]["antenas"][0].__setitem__("lat", True)),
            ("coords_none", lambda b: b["antenas.json"]["antenas"][0].__setitem__("lon", None)),
        ]
        for name, mutator in cases:
            with self.subTest(case=name), tempfile.TemporaryDirectory() as tmpdir:
                b = copy.deepcopy(base)
                mutator(b)
                _write_bundle(Path(tmpdir), b)
                res = vd.validate_dataset_dir(
                    tmpdir, expect_schema_version="2", min_antenas=50
                )
                self.assertFalse(res["ok"], msg=f"Caso {name} debió fallar")

    def test_group4_concessions_coherence_and_empty_ratio_failures(self) -> None:
        base_v2 = _build_valid_dataset_bundle(schema_version=2)

        def _exceed_empty_ratio(b: dict) -> None:
            for i in range(4):
                b["antenas.json"]["antenas"][i]["concesiones"] = []

        cases_v2: list[tuple[str, object]] = [
            ("bad_freq_string", lambda b: b["antenas.json"]["antenas"][0]["concesiones"][0].__setitem__("freq", "INVALID")),
            ("legacy_semicolon_freq", lambda b: b["antenas.json"]["antenas"][0]["concesiones"][0].__setitem__("freq", "1910.00 - 1915.00; 2155.00 - 2170.00")),
            ("inverted_range_lo_gt_hi", lambda b: b["antenas.json"]["antenas"][0]["concesiones"][0].__setitem__("freq", "900.00 - 800.00")),
            ("zero_freq", lambda b: b["antenas.json"]["antenas"][0]["concesiones"][0].__setitem__("freq", "0.00 - 10.00")),
            ("non_str_ref", lambda b: b["antenas.json"]["antenas"][0]["concesiones"][0].__setitem__("ref", 123)),
            ("empty_ratio_gt_5pct", _exceed_empty_ratio),
        ]
        for name, mutator in cases_v2:
            with self.subTest(case=name), tempfile.TemporaryDirectory() as tmpdir:
                b = copy.deepcopy(base_v2)
                mutator(b)
                _write_bundle(Path(tmpdir), b)
                res = vd.validate_dataset_dir(
                    tmpdir, expect_schema_version="2", min_antenas=50, max_empty_ratio=0.05
                )
                self.assertFalse(res["ok"], msg=f"Caso {name} debió fallar")

        # v1 mismatch entre bandas/frecuencias almacenados y reconstruidos desde concesiones
        base_v1 = _build_valid_dataset_bundle(schema_version=None)
        for field_name, bad_val in (
            ("bandas", ["900 MHz"]),
            ("frecuencias", ["935.10 - 949.90"]),
        ):
            with self.subTest(v1_mismatch=field_name), tempfile.TemporaryDirectory() as tmpdir:
                b = copy.deepcopy(base_v1)
                b["antenas.json"]["antenas"][0][field_name] = bad_val
                _write_bundle(Path(tmpdir), b)
                res = vd.validate_dataset_dir(
                    tmpdir, expect_schema_version="auto", min_antenas=50
                )
                self.assertFalse(res["ok"])
                self.assertTrue(
                    any("discrepancias entre bandas/frecuencias y concesiones" in e for e in res["errors"]),
                    msg=res["errors"],
                )

    def test_group5_internal_aggregates_failures(self) -> None:
        base = _build_valid_dataset_bundle(schema_version=2)

        cases: list[tuple[str, object]] = [
            ("operators_count_mismatch", lambda b: b["antenas.json"]["operators"]["movistar"].__setitem__("count", 999)),
            ("operators_entities_mismatch", lambda b: b["antenas.json"]["operators"]["movistar"].__setitem__("legalEntities", ["OTRA S.A."])),
            ("provinces_count_mismatch", lambda b: b["antenas.json"]["provinces"][0].__setitem__("count", 999)),
            ("provinces_byOperator_mismatch", lambda b: b["antenas.json"]["provinces"][0].__setitem__("byOperator", {"movistar": 99})),
        ]
        for name, mutator in cases:
            with self.subTest(case=name), tempfile.TemporaryDirectory() as tmpdir:
                b = copy.deepcopy(base)
                mutator(b)
                _write_bundle(Path(tmpdir), b)
                res = vd.validate_dataset_dir(
                    tmpdir, expect_schema_version="2", min_antenas=50
                )
                self.assertFalse(res["ok"], msg=f"Caso {name} debió fallar")

    def test_group6_cross_file_consistency_failures(self) -> None:
        base = _build_valid_dataset_bundle(schema_version=2)

        cases: list[tuple[str, object]] = [
            ("meta_schema_version_2", lambda b: b["meta.json"].__setitem__("schemaVersion", 2)),
            ("meta_too_large", lambda b: b["meta.json"].__setitem__("padding", "x" * 1100)),
            ("meta_antenas_total_mismatch", lambda b: b["meta.json"]["antenas"].__setitem__("total", 1)),
            ("meta_antenas_updatedAt_mismatch", lambda b: b["meta.json"]["antenas"].__setitem__("updatedAt", "2020-01-01T00:00:00Z")),
            ("meta_novedades_count_mismatch", lambda b: b["meta.json"]["novedades"].__setitem__("latestScanCount", 99)),
            ("meta_eliminaciones_count_mismatch", lambda b: b["meta.json"]["eliminaciones"].__setitem__("latestScanCount", 99)),
            ("meta_unico_total_mismatch", lambda b: b["meta.json"]["unico5g"].__setitem__("total", 99)),
            ("novedades_total_mismatch", lambda b: b["novedades.json"].__setitem__("total", 99)),
            ("eliminaciones_stillExists_wrong", lambda b: b["eliminaciones.json"]["eliminaciones"][0].__setitem__("stillExistsInCensus", False)),
            ("eliminaciones_stillExists_missing", lambda b: b["eliminaciones.json"]["eliminaciones"][1].pop("stillExistsInCensus", None)),
            ("unico_declaredUpdatedAt_mismatch", lambda b: b["unico-5g.json"].__setitem__("declaredUpdatedAt", "2020-01-01T00:00:00Z")),
            ("unico_declaredMasks_len_mismatch", lambda b: b["unico-5g.json"].__setitem__("declaredMasks", [1])),
        ]
        for name, mutator in cases:
            with self.subTest(case=name), tempfile.TemporaryDirectory() as tmpdir:
                b = copy.deepcopy(base)
                mutator(b)
                _write_bundle(Path(tmpdir), b)
                res = vd.validate_dataset_dir(
                    tmpdir, expect_schema_version="2", min_antenas=50
                )
                self.assertFalse(res["ok"], msg=f"Caso {name} debió fallar")

        # JSON corrupto en novedades.json -> CLI devuelve exit code 1 y escribe summary FAIL
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            summary_path = root / "fail-summary.md"
            _write_bundle(root, base)
            (root / "novedades.json").write_text("{invalid json", encoding="utf-8")
            rc = vd.main(
                [
                    "--data-dir",
                    str(root),
                    "--expect-schema-version",
                    "2",
                    "--min-antenas",
                    "50",
                    "--summary-output",
                    str(summary_path),
                ]
            )
            self.assertEqual(rc, 1)
            self.assertIn("FAIL", summary_path.read_text(encoding="utf-8"))

    def test_group6_redes_muy_rurales_5g_validation(self) -> None:
        base = _build_valid_dataset_bundle(schema_version=2)
        updated_at = base["antenas.json"]["updatedAt"]
        base["redes-muy-rurales-5g.json"] = {
            "schemaVersion": 1,
            "program": "5G Redes Muy Rurales",
            "updatedAt": "2026-12-03T19:00:00Z",
            "total": 2,
            "declaredUpdatedAt": updated_at,
            "declaredMasks": [513, 0],
            "antenas": [
                {"id": "rmr-1", "op": "movistar", "lat": 43.535122, "lon": -6.533509},
                {"id": "rmr-2", "op": "orange", "lat": 43.710778, "lon": -7.644438},
            ],
        }
        base["meta.json"]["redesMuyRurales5g"] = {
            "total": 2,
            "declaredUpdatedAt": updated_at,
        }

        with tempfile.TemporaryDirectory() as tmpdir:
            _write_bundle(Path(tmpdir), base)
            res_ok = vd.validate_dataset_dir(
                tmpdir, expect_schema_version="2", min_antenas=50
            )
            self.assertTrue(res_ok["ok"], msg=res_ok["errors"])
            self.assertIn("redes-muy-rurales-5g.json", res_ok["metrics"]["filesChecked"])

        cases: list[tuple[str, object]] = [
            (
                "rmr_antenas_not_list",
                lambda b: b["redes-muy-rurales-5g.json"].__setitem__("antenas", {}),
            ),
            (
                "rmr_total_mismatch",
                lambda b: b["redes-muy-rurales-5g.json"].__setitem__("total", 99),
            ),
            (
                "rmr_declaredUpdatedAt_mismatch",
                lambda b: b["redes-muy-rurales-5g.json"].__setitem__(
                    "declaredUpdatedAt", "2020-01-01T00:00:00Z"
                ),
            ),
            (
                "rmr_declaredMasks_len_mismatch",
                lambda b: b["redes-muy-rurales-5g.json"].__setitem__("declaredMasks", [1]),
            ),
            (
                "meta_rmr_missing",
                lambda b: b["meta.json"].pop("redesMuyRurales5g", None),
            ),
            (
                "meta_rmr_total_mismatch",
                lambda b: b["meta.json"]["redesMuyRurales5g"].__setitem__("total", 99),
            ),
            (
                "meta_rmr_declaredUpdatedAt_mismatch",
                lambda b: b["meta.json"]["redesMuyRurales5g"].__setitem__(
                    "declaredUpdatedAt", "2020-01-01T00:00:00Z"
                ),
            ),
        ]
        for name, mutator in cases:
            with self.subTest(case=name), tempfile.TemporaryDirectory() as tmpdir:
                b = copy.deepcopy(base)
                mutator(b)
                _write_bundle(Path(tmpdir), b)
                res = vd.validate_dataset_dir(
                    tmpdir, expect_schema_version="2", min_antenas=50
                )
                self.assertFalse(res["ok"], msg=f"Caso {name} debió fallar")

    def test_group6_unico_backhaul_validation(self) -> None:
        base = _build_valid_dataset_bundle(schema_version=2)
        updated_at = base["antenas.json"]["updatedAt"]
        base["unico-backhaul.json"] = {
            "schemaVersion": 1,
            "program": "UNICO 5G Backhaul",
            "updatedAt": "2026-12-25T15:30:00Z",
            "total": 2,
            "operators": {
                "lyntia": 1,
                "avatel": 0,
                "adamo": 0,
                "movistar": 1,
                "gurbtec": 0,
                "orange": 0,
                "tradia": 0,
            },
            "declaredUpdatedAt": updated_at,
            "declaredSummary": {
                "eligibleTotal": 1,
                "declared": 1,
                "byOperator": {
                    "movistar": {"total": 1, "declared": 1},
                    "orange": {"total": 0, "declared": 0},
                },
            },
            "declaredMasks": [0, 1],
            "antenas": [
                {
                    "id": "ubh-1",
                    "op": "lyntia",
                    "empresa": "Lyntia",
                    "ccaa": "Andalucía",
                    "prov": "ALMERÍA",
                    "mun": "Abla",
                    "lat": 37.153231,
                    "lon": -2.756705,
                },
                {
                    "id": "ubh-2",
                    "op": "movistar",
                    "empresa": "Telefonica",
                    "ccaa": "Andalucía",
                    "prov": "CÁDIZ",
                    "mun": "Algar",
                    "lat": 36.656369,
                    "lon": -5.650391,
                },
            ],
        }
        base["meta.json"]["unicoBackhaul"] = {
            "total": 2,
            "declaredUpdatedAt": updated_at,
        }

        with tempfile.TemporaryDirectory() as tmpdir:
            _write_bundle(Path(tmpdir), base)
            res_ok = vd.validate_dataset_dir(
                tmpdir, expect_schema_version="2", min_antenas=50
            )
            self.assertTrue(res_ok["ok"], msg=res_ok["errors"])
            self.assertIn("unico-backhaul.json", res_ok["metrics"]["filesChecked"])

        cases: list[tuple[str, object]] = [
            (
                "bh_antenas_not_list",
                lambda b: b["unico-backhaul.json"].__setitem__("antenas", {}),
            ),
            (
                "bh_total_mismatch",
                lambda b: b["unico-backhaul.json"].__setitem__("total", 99),
            ),
            (
                "bh_declaredUpdatedAt_mismatch",
                lambda b: b["unico-backhaul.json"].__setitem__(
                    "declaredUpdatedAt", "2020-01-01T00:00:00Z"
                ),
            ),
            (
                "bh_declaredMasks_len_mismatch",
                lambda b: b["unico-backhaul.json"].__setitem__("declaredMasks", [1]),
            ),
            (
                "bh_declaredMasks_non_binary",
                lambda b: b["unico-backhaul.json"].__setitem__("declaredMasks", [0, 513]),
            ),
            (
                "bh_forbidden_codigo_seteleco",
                lambda b: b["unico-backhaul.json"]["antenas"][0].__setitem__(
                    "codigo_seteleco", "04_04001_000001"
                ),
            ),
            (
                "meta_bh_missing",
                lambda b: b["meta.json"].pop("unicoBackhaul", None),
            ),
            (
                "meta_bh_total_mismatch",
                lambda b: b["meta.json"]["unicoBackhaul"].__setitem__("total", 99),
            ),
            (
                "meta_bh_declaredUpdatedAt_mismatch",
                lambda b: b["meta.json"]["unicoBackhaul"].__setitem__(
                    "declaredUpdatedAt", "2020-01-01T00:00:00Z"
                ),
            ),
        ]
        for name, mutator in cases:
            with self.subTest(case=name), tempfile.TemporaryDirectory() as tmpdir:
                b = copy.deepcopy(base)
                mutator(b)
                _write_bundle(Path(tmpdir), b)
                res = vd.validate_dataset_dir(
                    tmpdir, expect_schema_version="2", min_antenas=50
                )
                self.assertFalse(res["ok"], msg=f"Caso {name} debió fallar")

    def test_real_public_data_directory_passes_auto_mode(self) -> None:
        repo_root = Path(__file__).resolve().parent.parent
        data_dir = repo_root / "public" / "data"
        if not (data_dir / "antenas.json").exists():
            self.skipTest("public/data/antenas.json no disponible en disco")
        res = vd.validate_dataset_dir(data_dir, expect_schema_version="auto")
        self.assertTrue(res["ok"], msg=res["errors"])
        self.assertEqual(res["metrics"]["provincesCount"], 52)
        self.assertGreaterEqual(res["metrics"]["totalAntenas"], 50000)
        if (data_dir / "redes-muy-rurales-5g.json").exists():
            self.assertIn("redes-muy-rurales-5g.json", res["metrics"]["filesChecked"])
        if (data_dir / "unico-backhaul.json").exists():
            self.assertIn("unico-backhaul.json", res["metrics"]["filesChecked"])

    def test_classify_frequency_band_1900_1920_and_straddling_parity(self) -> None:
        from scripts import build_unico_5g as bu
        from scripts import fetch_antenas as fa

        cases = [
            (758.0, 768.0, "700 MHz"),
            (832.0, 842.0, "800 MHz"),
            (935.10, 949.90, "900 MHz"),
            (1452.0, 1492.0, "1500 MHz"),
            (1805.10, 1825.10, "1800 MHz"),
            (1899.5, 1899.5, "1899 MHz"),
            (1899.6, 1899.6, "1899 MHz"),
            (1899.9, 1899.9, "1899 MHz"),
            (1900.0, 1900.0, "1900 MHz"),
            (1900.0, 1905.0, "1900 MHz"),
            (1910.0, 1915.0, "1900 MHz"),
            (1915.0, 1920.0, "1900 MHz"),
            (1919.6, 1920.0, "1900 MHz"),
            (1919.9, 1919.9, "1900 MHz"),
            (1900.0, 1920.0, "1900 MHz"),
            (1920.0, 1920.0, "2100 MHz"),
            (1920.0, 1935.0, "2100 MHz"),
            (1920.0, 1980.0, "2100 MHz"),
            (2110.0, 2170.0, "2100 MHz"),
            (1915.0, 1925.0, "1915-1925 MHz"),
            (1895.0, 1905.0, "1895-1905 MHz"),
            (1899.6, 1900.2, "1899-1901 MHz"),
            (1919.6, 1920.4, "1919-1921 MHz"),
            (2620.0, 2640.0, "2600 MHz"),
            (3460.0, 3600.0, "3500 MHz"),
            (25.70, 26.70, "26 GHz"),
        ]
        for lo, hi, expected in cases:
            with self.subTest(lo=lo, hi=hi):
                got_vd = vd.classify_frequency_band(lo, hi)
                got_fa = fa.classify_frequency_band(lo, hi)
                self.assertEqual(got_vd, expected)
                self.assertEqual(got_vd, got_fa)

        # Verificar round-trip sin fugas de puntos degenerados lo == hi hacia etiquetas comerciales
        for point_mhz, expected_label, expected_bits in (
            (1899.5, "1899 MHz", bu.BIT_HAS_UNKNOWN_BAND),
            (1899.6, "1899 MHz", bu.BIT_HAS_UNKNOWN_BAND),
            (1899.9, "1899 MHz", bu.BIT_HAS_UNKNOWN_BAND),
            (1900.0, "1900 MHz", bu.BIT_HAS_UNRECOGNIZED_1900),
            (1919.9, "1900 MHz", bu.BIT_HAS_UNRECOGNIZED_1900),
            (1920.0, "2100 MHz", bu.BIT_B1),
        ):
            with self.subTest(round_trip_point=point_mhz):
                label = vd.classify_frequency_band(point_mhz, point_mhz)
                self.assertEqual(label, expected_label)
                self.assertEqual(
                    bu.classify_commercial_band_label_bits(label, False, False),
                    expected_bits,
                )
                self.assertEqual(
                    fa._classify_rf_commercial_band_label_bits(label, False, False),
                    expected_bits,
                )

        # Un registro v1 con 1910-1915 MHz valida con bandas=["1900 MHz"] y falla con bandas=["2100 MHz"]
        rec_1900_ok = {
            "id": "ORANGE ESPAGNE, S.A.U. - TDD1900",
            "gid": "TDD1900",
            "op": "orange",
            "opRaw": "ORANGE ESPAGNE, S.A.U.",
            "lat": 40.4200,
            "lon": -3.7000,
            "dir": "CL TEST 1900",
            "mun": "MADRID",
            "prov": "MADRID",
            "concesiones": [{"ref": "R-1900", "freq": "1910.00 - 1915.00"}],
            "bandas": ["1900 MHz"],
            "frecuencias": ["1910.00 - 1915.00"],
            "bandsScannedAt": "2026-12-01T23:24:46Z",
        }
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            bundle = _build_valid_dataset_bundle(
                schema_version=None, extra_records=[rec_1900_ok]
            )
            _write_bundle(root, bundle)
            res_ok = vd.validate_dataset_dir(
                root, expect_schema_version="1", min_antenas=50
            )
            self.assertTrue(res_ok["ok"], msg=res_ok["errors"])

            # Si se etiqueta erróneamente como "2100 MHz", debe fallar validación v1
            bundle_bad = copy.deepcopy(bundle)
            for rec in bundle_bad["antenas.json"]["antenas"]:
                if rec["gid"] == "TDD1900":
                    rec["bandas"] = ["2100 MHz"]
            _write_bundle(root, bundle_bad)
            res_bad = vd.validate_dataset_dir(
                root, expect_schema_version="1", min_antenas=50
            )
            self.assertFalse(res_bad["ok"])

    def test_group4_v1_ghz_frequency_scaling_and_mismatch_rejection(self) -> None:
        ghz_cases = [
            (
                "GHZ1900",
                "1.905 - 1.915 GHz",
                "1900 MHz",
                "1.905 - 1.915 GHz",
                "2 MHz",
                "1.905 - 1.915",
            ),
            (
                "GHZ1900LOW",
                "1.905 - 1.915 ghz",
                "1900 MHz",
                "1.905 - 1.915 GHz",
                "2 MHz",
                "1.905 - 1.915",
            ),
            (
                "GHZ2100",
                "1.92 - 1.98 GHz",
                "2100 MHz",
                "1.92 - 1.98 GHz",
                "1900 MHz",
                "1.92 - 1.98",
            ),
            (
                "GHZ26",
                "25.70 - 26.70 GHz",
                "26 GHz",
                "25.70 - 26.70 GHz",
                "3500 MHz",
                "25.70 - 26.70",
            ),
            (
                "GHZ26UNITLESS",
                "25.70 - 26.70",
                "26 GHz",
                "25.70 - 26.70",
                "3500 MHz",
                "25.70 - 26.70 GHz",
            ),
            (
                "GHZSTRADDLE",
                "1.915 - 1.925 GHz",
                "1915-1925 MHz",
                "1.915 - 1.925 GHz",
                "2100 MHz",
                "1.915 - 1.925",
            ),
        ]
        for gid, raw_freq, expected_band, expected_fmt, bad_band, bad_fmt in ghz_cases:
            with self.subTest(gid=gid, raw_freq=raw_freq), tempfile.TemporaryDirectory() as tmpdir:
                root = Path(tmpdir)
                rec = {
                    "id": f"ORANGE ESPAGNE, S.A.U. - {gid}",
                    "gid": gid,
                    "op": "orange",
                    "opRaw": "ORANGE ESPAGNE, S.A.U.",
                    "lat": 40.4200,
                    "lon": -3.7000,
                    "dir": f"CL TEST {gid}",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "concesiones": [{"ref": f"R-{gid}", "freq": raw_freq}],
                    "bandas": [expected_band],
                    "frecuencias": [expected_fmt],
                    "bandsScannedAt": "2026-12-01T23:24:46Z",
                }
                bundle_ok = _build_valid_dataset_bundle(
                    schema_version=None, extra_records=[rec]
                )
                _write_bundle(root, bundle_ok)
                res_ok = vd.validate_dataset_dir(
                    root, expect_schema_version="1", min_antenas=50
                )
                self.assertTrue(res_ok["ok"], msg=res_ok["errors"])

                bundle_bad_band = copy.deepcopy(bundle_ok)
                for item in bundle_bad_band["antenas.json"]["antenas"]:
                    if item["gid"] == gid:
                        item["bandas"] = [bad_band]
                _write_bundle(root, bundle_bad_band)
                res_bad_band = vd.validate_dataset_dir(
                    root, expect_schema_version="1", min_antenas=50
                )
                self.assertFalse(
                    res_bad_band["ok"], msg=f"Debió rechazar banda {bad_band!r}"
                )
                self.assertTrue(
                    any(
                        "discrepancias entre bandas/frecuencias y concesiones" in e
                        for e in res_bad_band["errors"]
                    ),
                    msg=res_bad_band["errors"],
                )

                bundle_bad_fmt = copy.deepcopy(bundle_ok)
                for item in bundle_bad_fmt["antenas.json"]["antenas"]:
                    if item["gid"] == gid:
                        item["frecuencias"] = [bad_fmt]
                _write_bundle(root, bundle_bad_fmt)
                res_bad_fmt = vd.validate_dataset_dir(
                    root, expect_schema_version="1", min_antenas=50
                )
                self.assertFalse(
                    res_bad_fmt["ok"], msg=f"Debió rechazar frecuencia {bad_fmt!r}"
                )
                self.assertTrue(
                    any(
                        "discrepancias entre bandas/frecuencias y concesiones" in e
                        for e in res_bad_fmt["errors"]
                    ),
                    msg=res_bad_fmt["errors"],
                )

    def test_group4_mixed_mhz_ghz_and_band_enricher_v1_v2_validation(self) -> None:
        # 1) Estación mixta MHz + GHz con mismo par numérico (1.905 - 1.915 GHz + 1.905 - 1.915 MHz)
        #    y estación mixta 26 GHz con y sin sufijo GHz: cero colisiones y paridad exacta con fetch_antenas.
        mixed_records = [
            {
                "id": "ORANGE ESPAGNE, S.A.U. - MIX1900",
                "gid": "MIX1900",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.4200,
                "lon": -3.7000,
                "dir": "CL MIX 1",
                "mun": "MADRID",
                "prov": "MADRID",
                "concesiones": [
                    {"ref": "R-GHZ", "freq": "1.905 - 1.915 GHz"},
                    {"ref": "R-MHZ", "freq": "1.905 - 1.915 MHz"},
                ],
                "bandas": ["2 MHz", "1900 MHz"],
                "frecuencias": ["1.905 - 1.915", "1.905 - 1.915 GHz"],
                "bandsScannedAt": "2026-12-01T23:24:46Z",
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - MIX26",
                "gid": "MIX26",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.4210,
                "lon": -3.7010,
                "dir": "CL MIX 2",
                "mun": "MADRID",
                "prov": "MADRID",
                "concesiones": [
                    {"ref": "R-26U", "freq": "25.70 - 26.70"},
                    {"ref": "R-26G", "freq": "25.70 - 26.70 GHz"},
                ],
                "bandas": ["26 GHz"],
                "frecuencias": ["25.70 - 26.70", "25.70 - 26.70 GHz"],
                "bandsScannedAt": "2026-12-01T23:24:46Z",
            },
        ]
        for rec in mixed_records:
            exp_b, exp_f = fa.summarize_frequency_ranges(
                [c["freq"] for c in rec["concesiones"]]
            )
            self.assertEqual(rec["bandas"], exp_b)
            self.assertEqual(rec["frecuencias"], exp_f)

        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            bundle_v1 = _build_valid_dataset_bundle(
                schema_version=None, extra_records=mixed_records
            )
            _write_bundle(root, bundle_v1)
            res_v1 = vd.validate_dataset_dir(
                root, expect_schema_version="1", min_antenas=50
            )
            self.assertTrue(res_v1["ok"], msg=res_v1["errors"])

        # 2) Registros producidos por BandEnricher.enrich_dataset sobre HTML GHz pasan
        #    validación estricta tanto en esquema v1 (con bandas/frecuencias) como en v2.
        html_by_gid = {
            "OR1900": """<html><body><h2>CARACTERISTICAS TÉCNICAS</h2><table>
                <tr><th>Operador</th><th>Referencia</th><th>Banda asignada</th></tr>
                <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>OR-1</td><td>1.905 - 1.915 GHz</td></tr>
            </table></body></html>""",
            "C1": """<html><body><h2>CARACTERISTICAS TÉCNICAS</h2><table>
                <tr><th>Operador</th><th>Referencia</th><th>Banda asignada</th></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>MM-1</td><td>1.805 - 1.825 GHz</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>MM-2</td><td>3.50 - 3.60 GHz</td></tr>
            </table></body></html>""",
            "M1": """<html><body><h2>CARACTERISTICAS TÉCNICAS</h2><table>
                <tr><th>Operador</th><th>Referencia</th><th>Banda asignada</th></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>MM-3</td><td>1805.00 - 1825.00</td></tr>
            </table></body></html>""",
        }
        raw_records = [
            {
                "id": "ORANGE ESPAGNE, S.A.U. - OR1900",
                "gid": "OR1900",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.42,
                "lon": -3.70,
                "dir": "CL 1",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - C1",
                "gid": "C1",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.43,
                "lon": -3.70,
                "dir": "CL 2",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - M1",
                "gid": "M1",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.43,
                "lon": -3.70,
                "dir": "CL 2",
                "mun": "MADRID",
                "prov": "MADRID",
            },
        ]
        enriched_ds = fa.build_dataset(raw_records, crawl_stats={"totalRaw": 3})
        with tempfile.TemporaryDirectory() as tmpdir:
            td = Path(tmpdir)
            enricher = fa.BandEnricher(
                delay_seconds=0.0,
                checkpoint_path=td / "checkpoint.json",
                checkpoint_every=10,
                fail_fast=True,
                record_novedades=False,
                fetch_fn=lambda gid: html_by_gid[gid],
                sleep_fn=lambda _s: None,
                clock_fn=lambda: 1000.0,
            )
            enricher.enrich_dataset(enriched_ds)
            v1_records = copy.deepcopy(enriched_ds["antenas"])
            self.assertEqual(len(v1_records), 3)

            v1_dir = td / "v1"
            v1_dir.mkdir()
            bundle_enriched_v1 = _build_valid_dataset_bundle(
                schema_version=None, extra_records=v1_records
            )
            _write_bundle(v1_dir, bundle_enriched_v1)
            res_enriched_v1 = vd.validate_dataset_dir(
                v1_dir, expect_schema_version="1", min_antenas=50
            )
            self.assertTrue(res_enriched_v1["ok"], msg=res_enriched_v1["errors"])

            v2_records = [fa.strip_record_for_v2(r) for r in v1_records]
            v2_dir = td / "v2"
            v2_dir.mkdir()
            bundle_enriched_v2 = _build_valid_dataset_bundle(
                schema_version=2, extra_records=v2_records
            )
            _write_bundle(v2_dir, bundle_enriched_v2)
            res_enriched_v2 = vd.validate_dataset_dir(
                v2_dir, expect_schema_version="2", min_antenas=50
            )
            self.assertTrue(res_enriched_v2["ok"], msg=res_enriched_v2["errors"])


if __name__ == "__main__":
    unittest.main()
