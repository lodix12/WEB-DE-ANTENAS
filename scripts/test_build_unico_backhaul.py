import json
from pathlib import Path
import re
import tempfile
import unittest
from unittest import mock
from xml.sax.saxutils import escape as xml_escape
import zipfile

from scripts import build_unico_5g as bu
from scripts import build_unico_backhaul as bh
from scripts import fetch_antenas as fa


def _create_synthetic_backhaul_xlsx(
    xlsx_path: Path,
    rows: list[list[str]],
    sheet_name: str = "Emplazamientos",
) -> None:
    """Crea un `.xlsx` mínimo válido con inlineStr y targets con `/` inicial como openpyxl."""
    xml_rows: list[str] = []
    for r_idx, row in enumerate(rows, start=1):
        cells: list[str] = []
        for c_idx, val in enumerate(row):
            col_letter = chr(ord("A") + c_idx)
            ref = f"{col_letter}{r_idx}"
            if r_idx > 1 and c_idx in (1, 2):
                cells.append(f'<c r="{ref}" t="n"><v>{xml_escape(str(val))}</v></c>')
            else:
                cells.append(
                    f'<c r="{ref}" t="inlineStr"><is><t>{xml_escape(str(val))}</t></is></c>'
                )
        xml_rows.append(f'<row r="{r_idx}">{"".join(cells)}</row>')

    sheet_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f"<sheetData>{''.join(xml_rows)}</sheetData>"
        "</worksheet>"
    )
    wb_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        f'<sheets><sheet name="{xml_escape(sheet_name)}" sheetId="1" r:id="rId1"/></sheets>'
        "</workbook>"
    )
    rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
        'Target="/xl/worksheets/sheet1.xml"/>'
        "</Relationships>"
    )
    with zipfile.ZipFile(xlsx_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("xl/workbook.xml", wb_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", rels_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)


def _sample_backhaul_dataset() -> dict:
    return {
        "schemaVersion": 1,
        "program": "UNICO 5G Backhaul",
        "updatedAt": "2026-12-25T15:30:00Z",
        "total": 3,
        "operators": {
            "lyntia": 1,
            "avatel": 0,
            "adamo": 0,
            "movistar": 1,
            "gurbtec": 0,
            "orange": 1,
            "tradia": 0,
        },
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
            {
                "id": "ubh-3",
                "op": "orange",
                "empresa": "Orange (Totem)",
                "ccaa": "Aragón",
                "prov": "HUESCA",
                "mun": "Almudévar",
                "lat": 42.04267,
                "lon": -0.58244,
            },
        ],
    }


class TestBuildUnicoBackhaul(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.repo_root = Path(__file__).resolve().parent.parent
        cls.ine_path = cls.repo_root / "scripts" / "ine_municipios.json"
        cls.ine_map = json.loads(cls.ine_path.read_text(encoding="utf-8"))
        cls.excel_path = Path(
            "/home/antigravity/upload/6c288762-9c8d-43dd-b99e-c39e02511397/unico_5g_backhaul_2022_asignados.xlsx"
        )

    def test_entity_normalization_all_8_entities_and_errors(self) -> None:
        cases = [
            ("LYNTIA NETWORKS, S.A.", ("lyntia", "Lyntia")),
            ("AVATEL TELECOM S.A.", ("avatel", "Avatel")),
            ("ADAMO TELECOM IBERIA SA", ("adamo", "ADAMO")),
            ("TELEFONICA DE ESPAÑA, S.A.", ("movistar", "Telefonica")),
            ("GURBTEC TELECOM, S.L.", ("gurbtec", "GURBTEC")),
            ("ORANGE ESPAÑA COMUNICACIONES FIJAS S.L.U.", ("orange", "Orange")),
            ("TOTEM TOWERCO SPAIN S.L.U.", ("orange", "Orange (Totem)")),
            ("TRADIA TELECOM, S.A.", ("tradia", "Tradia ( Cellnex )")),
        ]
        for raw, expected in cases:
            with self.subTest(raw=raw):
                self.assertEqual(bh.normalize_backhaul_entity(raw), expected)

        with self.assertRaises(ValueError):
            bh.normalize_backhaul_entity("")
        with self.assertRaises(ValueError):
            bh.normalize_backhaul_entity("VODAFONE ESPAÑA S.A.")

    def test_municipality_resolution_and_cleaning(self) -> None:
        # Coincidencia INE provincial -> devuelve nombre oficial INE
        self.assertEqual(
            bh.resolve_backhaul_municipality(
                "35032", "(GRAN CANARIA) VALLESECO", "LAS PALMAS", self.ine_map
            ),
            "Valleseco",
        )
        self.assertEqual(
            bh.resolve_backhaul_municipality("04001", "ABLA", "ALMERÍA", self.ine_map),
            "Abla",
        )
        # Fila 3225: provincia SALAMANCA (37) pero cmun_ine='06118' (Badajoz) -> no usar INE de Badajoz
        self.assertEqual(
            bh.resolve_backhaul_municipality(
                "06118", "SANCTI-SPIRITUS", "SALAMANCA", self.ine_map
            ),
            "Sancti-Spiritus",
        )
        # Limpieza directa de prefijos insulares y capitalización española
        self.assertEqual(
            bh.clean_municipality_name("(GRAN CANARIA) VALLESECO"), "Valleseco"
        )
        self.assertEqual(bh.clean_municipality_name("(GOMERA) ALAJERO"), "Alajero")
        self.assertEqual(
            bh.clean_municipality_name("(LA PALMA) BARLOVENTO"), "Barlovento"
        )
        self.assertEqual(
            bh.clean_municipality_name("CASTILBLANCO DE LOS ARROYOS"),
            "Castilblanco de los Arroyos",
        )
        self.assertEqual(bh.clean_municipality_name("FRANCO (EL)"), "Franco (El)")
        self.assertEqual(bh.clean_municipality_name("VILLAR DEL REY"), "Villar del Rey")

    def test_synthetic_xlsx_parsing_strips_codigo_seteleco_and_validates_headers(
        self,
    ) -> None:
        header = [
            "codigo_seteleco",
            "lat",
            "lon",
            "cmun_ine",
            "municipio",
            "provincia",
            "comunidad_autonoma",
            "entidad_beneficiaria",
        ]
        rows = [
            header,
            [
                "37_06118_000392",
                "40.759222",
                "-6.403363000000001",
                "06118",
                "SANCTI-SPIRITUS",
                "SALAMANCA",
                "CASTILLA Y LEÓN",
                "ADAMO TELECOM IBERIA SA",
            ],
            [
                "35_35032_000203",
                "28.011667",
                "-15.599665",
                "35999",
                "(GRAN CANARIA) VALLESECO",
                "PALMAS, LAS",
                "CANARIAS",
                "TOTEM TOWERCO SPAIN S.L.U.",
            ],
            [
                "07_07007_000072",
                "39.694447",
                "2.538903",
                "07007",
                "BANYALBUFAR",
                "BALEARS, ILLES",
                "BALEARS, ILLES",
                "TRADIA TELECOM, S.A.",
            ],
        ]
        with tempfile.TemporaryDirectory() as tmpdir:
            xlsx_path = Path(tmpdir) / "backhaul.xlsx"
            _create_synthetic_backhaul_xlsx(xlsx_path, rows)
            ds = bh.build_unico_backhaul_dataset(
                xlsx_path,
                self.ine_path,
                updated_at="2026-12-25T15:30:00Z",
            )
            self.assertEqual(ds["schemaVersion"], 1)
            self.assertEqual(ds["program"], "UNICO 5G Backhaul")
            self.assertEqual(ds["total"], 3)
            self.assertEqual(list(ds["operators"].keys()), list(bh.BACKHAUL_OPERATOR_ORDER))
            self.assertEqual(ds["operators"]["adamo"], 1)
            self.assertEqual(ds["operators"]["orange"], 1)
            self.assertEqual(ds["operators"]["tradia"], 1)
            self.assertEqual(ds["operators"]["lyntia"], 0)

            # Orden territorial: Canarias -> Castilla y León -> Illes Balears
            self.assertEqual(
                [(a["id"], a["ccaa"], a["prov"], a["mun"], a["op"], a["empresa"]) for a in ds["antenas"]],
                [
                    ("ubh-1", "Canarias", "LAS PALMAS", "Valleseco", "orange", "Orange (Totem)"),
                    ("ubh-2", "Castilla y León", "SALAMANCA", "Sancti-Spiritus", "adamo", "ADAMO"),
                    ("ubh-3", "Illes Balears", "ILLES BALEARS", "Banyalbufar", "tradia", "Tradia ( Cellnex )"),
                ],
            )
            # Redondeo a 6 decimales y ausencia total de codigo_seteleco/cmun_ine
            self.assertEqual(ds["antenas"][1]["lon"], -6.403363)
            for item in ds["antenas"]:
                self.assertEqual(
                    set(item.keys()),
                    {"id", "op", "empresa", "ccaa", "prov", "mun", "lat", "lon"},
                )
                self.assertNotIn("codigo_seteleco", item)
                self.assertNotIn("cmun_ine", item)

            # Cabecera inesperada lanza ValueError
            bad_xlsx = Path(tmpdir) / "bad.xlsx"
            _create_synthetic_backhaul_xlsx(bad_xlsx, [["wrong", "lat", "lon", "a", "b", "c", "d", "e"]])
            with self.assertRaises(ValueError):
                bh.build_unico_backhaul_dataset(bad_xlsx, self.ine_path)

    def test_real_excel_parsing_8156_rows_and_invariants(self) -> None:
        if not self.excel_path.exists():
            self.skipTest("Excel oficial unico_5g_backhaul_2022_asignados.xlsx no disponible en disco")

        ds = bh.build_unico_backhaul_dataset(
            self.excel_path,
            self.ine_path,
            updated_at="2026-12-25T15:30:00Z",
        )
        self.assertEqual(ds["schemaVersion"], 1)
        self.assertEqual(ds["program"], "UNICO 5G Backhaul")
        self.assertEqual(ds["total"], 8156)
        self.assertEqual(len(ds["antenas"]), 8156)
        self.assertEqual(
            ds["operators"],
            {
                "lyntia": 2889,
                "avatel": 2697,
                "adamo": 1677,
                "movistar": 768,
                "gurbtec": 65,
                "orange": 56,
                "tradia": 4,
            },
        )
        self.assertEqual(
            list(ds["operators"].keys()),
            ["lyntia", "avatel", "adamo", "movistar", "gurbtec", "orange", "tradia"],
        )

        orange_entities = {}
        provs = set()
        ccaas = set()
        expected_keys = {"id", "op", "empresa", "ccaa", "prov", "mun", "lat", "lon"}
        prev_sort_key = None
        sancti_salamanca_found = False

        for idx, rec in enumerate(ds["antenas"], start=1):
            self.assertEqual(set(rec.keys()), expected_keys)
            self.assertEqual(rec["id"], f"ubh-{idx}")
            self.assertIn(rec["prov"], bu.CANONICAL_PROVINCE_TO_CCAA)
            self.assertEqual(bu.CANONICAL_PROVINCE_TO_CCAA[rec["prov"]], rec["ccaa"])
            self.assertTrue(27.0 <= rec["lat"] <= 44.5, msg=rec)
            self.assertTrue(-19.5 <= rec["lon"] <= 5.5, msg=rec)
            self.assertFalse(rec["mun"].startswith("("), msg=rec)
            provs.add(rec["prov"])
            ccaas.add(rec["ccaa"])
            if rec["op"] == "orange":
                orange_entities[rec["empresa"]] = orange_entities.get(rec["empresa"], 0) + 1
            if rec["prov"] == "SALAMANCA" and rec["mun"] == "Sancti-Spiritus":
                sancti_salamanca_found = True

            sort_key = (
                bu.strip_accents_sort_key(rec["ccaa"]),
                bu.strip_accents_sort_key(rec["prov"]),
                bu.strip_accents_sort_key(rec["mun"]),
                bh.BACKHAUL_OPERATOR_ORDER.index(rec["op"]),
                bu.strip_accents_sort_key(rec["empresa"]),
                rec["lat"],
                rec["lon"],
            )
            if prev_sort_key is not None:
                self.assertGreaterEqual(sort_key, prev_sort_key)
            prev_sort_key = sort_key

        self.assertEqual(orange_entities, {"Orange": 37, "Orange (Totem)": 19})
        self.assertEqual(len(provs), 50)
        self.assertEqual(len(ccaas), 17)
        self.assertTrue(sancti_salamanca_found)

    def test_matching_500m_movistar_orange_only_any_band_any_year_and_1to1(self) -> None:
        base_lat, base_lon = 40.4168, -3.7038
        # 0.004 deg lat ~= 444.8 m (<= 500 m); 0.0047 deg lat ~= 522.6 m (> 500 m)
        projects = [
            # No elegibles -> SIEMPRE 0 aunque haya antena Movistar/Orange a 0 m
            {"id": "ubh-ly", "op": "lyntia", "empresa": "Lyntia", "lat": base_lat, "lon": base_lon},
            {"id": "ubh-av", "op": "avatel", "empresa": "Avatel", "lat": base_lat, "lon": base_lon},
            {"id": "ubh-ad", "op": "adamo", "empresa": "ADAMO", "lat": base_lat, "lon": base_lon},
            {"id": "ubh-gu", "op": "gurbtec", "empresa": "GURBTEC", "lat": base_lat, "lon": base_lon},
            {"id": "ubh-tr", "op": "tradia", "empresa": "Tradia ( Cellnex )", "lat": base_lat, "lon": base_lon},
            # Movistar a 444 m de macro 4G-only (B20 de 2016) -> SÍ enlaza (cualquier banda y año)
            {"id": "ubh-mv-in", "op": "movistar", "empresa": "Telefonica", "lat": base_lat + 0.004, "lon": base_lon},
            # Movistar a 522 m de la misma macro -> > 500 m, NO enlaza
            {"id": "ubh-mv-out", "op": "movistar", "empresa": "Telefonica", "lat": base_lat - 0.0047, "lon": base_lon},
            # Orange (Totem) en misma torre que Xfera (2004, B20) -> SÍ enlaza
            {"id": "ubh-or-totem", "op": "orange", "empresa": "Orange (Totem)", "lat": base_lat + 0.001, "lon": base_lon},
            # Segundo Orange más lejano (300 m) compitiendo por la única estación Xfera -> 1-a-1 deja éste en 0
            {"id": "ubh-or-far", "op": "orange", "empresa": "Orange", "lat": base_lat + 0.0027, "lon": base_lon},
        ]
        real_antenas = [
            {
                "id": "MOV-MACRO-4G-2016",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "prov": "TOLEDO",
                "lat": base_lat,
                "lon": base_lon,
                "concesiones": [{"ref": "TO-1600001", "freq": "811.00 - 821.00"}],
            },
            {
                "id": "XFERA-MACRO-2004",
                "op": "otros",
                "opRaw": "XFERA MÓVILES, S.A.U.",
                "prov": "TOLEDO",
                "lat": base_lat,
                "lon": base_lon,
                "concesiones": [{"ref": "TO-0400002", "freq": "801.00 - 811.00"}],
            },
        ]

        masks = bh.match_backhaul_declared_antennas_masks(projects, real_antenas)
        self.assertEqual(masks, [0, 0, 0, 0, 0, 1, 0, 1, 0])

        summary = bh.compute_backhaul_declared_summary(projects, masks)
        self.assertEqual(
            summary,
            {
                "eligibleTotal": 4,
                "declared": 2,
                "byOperator": {
                    "movistar": {"total": 2, "declared": 1},
                    "orange": {"total": 2, "declared": 1},
                },
            },
        )

    def test_cartel_5g_and_micro_exclusion_with_zero_meter_macro_rescue(self) -> None:
        lat, lon = 41.5000, -4.5000
        projects = [
            # Movistar junto a Cartel 5G B3 (0 m) y Cartel 5G B7 (10 m) -> excluidos; salta a macro G9 a 333 m
            {"id": "ubh-cartel", "op": "movistar", "empresa": "Telefonica", "lat": lat, "lon": lon},
            # Movistar junto a Micro concesiones=[] a 0 m -> excluida -> 0
            {"id": "ubh-empty-micro", "op": "movistar", "empresa": "Telefonica", "lat": lat + 0.1, "lon": lon},
            # Orange junto a Micro N78+B3 a 0 m de macro DIGI -> rescatada como macro -> 1
            {"id": "ubh-rescued", "op": "orange", "empresa": "Orange", "lat": lat + 0.2, "lon": lon},
            # Orange junto a Micro N78+B3 aislada (sin macro a 0 m) -> excluida -> 0
            {"id": "ubh-or-micro", "op": "orange", "empresa": "Orange", "lat": lat + 0.3, "lon": lon},
        ]
        real_antenas = [
            {
                "id": "MV-CARTEL-B3",
                "op": "movistar",
                "prov": "VALLADOLID",
                "lat": lat,
                "lon": lon,
                "concesiones": [
                    {"ref": "VA-2500001", "freq": "1805.10 - 1825.10"},
                    {"ref": "VA-2500002", "freq": "3460.00 - 3600.00"},
                ],
            },
            {
                "id": "MV-CARTEL-B7",
                "op": "movistar",
                "prov": "VALLADOLID",
                "lat": lat + 0.0001,
                "lon": lon,
                "concesiones": [
                    {"ref": "VA-2500003", "freq": "2620.00 - 2640.00"},
                    {"ref": "VA-2500004", "freq": "3460.00 - 3600.00"},
                ],
            },
            # G9 fuera de Madrid es macro -> debe ser elegida tras saltar los dos Carteles 5G
            {
                "id": "MV-MACRO-G9",
                "op": "movistar",
                "prov": "VALLADOLID",
                "lat": lat + 0.003,
                "lon": lon,
                "concesiones": [{"ref": "VA-0200005", "freq": "935.10 - 949.90"}],
            },
            {
                "id": "MV-EMPTY-MICRO",
                "op": "movistar",
                "prov": "VALLADOLID",
                "lat": lat + 0.1,
                "lon": lon,
                "concesiones": [],
            },
            {
                "id": "OR-RESCUED-BY-DIGI",
                "op": "orange",
                "prov": "VALLADOLID",
                "lat": lat + 0.2,
                "lon": lon,
                "concesiones": [
                    {"ref": "VA-2400010", "freq": "1825.10 - 1845.10"},
                    {"ref": "VA-2400011", "freq": "3600.00 - 3710.00"},
                ],
            },
            {
                "id": "DIGI-MACRO-0M",
                "op": "digi",
                "opRaw": "DS MOBILE NETWORKS, S.L.",
                "prov": "VALLADOLID",
                "lat": lat + 0.2,
                "lon": lon,
                "concesiones": [{"ref": "DG-2500001", "freq": "1805.00 - 1815.00"}],
            },
            {
                "id": "OR-ISOLATED-MICRO",
                "op": "orange",
                "prov": "VALLADOLID",
                "lat": lat + 0.3,
                "lon": lon,
                "concesiones": [
                    {"ref": "VA-2400020", "freq": "1825.10 - 1845.10"},
                    {"ref": "VA-2400021", "freq": "3600.00 - 3710.00"},
                ],
            },
        ]

        masks = bh.match_backhaul_declared_antennas_masks(projects, real_antenas)
        self.assertEqual(masks, [1, 0, 1, 0])

    def test_sync_cli_meta_update_and_fetch_antenas_integration(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            ant_path = root / "antenas.json"
            bh_path = root / "unico-backhaul.json"
            meta_path = root / "meta.json"
            summary_path = root / "scan-summary.json"

            ant_updated_at = "2026-12-25T16:00:00Z"
            ant_doc = {
                "schemaVersion": 2,
                "updatedAt": ant_updated_at,
                "sourceUrl": "https://geoportal.minetur.gob.es/VCTEL/vcne.do",
                "total": 2,
                "crawlStats": {"requestsCount": 1, "bandsPopulatedCount": 2},
                "operators": {
                    "movistar": {
                        "key": "movistar",
                        "name": "Movistar (Telefónica)",
                        "count": 1,
                        "legalEntities": ["TELEFONICA MOVILES ESPAÑA, S.A.U."],
                    },
                    "orange": {
                        "key": "orange",
                        "name": "Orange (MasOrange)",
                        "count": 1,
                        "legalEntities": ["ORANGE ESPAGNE, S.A.U."],
                    },
                    "vodafone": {"key": "vodafone", "name": "Vodafone España", "count": 0, "legalEntities": []},
                    "digi": {"key": "digi", "name": "DIGI Spain", "count": 0, "legalEntities": []},
                    "otros": {"key": "otros", "name": "Otros Operadores", "count": 0, "legalEntities": []},
                },
                "provinces": [
                    {"provincia": "CÁDIZ", "count": 1, "byOperator": {"movistar": 1}},
                    {"provincia": "HUESCA", "count": 1, "byOperator": {"orange": 1}},
                ],
                "antenas": [
                    {
                        "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - CA001",
                        "gid": "CA001",
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "lat": 36.656369,
                        "lon": -5.650391,
                        "dir": "CL TEST 1",
                        "mun": "ALGAR",
                        "prov": "CÁDIZ",
                        "concesiones": [{"ref": "CA-1600001", "freq": "811.00 - 821.00"}],
                    },
                    {
                        "id": "ORANGE ESPAGNE, S.A.U. - HU001",
                        "gid": "HU001",
                        "op": "orange",
                        "opRaw": "ORANGE ESPAGNE, S.A.U.",
                        "lat": 42.04267,
                        "lon": -0.58244,
                        "dir": "CL TEST 2",
                        "mun": "ALMUDÉVAR",
                        "prov": "HUESCA",
                        "concesiones": [{"ref": "HU-2200001", "freq": "758.00 - 768.00"}],
                    },
                ],
            }
            ant_path.write_text(json.dumps(ant_doc), encoding="utf-8")
            bh_path.write_text(json.dumps(_sample_backhaul_dataset()), encoding="utf-8")
            meta_path.write_text(
                json.dumps(
                    {
                        "schemaVersion": 1,
                        "generatedAt": "2026-12-21T00:00:00Z",
                        "antenas": {"total": 2, "updatedAt": ant_updated_at},
                        "novedades": {"latestScanCount": 0, "updatedAt": ""},
                        "eliminaciones": {"latestScanCount": 0, "updatedAt": ""},
                        "unico5g": {"total": 10, "declaredUpdatedAt": ant_updated_at},
                        "redesMuyRurales5g": {"total": 5, "declaredUpdatedAt": ant_updated_at},
                    }
                ),
                encoding="utf-8",
            )

            # 1) Con --skip-unico-backhaul-sync en fetch_antenas: NO toca unico-backhaul.json
            with mock.patch.object(fa.BandEnricher, "enrich_dataset", return_value=None):
                rc_skip = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--unico-backhaul-output",
                        str(bh_path),
                        "--skip-unico-backhaul-sync",
                        "--meta-output",
                        str(meta_path),
                        "--summary-output",
                        str(summary_path),
                        "--delay",
                        "0",
                    ]
                )
            self.assertEqual(rc_skip, 0)
            sum_skip = json.loads(summary_path.read_text(encoding="utf-8"))
            self.assertFalse(sum_skip["backhaulMasksChanged"])
            self.assertNotIn("declaredMasks", json.loads(bh_path.read_text(encoding="utf-8")))

            # 2) Sin --skip-unico-backhaul-sync: detecta cambio, sincroniza y actualiza meta.json
            with mock.patch.object(fa.BandEnricher, "enrich_dataset", return_value=None):
                rc_sync = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--unico-backhaul-output",
                        str(bh_path),
                        "--meta-output",
                        str(meta_path),
                        "--summary-output",
                        str(summary_path),
                        "--delay",
                        "0",
                    ]
                )
            self.assertEqual(rc_sync, 0)
            sum_sync = json.loads(summary_path.read_text(encoding="utf-8"))
            self.assertTrue(sum_sync["backhaulMasksChanged"])
            self.assertTrue(sum_sync["hasDataChanges"])
            bh_after = json.loads(bh_path.read_text(encoding="utf-8"))
            self.assertEqual(bh_after["declaredMasks"], [0, 1, 1])
            self.assertEqual(
                bh_after["declaredSummary"],
                {
                    "eligibleTotal": 2,
                    "declared": 2,
                    "byOperator": {
                        "movistar": {"total": 1, "declared": 1},
                        "orange": {"total": 1, "declared": 1},
                    },
                },
            )
            meta_after = json.loads(meta_path.read_text(encoding="utf-8"))
            self.assertEqual(
                meta_after["unicoBackhaul"],
                {"total": 3, "declaredUpdatedAt": bh_after["declaredUpdatedAt"]},
            )
            self.assertEqual(
                meta_after["redesMuyRurales5g"],
                {"total": 5, "declaredUpdatedAt": ant_updated_at},
            )

            # 3) Re-ejecución inmediata sin cambios: backhaulMasksChanged=False, hasDataChanges=False y bytes intactos
            bh_bytes_before = bh_path.read_bytes()
            with mock.patch.object(fa.BandEnricher, "enrich_dataset", return_value=None):
                rc_zero = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--unico-backhaul-output",
                        str(bh_path),
                        "--meta-output",
                        str(meta_path),
                        "--summary-output",
                        str(summary_path),
                        "--delay",
                        "0",
                    ]
                )
            self.assertEqual(rc_zero, 0)
            sum_zero = json.loads(summary_path.read_text(encoding="utf-8"))
            self.assertFalse(sum_zero["backhaulMasksChanged"])
            self.assertFalse(sum_zero["hasDataChanges"])
            self.assertEqual(bh_path.read_bytes(), bh_bytes_before)

            # 4) CLI build_unico_backhaul --sync-antenas actualiza e idempotenta generatedAt en meta.json
            meta_gen_before = json.loads(meta_path.read_text(encoding="utf-8"))["generatedAt"]
            bh.main(
                [
                    "--sync-antenas",
                    str(ant_path),
                    "--backhaul-file",
                    str(bh_path),
                    "--meta-output",
                    str(meta_path),
                ]
            )
            meta_cli = json.loads(meta_path.read_text(encoding="utf-8"))
            self.assertEqual(meta_cli["unicoBackhaul"]["total"], 3)
            self.assertEqual(meta_cli["redesMuyRurales5g"]["total"], 5)
            self.assertEqual(meta_cli["unico5g"]["total"], 10)
            self.assertIsInstance(meta_cli["generatedAt"], str)
            self.assertTrue(meta_cli["generatedAt"])
            # Segunda invocación sin cambios preserva generatedAt exactamente
            bh.main(
                [
                    "--sync-antenas",
                    str(ant_path),
                    "--backhaul-file",
                    str(bh_path),
                    "--meta-output",
                    str(meta_path),
                ]
            )
            self.assertEqual(
                json.loads(meta_path.read_text(encoding="utf-8"))["generatedAt"],
                meta_cli["generatedAt"],
            )
            self.assertTrue(meta_gen_before)

    def test_workflow_wires_unico_backhaul_sync_and_tests(self) -> None:
        wf_path = self.repo_root / ".github" / "workflows" / "update-and-deploy.yml"
        wf_text = wf_path.read_text(encoding="utf-8")
        self.assertIn("--unico-backhaul-output public/data/unico-backhaul.json", wf_text)
        self.assertRegex(
            wf_text,
            r"scripts/build_unico_backhaul\.py(?:[^\n]|\\\n)*--sync-antenas",
        )
        self.assertRegex(
            wf_text,
            r"git\s+checkout\s+--(?:[^\n]|\\\n)*public/data/unico-backhaul\.json",
        )
        self.assertRegex(
            wf_text,
            r"git\s+add\b(?:[^\n]|\\\n)*public/data/unico-backhaul\.json",
        )
        self.assertIn("scripts/test_build_unico_backhaul.py", wf_text)

    def test_public_unico_backhaul_json_and_meta_invariants(self) -> None:
        data_dir = self.repo_root / "public" / "data"
        bh_path = data_dir / "unico-backhaul.json"
        meta_path = data_dir / "meta.json"
        ant_path = data_dir / "antenas.json"
        if not (bh_path.exists() and meta_path.exists() and ant_path.exists()):
            self.skipTest("Datasets públicos no disponibles en disco")

        bh_doc = json.loads(bh_path.read_text(encoding="utf-8"))
        meta_raw = meta_path.read_bytes()
        meta_doc = json.loads(meta_raw.decode("utf-8"))
        ant_doc = json.loads(ant_path.read_text(encoding="utf-8"))

        self.assertLess(len(meta_raw), 1024)
        self.assertEqual(bh_doc["schemaVersion"], 1)
        self.assertEqual(bh_doc["program"], "UNICO 5G Backhaul")
        self.assertEqual(bh_doc["total"], 8156)
        self.assertEqual(len(bh_doc["antenas"]), 8156)
        self.assertEqual(len(bh_doc["declaredMasks"]), 8156)
        self.assertEqual(bh_doc["declaredUpdatedAt"], ant_doc["updatedAt"])
        self.assertEqual(
            meta_doc.get("unicoBackhaul"),
            {"total": 8156, "declaredUpdatedAt": ant_doc["updatedAt"]},
        )
        summary = bh_doc["declaredSummary"]
        self.assertEqual(summary["eligibleTotal"], 824)
        self.assertEqual(summary["byOperator"]["movistar"]["total"], 768)
        self.assertEqual(summary["byOperator"]["orange"]["total"], 56)
        self.assertEqual(summary["declared"], sum(bh_doc["declaredMasks"]))
        self.assertTrue(all(m in (0, 1) for m in bh_doc["declaredMasks"]))
        # Ninguna clave prohibida en los 8.156 registros
        forbidden = {"codigo_seteleco", "emplazamiento", "codigoEmplazamiento", "idPropietario"}
        for item in bh_doc["antenas"]:
            self.assertFalse(forbidden.intersection(item.keys()))
            if item["op"] not in ("movistar", "orange"):
                # Comprobación rápida vía índice secuencial ubh-k
                idx = int(item["id"].split("-")[1]) - 1
                self.assertEqual(bh_doc["declaredMasks"][idx], 0)


if __name__ == "__main__":
    unittest.main()
