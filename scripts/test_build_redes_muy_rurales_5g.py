import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock

from scripts import build_redes_muy_rurales_5g as br
from scripts import build_unico_5g as bu
from scripts import fetch_antenas as fa
from scripts.build_unico_5g import (
    BIT_N28,
    BIT_N28_PLUS,
    BIT_N78,
)


def _sample_rmr_dataset() -> dict:
    return {
        "schemaVersion": 1,
        "program": "5G Redes Muy Rurales",
        "updatedAt": "2026-12-03T19:00:00Z",
        "total": 2,
        "operators": {
            "movistar": {
                "key": "movistar",
                "label": "Telefonica",
                "total": 1,
                "entities": [
                    {"empresa": "Telefónica Móviles España, S.A.", "total": 1}
                ],
            },
            "orange": {
                "key": "orange",
                "label": "Orange",
                "total": 1,
                "entities": [{"empresa": "Orange Espagne, S.A.U.", "total": 1}],
            },
        },
        "antenas": [
            {
                "id": "rmr-1",
                "op": "movistar",
                "empresa": "Telefónica Móviles España, S.A.",
                "ccaa": "Principado de Asturias",
                "prov": "ASTURIAS",
                "mun": "Valdés",
                "lat": 43.535122,
                "lon": -6.533509,
            },
            {
                "id": "rmr-2",
                "op": "orange",
                "empresa": "Orange Espagne, S.A.U.",
                "ccaa": "Galicia",
                "prov": "LUGO",
                "mun": "O Vicedo",
                "lat": 43.710778,
                "lon": -7.644438,
            },
        ],
    }


class TestBuildRedesMuyRurales5g(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.repo_root = Path(__file__).resolve().parent.parent
        cls.ine_path = cls.repo_root / "scripts" / "ine_municipios.json"
        cls.excel_path = Path("/home/antigravity/5G_REDES_MUY_RURALES.xlsx")
        cls.ine_map = json.loads(cls.ine_path.read_text(encoding="utf-8"))
        cls.mun_index = br.build_ine_municipality_index(cls.ine_map)

    def test_territory_resolution_comma_articles_bilingual_and_no_feder(self) -> None:
        # Artículos pospuestos tras coma (tanto en consulta natural como en forma INE)
        self.assertEqual(
            br.resolve_rmr_municipality_territory("A Coruña", "GALICIA", self.mun_index),
            ("A CORUÑA", "Galicia"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory("Coruña, A", "GALICIA", self.mun_index),
            ("A CORUÑA", "Galicia"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory("O Vicedo", "GALICIA", self.mun_index),
            ("LUGO", "Galicia"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory("Vicedo, O", "GALICIA", self.mun_index),
            ("LUGO", "Galicia"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory("A Gudiña", "GALICIA", self.mun_index),
            ("OURENSE", "Galicia"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory("Gudiña, A", "GALICIA", self.mun_index),
            ("OURENSE", "Galicia"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory("A Baña", "GALICIA", self.mun_index),
            ("A CORUÑA", "Galicia"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory("Baña, A", "GALICIA", self.mun_index),
            ("A CORUÑA", "Galicia"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory(
                "O Barco de Valdeorras", "GALICIA", self.mun_index
            ),
            ("OURENSE", "Galicia"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory(
                "Barco de Valdeorras, O", "GALICIA", self.mun_index
            ),
            ("OURENSE", "Galicia"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory(
                "Las Palmas de Gran Canaria", "CANARIAS", self.mun_index
            ),
            ("LAS PALMAS", "Canarias"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory(
                "Palmas de Gran Canaria, Las", "CANARIAS", self.mun_index
            ),
            ("LAS PALMAS", "Canarias"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory(
                "La Aldea de San Nicolás", "CANARIAS", self.mun_index
            ),
            ("LAS PALMAS", "Canarias"),
        )
        # Bilingües con '/' y apóstrofos catalanes en NO FEDER
        self.assertEqual(
            br.resolve_rmr_municipality_territory("Alicante", "NO FEDER", self.mun_index),
            ("ALICANTE", "Comunidad Valenciana"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory("Alacant", "NO FEDER", self.mun_index),
            ("ALICANTE", "Comunidad Valenciana"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory(
                "L'Hospitalet de Llobregat", "NO FEDER", self.mun_index
            ),
            ("BARCELONA", "Cataluña"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory("La Ràpita", "NO FEDER", self.mun_index),
            ("TARRAGONA", "Cataluña"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory("Santanyí", "NO FEDER", self.mun_index),
            ("ILLES BALEARS", "Illes Balears"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory("Antzuola", "NO FEDER", self.mun_index),
            ("GIPUZKOA", "País Vasco"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory("Valderredible", "NO FEDER", self.mun_index),
            ("CANTABRIA", "Cantabria"),
        )
        self.assertEqual(
            br.resolve_rmr_municipality_territory("Beas", "NO FEDER", self.mun_index),
            ("HUELVA", "Andalucía"),
        )
        # Desambiguación por ámbito: "Valverde" existe en Canarias (El Hierro) y NO FEDER
        self.assertEqual(
            br.resolve_rmr_municipality_territory("Valverde", "CANARIAS", self.mun_index),
            ("SANTA CRUZ DE TENERIFE", "Canarias"),
        )
        # Errores claros en ámbito desconocido o municipio inexistente
        with self.assertRaises(ValueError):
            br.resolve_rmr_municipality_territory("Valdés", "AMBITO_INEXISTENTE", self.mun_index)
        with self.assertRaises(ValueError):
            br.resolve_rmr_municipality_territory("MunicipioInventadoXYZ", "GALICIA", self.mun_index)
        # Municipio ambiguo dentro del mismo ámbito debe lanzar ValueError
        synthetic_index = br.build_ine_municipality_index(
            {"08901": "Duplicado", "17901": "Duplicado"}
        )
        with self.assertRaises(ValueError):
            br.resolve_rmr_municipality_territory("Duplicado", "NO FEDER", synthetic_index)

    def test_excel_parsing_and_129_territory_resolution(self) -> None:
        if not self.excel_path.exists():
            self.skipTest("Excel oficial 5G_REDES_MUY_RURALES.xlsx no disponible en disco")

        ds = br.build_redes_muy_rurales_5g_dataset(
            self.excel_path,
            self.ine_path,
            updated_at="2026-12-03T19:00:00Z",
        )
        self.assertEqual(ds["schemaVersion"], 1)
        self.assertEqual(ds["program"], "5G Redes Muy Rurales")
        self.assertEqual(ds["total"], 129)
        self.assertEqual(len(ds["antenas"]), 129)
        self.assertEqual(list(ds["operators"].keys()), ["movistar", "orange"])
        self.assertEqual(ds["operators"]["movistar"]["total"], 47)
        self.assertEqual(ds["operators"]["orange"]["total"], 82)
        self.assertEqual(
            ds["operators"]["movistar"]["entities"],
            [{"empresa": "Telefónica Móviles España, S.A.", "total": 47}],
        )
        self.assertEqual(
            ds["operators"]["orange"]["entities"],
            [{"empresa": "Orange Espagne, S.A.U.", "total": 82}],
        )

        # Esquema estricto por registro, IDs secuenciales rmr-1..rmr-129 y orden determinista
        expected_keys = {"id", "op", "empresa", "ccaa", "prov", "mun", "lat", "lon"}
        prev_sort_key: tuple[str, str, str, int] | None = None
        for idx, rec in enumerate(ds["antenas"], start=1):
            self.assertEqual(set(rec.keys()), expected_keys)
            self.assertEqual(rec["id"], f"rmr-{idx}")
            self.assertNotIn("fase", rec)
            self.assertNotIn("emplazamiento", rec)
            self.assertNotIn("idPropietario", rec)
            self.assertIn(rec["prov"], bu.CANONICAL_PROVINCE_TO_CCAA)
            self.assertEqual(bu.CANONICAL_PROVINCE_TO_CCAA[rec["prov"]], rec["ccaa"])
            # Verificar orden correcto de lat/lon (columna C=LATITUD, D=LONGITUD)
            self.assertTrue(27.0 <= rec["lat"] <= 44.5, msg=rec)
            self.assertTrue(-19.5 <= rec["lon"] <= 5.5, msg=rec)
            sort_key = (
                bu.strip_accents_sort_key(rec["ccaa"]),
                bu.strip_accents_sort_key(rec["prov"]),
                bu.strip_accents_sort_key(rec["mun"]),
                br.RMR_OPERATOR_ORDER.index(rec["op"]),
            )
            if prev_sort_key is not None:
                self.assertGreaterEqual(sort_key, prev_sort_key)
            prev_sort_key = sort_key

        # Verificar que NO FEDER resolvió múltiples CCAA no FEDER correctamente
        ccaas = {rec["ccaa"] for rec in ds["antenas"]}
        for expected_ccaa in (
            "Andalucía",
            "Aragón",
            "Canarias",
            "Cantabria",
            "Castilla-La Mancha",
            "Castilla y León",
            "Cataluña",
            "Comunidad de Madrid",
            "Comunidad Valenciana",
            "Extremadura",
            "Galicia",
            "Illes Balears",
            "País Vasco",
            "Principado de Asturias",
            "Región de Murcia",
        ):
            self.assertIn(expected_ccaa, ccaas)

    def test_1_to_1_matching_unico_same_op_exclusion_and_cross_op_independence(self) -> None:
        base_lat, base_lon = 37.381205, -6.841509
        # Estación real 0 (Movistar N78+N28) a 1m del sitio UNICO y 450m del sitio RMR
        # Estación real 1 (Movistar N28) a 900m del sitio RMR (respaldo disponible)
        # Estación real 2 (Orange N78+N28) en la misma torre que estación 0 (compartida)
        real_antenas = [
            {
                "id": "MOV-2101132",
                "op": "movistar",
                "lat": base_lat,
                "lon": base_lon,
                "concesiones": [
                    {"ref": "HH-2600001", "freq": "778.00 - 788.00"},
                    {"ref": "HH-2600002", "freq": "3460.00 - 3600.00"},
                ],
            },
            {
                "id": "MOV-BACKUP-N28",
                "op": "movistar",
                "lat": base_lat + 0.008,  # ~890m
                "lon": base_lon,
                "concesiones": [{"ref": "HH-2600003", "freq": "778.00 - 788.00"}],
            },
            {
                "id": "ORA-SHARED-TOWER",
                "op": "orange",
                "lat": base_lat,
                "lon": base_lon,
                "concesiones": [
                    {"ref": "HH-2600004", "freq": "768.00 - 778.00"},
                    {"ref": "HH-2600005", "freq": "3600.00 - 3710.00"},
                ],
            },
        ]
        unico_antenas = [
            {"id": "u5g-1", "op": "movistar", "lat": base_lat, "lon": base_lon}
        ]
        rmr_antenas = [
            {"id": "rmr-1", "op": "movistar", "lat": base_lat + 0.004, "lon": base_lon},
            {"id": "rmr-2", "op": "orange", "lat": base_lat + 0.004, "lon": base_lon},
        ]

        # Sin exclusión UNICO: rmr-1 (movistar) captaría MOV-2101132 (N78+N28)
        masks_no_excl = br.match_rmr_declared_antennas_masks(rmr_antenas, real_antenas)
        self.assertEqual(masks_no_excl, [BIT_N78 | BIT_N28, BIT_N78 | BIT_N28])

        # Con exclusión UNICO (vía unico_antenas):
        # - MOV-2101132 está reclamada por UNICO Movistar -> rmr-1 salta a MOV-BACKUP-N28 (solo N28)
        # - ORA-SHARED-TOWER NO está bloqueada porque UNICO solo reclamó Movistar -> rmr-2 sí declara N78|N28
        masks_with_unico = br.match_rmr_declared_antennas_masks(
            rmr_antenas, real_antenas, unico_antenas=unico_antenas
        )
        self.assertEqual(masks_with_unico, [BIT_N28, BIT_N78 | BIT_N28])

        # Si NO existe respaldo para Movistar, rmr-1 queda en 0 mientras Orange sigue declarada
        masks_no_backup = br.match_rmr_declared_antennas_masks(
            rmr_antenas,
            [real_antenas[0], real_antenas[2]],
            unico_dataset={"antenas": unico_antenas},
        )
        self.assertEqual(masks_no_backup, [0, BIT_N78 | BIT_N28])

        # Exclusión directa por excluded_station_indices_by_op / excluded_antenna_ids_by_op
        # (incluso con el mismo id textual en distinto operador, solo excluye al operador indicado)
        same_id_real = [
            {
                "id": "SHARED-ID-1",
                "op": "movistar",
                "lat": base_lat,
                "lon": base_lon,
                "concesiones": [
                    {"ref": "HH-1600001", "freq": "801.00 - 811.00"},
                    {"ref": "HH-2600001", "freq": "3460.00 - 3600.00"},
                ],
            },
            {
                "id": "SHARED-ID-1",
                "op": "orange",
                "lat": base_lat,
                "lon": base_lon,
                "concesiones": [
                    {"ref": "HH-1600002", "freq": "801.00 - 811.00"},
                    {"ref": "HH-2600002", "freq": "3600.00 - 3710.00"},
                ],
            },
        ]
        masks_id_excl = br.match_rmr_declared_antennas_masks(
            rmr_antenas,
            same_id_real,
            excluded_antenna_ids_by_op={"movistar": {"SHARED-ID-1"}},
        )
        self.assertEqual(masks_id_excl, [0, BIT_N78])

        # Emparejamiento 1-a-1 dentro de RMR: dos sitios RMR del mismo operador junto a 1 sola antena
        two_rmr_same_op = [
            {"id": "rmr-far", "op": "movistar", "lat": base_lat + 0.005, "lon": base_lon},
            {"id": "rmr-near", "op": "movistar", "lat": base_lat + 0.001, "lon": base_lon},
        ]
        masks_1to1 = br.match_rmr_declared_antennas_masks(
            two_rmr_same_op, [real_antenas[0]]
        )
        self.assertEqual(masks_1to1, [0, BIT_N78 | BIT_N28])

    def test_cartel_5g_exclusion_and_band_priority(self) -> None:
        lat, lon = 40.4168, -3.7038
        # Cartel 5G de Movistar (exclusivamente N78+B3 o N78+B7) a 10m -> DEBE excluirse
        # Estación real Movistar N28 a 700m -> DEBE ser seleccionada al saltar el Cartel 5G
        real_cartel_scene = [
            {
                "id": "CARTEL-B3",
                "op": "movistar",
                "lat": lat + 0.0001,
                "lon": lon,
                "concesiones": [
                    {"ref": "MM-2600001", "freq": "1805.10 - 1825.10"},
                    {"ref": "MM-2600002", "freq": "3460.00 - 3600.00"},
                ],
            },
            {
                "id": "CARTEL-B7",
                "op": "movistar",
                "lat": lat + 0.0002,
                "lon": lon,
                "concesiones": [
                    {"ref": "MM-2600003", "freq": "2620.00 - 2640.00"},
                    {"ref": "MM-2600004", "freq": "3460.00 - 3600.00"},
                ],
            },
            {
                "id": "REAL-N28",
                "op": "movistar",
                "lat": lat + 0.006,
                "lon": lon,
                "concesiones": [{"ref": "MM-2600005", "freq": "778.00 - 788.00"}],
            },
            # Orange N78+B3 NO es Cartel 5G pero SÍ es Micro -> también excluida de RMR 5G
            {
                "id": "ORANGE-N78-B3",
                "op": "orange",
                "lat": lat + 0.0001,
                "lon": lon,
                "concesiones": [
                    {"ref": "MM-2600006", "freq": "1825.10 - 1845.10"},
                    {"ref": "MM-2600007", "freq": "3600.00 - 3710.00"},
                ],
            },
            # Orange N78+B3+B20 (macro) a ~556 m -> SÍ es seleccionada tras saltar la Micro
            {
                "id": "ORANGE-MACRO-N78-B3-B20",
                "op": "orange",
                "lat": lat + 0.005,
                "lon": lon,
                "concesiones": [
                    {"ref": "MM-1600008", "freq": "801.00 - 811.00"},
                    {"ref": "MM-2600009", "freq": "1825.10 - 1845.10"},
                    {"ref": "MM-2600010", "freq": "3600.00 - 3710.00"},
                ],
            },
        ]
        rmr = [
            {"id": "rmr-m", "op": "movistar", "lat": lat, "lon": lon},
            {"id": "rmr-o", "op": "orange", "lat": lat, "lon": lon},
        ]
        self.assertEqual(
            br.match_rmr_declared_antennas_masks(rmr, real_cartel_scene),
            [BIT_N28, BIT_N78],
        )
        # Sin macro Orange disponible, la Micro ORANGE-N78-B3 por sí sola devuelve 0
        self.assertEqual(
            br.match_rmr_declared_antennas_masks(rmr, real_cartel_scene[:-1]),
            [BIT_N28, 0],
        )

        # Prioridad de banda: macro N78 o N28+ a 900m gana frente a solo N28 a 50m
        for pref_name, pref_concs, pref_bit in (
            (
                "N78",
                [
                    {"ref": "MM-1600000", "freq": "801.00 - 811.00"},
                    {"ref": "MM-2600002", "freq": "3460.00 - 3600.00"},
                ],
                BIT_N78,
            ),
            ("N28+", [{"ref": "MM-2600002", "freq": "758.00 - 788.00"}], BIT_N28_PLUS),
        ):
            with self.subTest(preferred=pref_name):
                real_prio = [
                    {
                        "id": "NEAR-N28",
                        "op": "movistar",
                        "lat": lat + 0.0004,
                        "lon": lon,
                        "concesiones": [{"ref": "MM-2600001", "freq": "778.00 - 788.00"}],
                    },
                    {
                        "id": f"FAR-{pref_name}",
                        "op": "movistar",
                        "lat": lat + 0.008,
                        "lon": lon,
                        "concesiones": pref_concs,
                    },
                ]
                masks = br.match_rmr_declared_antennas_masks(
                    [{"id": "rmr-1", "op": "movistar", "lat": lat, "lon": lon}],
                    real_prio,
                )
                self.assertEqual(masks, [pref_bit])

    def test_micro_stations_excluded_from_rmr_for_movistar_and_orange(self) -> None:
        lat, lon = 42.1000, -5.2000
        rmr = [
            {"id": "rmr-mv-only-micro", "op": "movistar", "lat": lat, "lon": lon},
            {"id": "rmr-mv-fallback", "op": "movistar", "lat": lat + 0.1, "lon": lon},
            {"id": "rmr-or-only-micro", "op": "orange", "lat": lat + 0.2, "lon": lon},
            {"id": "rmr-or-fallback", "op": "orange", "lat": lat + 0.3, "lon": lon},
        ]
        real = [
            # Movistar Micro N78 + B3 + 1910-1915 MHz (no Cartel 5G, sí Micro) -> excluida
            {
                "id": "MV-MICRO-1900",
                "op": "movistar",
                "lat": lat,
                "lon": lon,
                "concesiones": [
                    {"ref": "MM-2600001", "freq": "1805.10 - 1825.10"},
                    {"ref": "MM-2600002", "freq": "1910.00 - 1915.00"},
                    {"ref": "MM-2600003", "freq": "3460.00 - 3600.00"},
                ],
            },
            # Movistar Micro N78+B7+B3 a 0 m + macro N28 a ~556 m -> salta la Micro y declara N28
            {
                "id": "MV-MICRO-3B",
                "op": "movistar",
                "lat": lat + 0.1,
                "lon": lon,
                "concesiones": [
                    {"ref": "MM-2600004", "freq": "1805.10 - 1825.10"},
                    {"ref": "MM-2600005", "freq": "2620.00 - 2640.00"},
                    {"ref": "MM-2600006", "freq": "3460.00 - 3600.00"},
                ],
            },
            {
                "id": "MV-MACRO-FB",
                "op": "movistar",
                "lat": lat + 0.105,
                "lon": lon,
                "concesiones": [{"ref": "MM-2600007", "freq": "778.00 - 788.00"}],
            },
            # Orange Micro N78 sola a 0 m -> excluida
            {
                "id": "OR-MICRO-N78",
                "op": "orange",
                "lat": lat + 0.2,
                "lon": lon,
                "concesiones": [{"ref": "MM-2600008", "freq": "3600.00 - 3710.00"}],
            },
            # Orange Micro N78+B7 a 0 m + macro N28+ a ~556 m -> salta la Micro y declara N28+
            {
                "id": "OR-MICRO-N78-B7",
                "op": "orange",
                "lat": lat + 0.3,
                "lon": lon,
                "concesiones": [
                    {"ref": "MM-2600009", "freq": "2620.00 - 2640.00"},
                    {"ref": "MM-2600010", "freq": "3600.00 - 3710.00"},
                ],
            },
            {
                "id": "OR-MACRO-FB",
                "op": "orange",
                "lat": lat + 0.305,
                "lon": lon,
                "concesiones": [{"ref": "MM-2600011", "freq": "758.00 - 788.00"}],
            },
        ]
        self.assertEqual(
            br.match_rmr_declared_antennas_masks(rmr, real),
            [0, BIT_N28, 0, BIT_N28_PLUS],
        )

    def test_real_public_datasets_matching_and_2101132_exclusion(self) -> None:
        data_dir = self.repo_root / "public" / "data"
        rmr_path = data_dir / "redes-muy-rurales-5g.json"
        antenas_path = data_dir / "antenas.json"
        unico_path = data_dir / "unico-5g.json"
        if not (rmr_path.exists() and antenas_path.exists() and unico_path.exists()):
            self.skipTest("Datasets públicos no disponibles en disco")

        rmr_doc = json.loads(rmr_path.read_text(encoding="utf-8"))
        antenas_doc = json.loads(antenas_path.read_text(encoding="utf-8"))
        unico_doc = json.loads(unico_path.read_text(encoding="utf-8"))

        self.assertEqual(rmr_doc["total"], 129)
        self.assertEqual(len(rmr_doc["antenas"]), 129)
        self.assertEqual(len(rmr_doc["declaredMasks"]), 129)
        self.assertEqual(rmr_doc["declaredUpdatedAt"], antenas_doc["updatedAt"])

        # Verificar que #2101132 fue reclamada por UNICO Movistar
        u_masks, u_claimed_idx, u_claimed_ids = bu.match_unico_declared_antennas_detailed(
            unico_doc["antenas"], antenas_doc["antenas"]
        )
        self.assertEqual(u_masks, unico_doc["declaredMasks"])
        self.assertTrue(
            any("2101132" in aid for aid in u_claimed_ids["movistar"]),
            msg="La estación #2101132 debe constar como reclamada por UNICO Movistar",
        )

        # Sin exclusión UNICO nunca puede declarar menos sitios que con exclusión UNICO
        masks_without_excl = br.match_rmr_declared_antennas_masks(
            rmr_doc["antenas"], antenas_doc["antenas"]
        )
        declared_without_excl = sum(1 for m in masks_without_excl if m != 0)

        # Con exclusión UNICO debe coincidir bit a bit con el JSON persistido y su resumen
        masks_with_excl = br.match_rmr_declared_antennas_masks(
            rmr_doc["antenas"],
            antenas_doc["antenas"],
            excluded_station_indices_by_op=u_claimed_idx,
            excluded_antenna_ids_by_op=u_claimed_ids,
        )
        self.assertEqual(masks_with_excl, rmr_doc["declaredMasks"])
        expected_summary = br.compute_rmr_declared_summary(
            rmr_doc["antenas"], masks_with_excl
        )
        self.assertEqual(rmr_doc["declaredSummary"], expected_summary)

        declared_with_excl = sum(1 for m in masks_with_excl if m != 0)
        self.assertGreaterEqual(declared_with_excl, 0)
        self.assertLessEqual(declared_with_excl, 129)
        self.assertGreater(
            declared_without_excl,
            declared_with_excl,
            msg="La exclusión de antenas reclamadas por UNICO (#2101132) debe reducir colisiones RMR",
        )
        self.assertEqual(rmr_doc["declaredSummary"]["total"], 129)
        self.assertEqual(rmr_doc["declaredSummary"]["declared"], declared_with_excl)
        self.assertEqual(rmr_doc["declaredSummary"]["byBand"]["all"], declared_with_excl)
        self.assertEqual(rmr_doc["declaredSummary"]["byOperator"]["movistar"]["total"], 47)
        self.assertEqual(rmr_doc["declaredSummary"]["byOperator"]["orange"]["total"], 82)
        self.assertEqual(
            rmr_doc["declaredSummary"]["byOperator"]["movistar"]["declared"]
            + rmr_doc["declaredSummary"]["byOperator"]["orange"]["declared"],
            declared_with_excl,
        )

    def test_meta_update_idempotency_and_unico_preservation(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            meta_path = tmp / "meta.json"
            rmr_path = tmp / "redes-muy-rurales-5g.json"
            ant_path = tmp / "antenas.json"
            unico_path = tmp / "unico-5g.json"

            ant_doc = {
                "updatedAt": "2026-12-03T10:00:00Z",
                "total": 2,
                "antenas": [
                    {
                        "id": "MOV-1",
                        "op": "movistar",
                        "lat": 43.535122,
                        "lon": -6.533509,
                        "concesiones": [
                            {"ref": "OO-1600000", "freq": "801.00 - 811.00"},
                            {"ref": "OO-2600001", "freq": "3460.00 - 3600.00"},
                        ],
                    },
                    {
                        "id": "ORA-1",
                        "op": "orange",
                        "lat": 43.710778,
                        "lon": -7.644438,
                        "concesiones": [{"ref": "LU-2600002", "freq": "768.00 - 778.00"}],
                    },
                ],
            }
            unico_doc = {
                "schemaVersion": 1,
                "total": 1,
                "declaredUpdatedAt": "2026-12-03T10:00:00Z",
                "declaredMasks": [BIT_N78],
                "antenas": [
                    {"id": "u5g-1", "op": "movistar", "lat": 43.535122, "lon": -6.533509}
                ],
            }
            rmr_seed = _sample_rmr_dataset()
            ant_path.write_text(json.dumps(ant_doc), encoding="utf-8")
            unico_path.write_text(json.dumps(unico_doc), encoding="utf-8")
            rmr_path.write_text(json.dumps(rmr_seed), encoding="utf-8")

            # 1) compute_rmr_declarations_changed detecta que faltan declaredMasks
            self.assertTrue(
                br.compute_rmr_declarations_changed(rmr_path, ant_doc, unico_source=unico_path)
            )
            # 2) CLI --sync-antenas sincroniza excluyendo MOV-1 (reclamado por UNICO) -> solo Orange declara
            br.main(
                [
                    "--sync-antenas",
                    str(ant_path),
                    "--rmr-file",
                    str(rmr_path),
                    "--unico-file",
                    str(unico_path),
                    "--meta-file",
                    str(meta_path),
                ]
            )
            synced = json.loads(rmr_path.read_text(encoding="utf-8"))
            self.assertEqual(synced["declaredMasks"], [0, BIT_N28])
            self.assertEqual(synced["declaredUpdatedAt"], "2026-12-03T10:00:00Z")
            self.assertFalse(
                br.compute_rmr_declarations_changed(
                    rmr_path,
                    ant_doc,
                    unico_source=unico_path,
                    prior_updated_at="2026-12-03T10:00:00Z",
                )
            )

            # 3) meta.json contiene redesMuyRurales5g y es idempotente
            meta_1 = json.loads(meta_path.read_text(encoding="utf-8"))
            self.assertEqual(
                meta_1["redesMuyRurales5g"],
                {"total": 2, "declaredUpdatedAt": "2026-12-03T10:00:00Z"},
            )
            meta_2 = br.update_dataset_meta_rmr(meta_path, synced, ant_doc)
            self.assertEqual(meta_2, meta_1)

            # 4) build_unico_5g.update_dataset_meta_unico preserva redesMuyRurales5g intacto
            meta_after_unico = bu.update_dataset_meta_unico(meta_path, unico_doc, ant_doc)
            self.assertEqual(meta_after_unico["redesMuyRurales5g"], meta_1["redesMuyRurales5g"])
            self.assertEqual(meta_after_unico["unico5g"], {"total": 1, "declaredUpdatedAt": "2026-12-03T10:00:00Z"})

            # Idempotencia de update_dataset_meta_unico con redesMuyRurales5g presente
            meta_after_unico_2 = bu.update_dataset_meta_unico(meta_path, unico_doc, ant_doc)
            self.assertEqual(meta_after_unico_2, meta_after_unico)

            # 5) fetch_antenas --build-meta incluye redesMuyRurales5g cuando el archivo existe
            rc = fa.main(
                [
                    "--build-meta",
                    "--output",
                    str(ant_path),
                    "--unico-output",
                    str(unico_path),
                    "--redes-muy-rurales-output",
                    str(rmr_path),
                    "--meta-output",
                    str(meta_path),
                ]
            )
            self.assertEqual(rc, 0)
            meta_from_fa = json.loads(meta_path.read_text(encoding="utf-8"))
            self.assertEqual(
                meta_from_fa["redesMuyRurales5g"],
                {"total": 2, "declaredUpdatedAt": "2026-12-03T10:00:00Z"},
            )

    def test_fetch_antenas_syncs_rmr_after_unico_and_respects_skip_flag(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            ant_path = tmp / "antenas.json"
            unico_path = tmp / "unico-5g.json"
            rmr_path = tmp / "redes-muy-rurales-5g.json"
            meta_path = tmp / "meta.json"
            summary_path = tmp / "scan-summary.json"

            ant_seed = {
                "schemaVersion": 2,
                "updatedAt": "2026-12-03T12:00:00Z",
                "sourceUrl": fa.PORTAL_SOURCE_URL,
                "total": 2,
                "crawlStats": {"requestsCount": 1, "bandsPopulatedCount": 2},
                "operators": {},
                "provinces": [],
                "antenas": [
                    {
                        "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 1001",
                        "gid": "1001",
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "lat": 43.535122,
                        "lon": -6.533509,
                        "dir": "CL TEST 1",
                        "mun": "VALDES",
                        "prov": "ASTURIAS",
                        "concesiones": [
                            {"ref": "OO-1600000", "freq": "801.00 - 811.00"},
                            {"ref": "OO-2600001", "freq": "3460.00 - 3600.00"},
                        ],
                    },
                    {
                        "id": "ORANGE ESPAGNE, S.A.U. - 2002",
                        "gid": "2002",
                        "op": "orange",
                        "opRaw": "ORANGE ESPAGNE, S.A.U.",
                        "lat": 43.710778,
                        "lon": -7.644438,
                        "dir": "CL TEST 2",
                        "mun": "VICEDO (O)",
                        "prov": "LUGO",
                        "concesiones": [{"ref": "LU-2600002", "freq": "768.00 - 778.00"}],
                    },
                ],
            }
            unico_seed = {
                "schemaVersion": 1,
                "program": "UNICO 5G Redes Activas",
                "updatedAt": "2026-11-24T18:07:06Z",
                "total": 1,
                "declaredUpdatedAt": "2026-12-03T12:00:00Z",
                "declaredSummary": bu.compute_declared_summary(
                    [{"id": "u5g-1", "op": "movistar", "lat": 43.535122, "lon": -6.533509}],
                    [BIT_N78],
                ),
                "declaredMasks": [BIT_N78],
                "antenas": [
                    {"id": "u5g-1", "op": "movistar", "lat": 43.535122, "lon": -6.533509}
                ],
            }
            rmr_seed = _sample_rmr_dataset()
            ant_path.write_text(json.dumps(ant_seed), encoding="utf-8")
            unico_path.write_text(json.dumps(unico_seed), encoding="utf-8")
            rmr_path.write_text(json.dumps(rmr_seed), encoding="utf-8")

            # 1) Con --skip-redes-muy-rurales-sync, NO detecta rmrMasksChanged ni toca rmr_path
            with mock.patch.object(fa.BandEnricher, "enrich_dataset", return_value=None):
                rc_skip = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--unico-output",
                        str(unico_path),
                        "--redes-muy-rurales-output",
                        str(rmr_path),
                        "--skip-redes-muy-rurales-sync",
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
            self.assertFalse(sum_skip["rmrMasksChanged"])
            self.assertNotIn("declaredMasks", json.loads(rmr_path.read_text(encoding="utf-8")))

            # 2) Sin --skip-redes-muy-rurales-sync, detecta rmrMasksChanged=True, dispara hasDataChanges=True y sincroniza RMR excluyendo UNICO
            with mock.patch.object(fa.BandEnricher, "enrich_dataset", return_value=None):
                rc_sync = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--unico-output",
                        str(unico_path),
                        "--redes-muy-rurales-output",
                        str(rmr_path),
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
            self.assertTrue(sum_sync["rmrMasksChanged"])
            self.assertTrue(sum_sync["hasDataChanges"])
            rmr_after = json.loads(rmr_path.read_text(encoding="utf-8"))
            self.assertEqual(rmr_after["declaredMasks"], [0, BIT_N28])
            meta_after = json.loads(meta_path.read_text(encoding="utf-8"))
            self.assertEqual(
                meta_after["redesMuyRurales5g"],
                {"total": 2, "declaredUpdatedAt": rmr_after["declaredUpdatedAt"]},
            )

            # 3) Re-ejecución inmediata sin cambios: rmrMasksChanged=False, hasDataChanges=False y bytes intactos
            rmr_bytes_before = rmr_path.read_bytes()
            with mock.patch.object(fa.BandEnricher, "enrich_dataset", return_value=None):
                rc_zero = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--unico-output",
                        str(unico_path),
                        "--redes-muy-rurales-output",
                        str(rmr_path),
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
            self.assertFalse(sum_zero["rmrMasksChanged"])
            self.assertFalse(sum_zero["hasDataChanges"])
            self.assertEqual(rmr_path.read_bytes(), rmr_bytes_before)

    def test_rmr_5g_declaration_year_2026_2029_eligibility_option2(self) -> None:
        self.assertEqual(br.RMR_ELIGIBLE_5G_MIN_YEAR, 2026)
        self.assertEqual(br.RMR_ELIGIBLE_5G_MAX_YEAR, 2029)

        rmr = [
            {"id": "rmr-2025", "op": "movistar", "lat": 43.00, "lon": -6.0},
            {"id": "rmr-2026", "op": "movistar", "lat": 43.10, "lon": -6.0},
            {"id": "rmr-2029", "op": "orange", "lat": 43.20, "lon": -6.0},
            {"id": "rmr-2030", "op": "orange", "lat": 43.30, "lon": -6.0},
            {"id": "rmr-opt2-mix", "op": "movistar", "lat": 43.40, "lon": -6.0},
            {"id": "rmr-4g27-5g25", "op": "orange", "lat": 43.50, "lon": -6.0},
            {"id": "rmr-overlap-2026-vs-2027", "op": "movistar", "lat": 43.60, "lon": -6.0},
        ]
        real = [
            # 2025 -> excluida para RMR (2026-2029)
            {
                "id": "MV-2025",
                "op": "movistar",
                "lat": 43.00,
                "lon": -6.0,
                "concesiones": [{"ref": "OO-2500001", "freq": "778.00 - 788.00"}],
            },
            # 2026 -> elegible (límite inferior inclusive)
            {
                "id": "MV-2026",
                "op": "movistar",
                "lat": 43.10,
                "lon": -6.0,
                "concesiones": [{"ref": "OO-2600001", "freq": "778.00 - 788.00"}],
            },
            # 2029 -> elegible (límite superior inclusive)
            {
                "id": "OR-2029",
                "op": "orange",
                "lat": 43.20,
                "lon": -6.0,
                "concesiones": [
                    {"ref": "LU-1600001", "freq": "801.00 - 811.00"},
                    {"ref": "LU-2900001", "freq": "3600.00 - 3710.00"},
                ],
            },
            # 2030 -> excluida (fuera de 2026-2029)
            {
                "id": "OR-2030",
                "op": "orange",
                "lat": 43.30,
                "lon": -6.0,
                "concesiones": [
                    {"ref": "LU-1600002", "freq": "801.00 - 811.00"},
                    {"ref": "LU-3000001", "freq": "3600.00 - 3710.00"},
                ],
            },
            # Opción 2: N28 de 2022 + N78 de 2026 -> elegible y conserva N78 | N28
            {
                "id": "MV-MIX-22-26",
                "op": "movistar",
                "lat": 43.40,
                "lon": -6.0,
                "concesiones": [
                    {"ref": "OO-2200010", "freq": "778.00 - 788.00"},
                    {"ref": "OO-2600010", "freq": "3460.00 - 3600.00"},
                ],
            },
            # 4G (B20) de 2027 NO habilita una N28 de 2025
            {
                "id": "OR-4G27-5G25",
                "op": "orange",
                "lat": 43.50,
                "lon": -6.0,
                "concesiones": [
                    {"ref": "LU-2700020", "freq": "801.00 - 811.00"},
                    {"ref": "LU-2500021", "freq": "768.00 - 778.00"},
                ],
            },
            # Solapamiento 2026 vs 2027: UNICO reclama MV-OV-2026 (2026) y NO reclama MV-OV-2027 (2027),
            # por lo que RMR salta MV-OV-2026 y declara con MV-OV-2027 (~556 m).
            {
                "id": "MV-OV-2026",
                "op": "movistar",
                "lat": 43.60,
                "lon": -6.0,
                "concesiones": [
                    {"ref": "OO-1600030", "freq": "801.00 - 811.00"},
                    {"ref": "OO-2600030", "freq": "3460.00 - 3600.00"},
                ],
            },
            {
                "id": "MV-OV-2027",
                "op": "movistar",
                "lat": 43.605,
                "lon": -6.0,
                "concesiones": [{"ref": "OO-2700031", "freq": "758.00 - 788.00"}],
            },
        ]
        unico = [
            {"id": "u-ov", "op": "movistar", "lat": 43.60, "lon": -6.0},
            {"id": "u-ov-2", "op": "movistar", "lat": 43.605, "lon": -6.0},
        ]
        # UNICO reclama solo MV-OV-2026 (2026) y rechaza MV-OV-2027 (2027 > 2026)
        self.assertEqual(
            bu.match_unico_declared_antennas_masks(unico, real),
            [BIT_N78, 0],
        )
        # RMR excluye MV-OV-2026 (reclamada por UNICO) y usa MV-OV-2027 (2027 in 2026-2029)
        self.assertEqual(
            br.match_rmr_declared_antennas_masks(rmr, real, unico_antenas=unico),
            [0, BIT_N28, BIT_N78, 0, BIT_N78 | BIT_N28, 0, BIT_N28_PLUS],
        )

    def test_micro_at_exact_zero_meters_from_macro_eligible_for_rmr(self) -> None:
        lat, lon = 42.5000, -4.5000
        rmr = [
            {"id": "rmr-or-digi-0m", "op": "orange", "lat": lat, "lon": lon},
            {"id": "rmr-mv-sameop-0m", "op": "movistar", "lat": lat + 0.1, "lon": lon},
            {"id": "rmr-or-cartel-0m", "op": "orange", "lat": lat + 0.2, "lon": lon},
            {"id": "rmr-or-digi-5m", "op": "orange", "lat": lat + 0.3, "lon": lon},
            {"id": "rmr-mv-unico-claimed", "op": "movistar", "lat": lat + 0.4, "lon": lon},
        ]
        real = [
            # Orange N78+B3 (2026) a 0 m de DIGI -> rescatada como macro, elegible en RMR
            {
                "id": "OR-RESCUED-BY-DIGI",
                "op": "orange",
                "lat": lat,
                "lon": lon,
                "concesiones": [
                    {"ref": "MM-2600001", "freq": "1825.10 - 1845.10"},
                    {"ref": "MM-2600002", "freq": "3600.00 - 3710.00"},
                ],
            },
            {
                "id": "DIGI-MACRO-0M",
                "op": "digi",
                "opRaw": "DIGI SPAIN TELECOM, S.L.U.",
                "lat": lat,
                "lon": lon,
                "concesiones": [{"ref": "DG-2600001", "freq": "1805.00 - 1815.00"}],
            },
            # Movistar N78+B3+B7 (2027) a 0 m de macro Movistar B20 -> rescatada como macro, elegible en RMR
            {
                "id": "MV-RESCUED-BY-SAMEOP",
                "op": "movistar",
                "lat": lat + 0.1,
                "lon": lon,
                "concesiones": [
                    {"ref": "MM-2700001", "freq": "1805.10 - 1825.10"},
                    {"ref": "MM-2700002", "freq": "2620.00 - 2640.00"},
                    {"ref": "MM-2700003", "freq": "3460.00 - 3600.00"},
                ],
            },
            {
                "id": "MV-MACRO-B20-0M",
                "op": "movistar",
                "lat": lat + 0.1,
                "lon": lon,
                "concesiones": [{"ref": "MM-1600001", "freq": "801.00 - 811.00"}],
            },
            # Orange N78+B7 (2026) a 0 m de Cartel 5G de Movistar -> sigue Micro, excluida de RMR
            {
                "id": "OR-WITH-CARTEL-0M",
                "op": "orange",
                "lat": lat + 0.2,
                "lon": lon,
                "concesiones": [
                    {"ref": "MM-2600010", "freq": "2620.00 - 2640.00"},
                    {"ref": "MM-2600011", "freq": "3600.00 - 3710.00"},
                ],
            },
            {
                "id": "MV-CARTEL-5G-0M",
                "op": "movistar",
                "lat": lat + 0.2,
                "lon": lon,
                "concesiones": [
                    {"ref": "MM-2600012", "freq": "1805.10 - 1825.10"},
                    {"ref": "MM-2600013", "freq": "3460.00 - 3600.00"},
                ],
            },
            # Orange N78+B3 (2026) a ~5 m (> 0 m) de macro DIGI -> sigue Micro, excluida de RMR
            {
                "id": "OR-NEAR-DIGI-5M",
                "op": "orange",
                "lat": lat + 0.300045,
                "lon": lon,
                "concesiones": [
                    {"ref": "MM-2600020", "freq": "1825.10 - 1845.10"},
                    {"ref": "MM-2600021", "freq": "3600.00 - 3710.00"},
                ],
            },
            {
                "id": "DIGI-MACRO-5M",
                "op": "digi",
                "opRaw": "DIGI SPAIN TELECOM, S.L.U.",
                "lat": lat + 0.3,
                "lon": lon,
                "concesiones": [{"ref": "DG-2600020", "freq": "1805.00 - 1815.00"}],
            },
            # Movistar N78+B3+B7 (2026) rescatada por macro B20 a 0 m: UNICO la reclama -> RMR la excluye
            {
                "id": "MV-RESCUED-2026-CLAIMED",
                "op": "movistar",
                "lat": lat + 0.4,
                "lon": lon,
                "concesiones": [
                    {"ref": "MM-2600030", "freq": "1805.10 - 1825.10"},
                    {"ref": "MM-2600031", "freq": "2620.00 - 2640.00"},
                    {"ref": "MM-2600032", "freq": "3460.00 - 3600.00"},
                ],
            },
            {
                "id": "MV-MACRO-B20-2026",
                "op": "movistar",
                "lat": lat + 0.4,
                "lon": lon,
                "concesiones": [{"ref": "MM-1600030", "freq": "801.00 - 811.00"}],
            },
        ]
        unico = [{"id": "u-mv-2026", "op": "movistar", "lat": lat + 0.4, "lon": lon}]
        self.assertEqual(
            bu.match_unico_declared_antennas_masks(unico, real),
            [BIT_N78],
        )
        self.assertEqual(
            br.match_rmr_declared_antennas_masks(rmr, real, unico_antenas=unico),
            [BIT_N78, BIT_N78, 0, 0, 0],
        )
        # Sin UNICO reclamándola, MV-RESCUED-2026-CLAIMED sí queda disponible para RMR
        self.assertEqual(
            br.match_rmr_declared_antennas_masks(rmr, real),
            [BIT_N78, BIT_N78, 0, 0, BIT_N78],
        )


if __name__ == "__main__":
    unittest.main()
