import copy
import json
from pathlib import Path
import tempfile
import unittest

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


if __name__ == "__main__":
    unittest.main()
