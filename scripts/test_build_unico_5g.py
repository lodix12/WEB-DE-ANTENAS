import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock

from scripts import build_unico_5g as bu
from scripts import fetch_antenas as fa
from scripts.build_unico_5g import (
    BIT_B1,
    BIT_B3,
    BIT_B7,
    BIT_B7_PLUS,
    BIT_B20,
    BIT_B38,
    BIT_G9,
    BIT_HAS_ANY_UNKNOWN_BAND,
    BIT_HAS_UNKNOWN_BAND,
    BIT_HAS_UNRECOGNIZED_1900,
    BIT_N28,
    BIT_N28_PLUS,
    BIT_N78,
    BIT_N258,
    MICRO_BAND_MASKS,
    MICRO_CONFIRMABLE_B3_G9_MASK,
    OPERATOR_ORDER,
    UNICO_DECLARED_ANY_MASK,
    apply_unico_declarations,
    build_unico_5g_dataset,
    classify_commercial_band_label_bits,
    classify_frequency_range_bits,
    compute_antenna_rf_band_mask,
    compute_antenna_rf_band_mask_raw,
    compute_antenna_unico_5g_mask,
    compute_declared_summary,
    compute_micro_mask_for_antenas,
    compute_unico_declarations_changed,
    haversine_distance_km,
    is_cartel_5g_antenna,
    is_cartel_5g_band_mask,
    is_comunidad_de_madrid_province,
    is_micro_antenna,
    is_micro_b3_g9_candidate_antenna,
    is_micro_b3_g9_candidate_band_mask,
    is_micro_band_mask,
    match_unico_declared_antennas_detailed,
    match_unico_declared_antennas_masks,
    normalize_province_and_ccaa,
    normalize_unico_operator,
    resolve_canonical_operator_key,
    resolve_real_station_unico_op,
    sync_unico_5g_declarations_file,
    unico_declarations_need_update,
)


def _sample_unico_dataset() -> dict:
    return {
        "schemaVersion": 1,
        "program": "UNICO 5G Redes Activas",
        "updatedAt": "2026-11-24T18:07:06Z",
        "total": 3,
        "fase1Total": 2,
        "fase2Total": 1,
        "fase2ProjectsTotal": 1,
        "operators": {
            "movistar": {
                "key": "movistar",
                "label": "Telefonica",
                "total": 1,
                "fase1": 1,
                "fase2": 0,
                "proyectosFase2": 0,
                "entities": [],
            },
            "orange": {
                "key": "orange",
                "label": "Orange",
                "total": 1,
                "fase1": 1,
                "fase2": 0,
                "proyectosFase2": 0,
                "entities": [],
            },
            "vodafone": {
                "key": "vodafone",
                "label": "Vodafone",
                "total": 1,
                "fase1": 0,
                "fase2": 1,
                "proyectosFase2": 1,
                "entities": [],
            },
        },
        "antenas": [
            {
                "id": "u5g-1",
                "fase": 1,
                "op": "movistar",
                "empresa": "TELEFÓNICA MÓVILES ESPAÑA, S.A.",
                "ccaa": "Comunidad de Madrid",
                "prov": "MADRID",
                "mun": "Madrid",
                "lat": 40.4168,
                "lon": -3.7038,
            },
            {
                "id": "u5g-2",
                "fase": 1,
                "op": "orange",
                "empresa": "AVATEL TELECOM S.A.",
                "ccaa": "Comunidad de Madrid",
                "prov": "MADRID",
                "mun": "Alcalá de Henares",
                "lat": 40.4819,
                "lon": -3.3635,
            },
            {
                "id": "u5g-3",
                "fase": 2,
                "op": "vodafone",
                "empresa": "VODAFONE ESPAÑA S.A.",
                "ccaa": "Cataluña",
                "prov": "BARCELONA",
                "mun": "Barcelona",
                "lat": 41.3851,
                "lon": 2.1734,
            },
        ],
    }


class TestBuildUnico5g(unittest.TestCase):
    def test_orange_and_avatel_grouping(self) -> None:
        self.assertEqual(normalize_unico_operator("ORANGE ESPAGNE S.A."), "orange")
        self.assertEqual(
            normalize_unico_operator("UTE ORANGE ESPAGNE Y ORANGE COMUNICACIONES FIJAS"),
            "orange",
        )
        self.assertEqual(normalize_unico_operator("AVATEL TELECOM S.A."), "orange")
        self.assertEqual(normalize_unico_operator("RETEVISION MOVIL SA"), "orange")
        self.assertEqual(normalize_unico_operator("RETEVISIÓN MÓVIL, S.A."), "orange")
        self.assertEqual(normalize_unico_operator("TELEFÓNICA MÓVILES ESPAÑA, S.A."), "movistar")
        self.assertEqual(normalize_unico_operator("VODAFONE ESPAÑA S.A."), "vodafone")
        self.assertEqual(
            resolve_canonical_operator_key({"op": "otros", "opRaw": "RETEVISION MOVIL SA"}),
            "orange",
        )
        self.assertEqual(
            resolve_canonical_operator_key({"op": "otros", "opRaw": "RETEVISIÓN MÓVIL, S.A."}),
            "orange",
        )
        self.assertEqual(
            resolve_canonical_operator_key({"op": "otros", "opRaw": "RETEVISION I, S.A.U."}),
            "otros",
        )
        self.assertEqual(
            resolve_real_station_unico_op({"op": "otros", "opRaw": "RETEVISION MOVIL SA"}),
            "orange",
        )
        self.assertIsNone(
            resolve_real_station_unico_op({"op": "otros", "opRaw": "RETEVISION I, S.A.U."}),
        )

    def test_province_and_ccaa_normalization(self) -> None:
        self.assertEqual(normalize_province_and_ccaa("Balears, Illes"), ("ILLES BALEARS", "Illes Balears"))
        self.assertEqual(normalize_province_and_ccaa("Coruña, A"), ("A CORUÑA", "Galicia"))
        self.assertEqual(normalize_province_and_ccaa("Palmas, Las"), ("LAS PALMAS", "Canarias"))
        self.assertEqual(normalize_province_and_ccaa("Rioja, La"), ("LA RIOJA", "La Rioja"))
        self.assertEqual(normalize_province_and_ccaa("Araba/Álava"), ("ÁLAVA", "País Vasco"))

    def test_rf_band_mask_classification_parity(self) -> None:
        # Direct codes (case-insensitive, spacing around '+')
        self.assertEqual(compute_antenna_unico_5g_mask({"bandas": ["N78"]}), BIT_N78)
        self.assertEqual(compute_antenna_unico_5g_mask({"bandas": [" n28 + "]}), BIT_N28_PLUS)
        self.assertEqual(compute_antenna_unico_5g_mask({"bandas": ["n28"]}), BIT_N28)
        self.assertEqual(compute_antenna_rf_band_mask({"bandas": ["b7 +"]}), BIT_B7_PLUS)
        self.assertEqual(compute_antenna_unico_5g_mask({"bandas": ["b7+"]}), 0)

        # Frequency ranges & GHz conversion & concesiones
        self.assertEqual(
            compute_antenna_unico_5g_mask({"frecuencias": ["3600.00 - 3700.00"]}),
            BIT_N78,
        )
        self.assertEqual(
            compute_antenna_unico_5g_mask({"bandas": ["3,5 GHz"]}),
            BIT_N78,
        )
        self.assertEqual(
            compute_antenna_unico_5g_mask(
                {"concesiones": [{"ref": "C-1", "freq": "3.50 - 3.60 GHz"}]}
            ),
            BIT_N78,
        )
        self.assertEqual(
            compute_antenna_unico_5g_mask({"frecuencias": ["758.00 - 768.00"]}),
            BIT_N28,
        )
        # N28+ suppresses implicit N28 from 700 MHz label and 700 MHz range
        self.assertEqual(
            compute_antenna_unico_5g_mask(
                {
                    "frecuencias": ["758.00 - 788.00", "758.00 - 768.00"],
                    "bandas": ["700 MHz"],
                }
            ),
            BIT_N28_PLUS,
        )
        # Explicit 'N28' code coexists with N28+
        self.assertEqual(
            compute_antenna_unico_5g_mask(
                {
                    "frecuencias": ["758.00 - 788.00"],
                    "bandas": ["N28"],
                }
            ),
            BIT_N28 | BIT_N28_PLUS,
        )
        # Commercial label alone activates N28 when no 700 MHz range was seen
        self.assertEqual(
            compute_antenna_unico_5g_mask({"bandas": ["700 MHz", "3500 MHz"]}),
            BIT_N28 | BIT_N78,
        )
        # Non-UNICO bands (e.g. B20, N258) do not trigger UNICO 5G bits
        ant_non_unico = {
            "frecuencias": ["801.00 - 811.00", "26.5 - 27.5 GHz"],
            "bandas": ["800 MHz", "26 GHz"],
        }
        self.assertEqual(compute_antenna_rf_band_mask(ant_non_unico), BIT_B20 | BIT_N258)
        self.assertEqual(compute_antenna_unico_5g_mask(ant_non_unico), 0)

    def test_resolve_real_station_unico_op(self) -> None:
        self.assertEqual(resolve_real_station_unico_op({"op": "movistar"}), "movistar")
        self.assertEqual(resolve_real_station_unico_op({"op": "vodafone"}), "vodafone")
        self.assertEqual(resolve_real_station_unico_op({"op": "orange"}), "orange")
        self.assertEqual(resolve_real_station_unico_op({"op": "masmovil"}), "orange")
        self.assertEqual(
            resolve_real_station_unico_op({"op": "otros", "opRaw": "AVATEL TELECOM S.A."}),
            "orange",
        )
        for legal_name in (
            "XFERA MÓVILES, S.A.U.",
            "MÁSMÓVIL IBERCOM, S.A.",
            "YOIGO TELECOM",
            "EUSKALTEL, S.A.",
            "R CABLE Y TELECABLE",
            "TELECABLE DE ASTURIAS",
        ):
            self.assertEqual(
                resolve_real_station_unico_op({"op": "otros", "opRaw": legal_name}),
                "orange",
            )
        self.assertIsNone(resolve_real_station_unico_op({"op": "digi", "opRaw": "DIGI SPAIN"}))
        self.assertIsNone(resolve_real_station_unico_op({"op": "otros", "opRaw": "OTRA"}))

    def test_nearest_valid_station_matching_within_1200m(self) -> None:
        # 1 degree of latitude is ~111.195 km:
        # - 0.0103 deg ~= 1.145 km (> 1.0 km, <= 1.2 km)
        # - 0.0115 deg ~= 1.279 km (> 1.2 km)
        self.assertEqual(bu.UNICO_MAX_MATCH_DISTANCE_KM, 1.2)
        self.assertGreater(haversine_distance_km(40.0, -3.0, 40.0103, -3.0), 1.0)
        self.assertLessEqual(haversine_distance_km(40.0, -3.0, 40.0103, -3.0), 1.2)
        self.assertGreater(haversine_distance_km(40.0, -3.0, 40.0115, -3.0), 1.2)

        unico_antenas = [
            # 0: matches Movistar at ~1.145 km (<= 1.2 km) with N78
            {"id": "u-0", "op": "movistar", "lat": 40.0, "lon": -3.0},
            # 1: Movistar station is > 1.2 km away (~1.279 km) -> 0
            {"id": "u-1", "op": "movistar", "lat": 40.2, "lon": -3.0},
            # 2: nearest same-op stations (~111 m 4G-only, ~334 m B7+N258, ~445 m sin bandas) are invalid;
            #    ~556 m has solo N28, ~1.000 m has N78, ~1.145 m has N28+:
            #    MUST prefer N78 (~1.000 m) over closer solo N28 (~556 m) and over farther N28+ (~1.145 m)
            {"id": "u-2", "op": "vodafone", "lat": 40.4, "lon": -3.0},
            # 3: crosses GRID_CELL_DEG=0.02 cell boundary (40.0199 vs 40.0201) + legacy masmovil -> orange
            {"id": "u-3", "op": "orange", "lat": 40.0199, "lon": -3.5},
            # 4: AVATEL station (op='otros', opRaw='AVATEL') matches orange UNICO record
            {"id": "u-4", "op": "orange", "lat": 41.0, "lon": -2.0},
        ]

        real_antenas = [
            # Wrong operator at exact same spot as u-0 must be ignored
            {
                "op": "vodafone",
                "lat": 40.0,
                "lon": -3.0,
                "concesiones": [{"ref": "MM-2400001", "freq": "758.00 - 788.00"}],
            },
            # Movistar within 1.2 km (~1.145 km) of u-0 with N78 (macro B20+N78)
            {
                "op": "movistar",
                "lat": 40.0103,
                "lon": -3.0,
                "concesiones": [
                    {"ref": "MM-1600001", "freq": "801.00 - 811.00"},
                    {"ref": "MM-2400002", "freq": "3600.00 - 3700.00"},
                ],
            },
            # Movistar > 1.2 km (~1.279 km) from u-1 (macro B20+N78)
            {
                "op": "movistar",
                "lat": 40.2115,
                "lon": -3.0,
                "concesiones": [
                    {"ref": "MM-1600002", "freq": "801.00 - 811.00"},
                    {"ref": "MM-2400003", "freq": "3600.00 - 3700.00"},
                ],
            },
            # Vodafone invalid #1: 4G-only closer (~111 m) to u-2
            {
                "op": "vodafone",
                "lat": 40.401,
                "lon": -3.0,
                "concesiones": [{"ref": "MM-2400004", "freq": "801.00 - 811.00"}],
            },
            # Vodafone invalid #2: non-UNICO bands (~334 m) to u-2
            {
                "op": "vodafone",
                "lat": 40.403,
                "lon": -3.0,
                "concesiones": [
                    {"ref": "MM-2400005", "freq": "2620.00 - 2640.00"},
                    {"ref": "MM-2400006", "freq": "26.5 - 27.5 GHz"},
                ],
            },
            # Vodafone invalid #3: sin frecuencias (~445 m) to u-2
            {
                "op": "vodafone",
                "lat": 40.404,
                "lon": -3.0,
                "frecuencias": [],
                "concesiones": [],
            },
            # Vodafone solo N28 closer (~556 m) -> secondary tier when N78/N28+ exists <= 1.2 km
            {
                "op": "vodafone",
                "lat": 40.405,
                "lon": -3.0,
                "concesiones": [{"ref": "MM-2400007", "freq": "758.00 - 768.00"}],
            },
            # Vodafone preferred #1: N78 macro (~1.000 m) -> MUST win over closer solo N28 (~556 m)
            {
                "op": "vodafone",
                "lat": 40.409,
                "lon": -3.0,
                "concesiones": [
                    {"ref": "MM-1600003", "freq": "801.00 - 811.00"},
                    {"ref": "MM-2400008", "freq": "3600.00 - 3700.00"},
                ],
            },
            # Vodafone preferred #2: N28+ farther (~1.145 m) -> loses by distance against N78 (~1.000 m)
            {
                "op": "vodafone",
                "lat": 40.4103,
                "lon": -3.0,
                "concesiones": [{"ref": "MM-2400009", "freq": "758.00 - 788.00"}],
            },
            # Legacy masmovil across 0.02 grid boundary from u-3 with N28+
            {
                "op": "masmovil",
                "lat": 40.0201,
                "lon": -3.5,
                "concesiones": [{"ref": "MM-2400010", "freq": "758.00 - 788.00"}],
            },
            # AVATEL station at u-4 with N28 + N78
            {
                "op": "otros",
                "opRaw": "AVATEL TELECOM S.A.",
                "lat": 41.0005,
                "lon": -2.0,
                "concesiones": [
                    {"ref": "MM-2400011", "freq": "758.00 - 768.00"},
                    {"ref": "MM-2400012", "freq": "3500.00 - 3600.00"},
                ],
            },
        ]

        masks = match_unico_declared_antennas_masks(unico_antenas, real_antenas)
        self.assertEqual(masks, [BIT_N78, 0, BIT_N78, BIT_N28_PLUS, BIT_N28 | BIT_N78])

    def test_one_to_one_per_operator_and_shared_multiop_tower(self) -> None:
        # 1) Dos proyectos Movistar apuntan a MV-1 (40.0, -3.5):
        #    - u-mv-far (~445 m) aparece antes en la lista que u-mv-close (~111 m),
        #      pero u-mv-close está más cerca y se queda MV-1 (N78).
        #    - u-mv-far busca la siguiente antena Movistar válida más cercana libre: MV-2 (N28) a ~333 m al norte.
        # 2) Un tercer proyecto Movistar u-mv-exhausted (~222 m al sur de MV-1) tiene MV-1 ocupada
        #    y MV-2 ya ocupada (a ~1.0 km) / sin otra libre -> queda 0.
        # 3) Un proyecto Vodafone en el mismo emplazamiento compartido (< 15 m de MV-1)
        #    coincide con VF-SHARED (N28+) sin verse bloqueado por Movistar.
        unico_antenas = [
            {"id": "u-mv-far", "op": "movistar", "lat": 40.004, "lon": -3.5},
            {"id": "u-mv-close", "op": "movistar", "lat": 40.001, "lon": -3.5},
            {"id": "u-mv-exhausted", "op": "movistar", "lat": 39.998, "lon": -3.5},
            {"id": "u-vf-shared", "op": "vodafone", "lat": 40.00005, "lon": -3.5},
        ]
        real_antenas = [
            {
                "id": "MV-1",
                "op": "movistar",
                "lat": 40.0,
                "lon": -3.5,
                "concesiones": [
                    {"ref": "MM-1600001", "freq": "801.00 - 811.00"},
                    {"ref": "MM-2400001", "freq": "3600.00 - 3700.00"},
                ],
            },
            {
                "id": "MV-2",
                "op": "movistar",
                "lat": 40.007,
                "lon": -3.5,
                "concesiones": [{"ref": "MM-2400002", "freq": "758.00 - 768.00"}],
            },
            {
                "id": "VF-SHARED",
                "op": "vodafone",
                "lat": 40.00003,
                "lon": -3.5,
                "concesiones": [{"ref": "MM-2400003", "freq": "758.00 - 788.00"}],
            },
        ]

        masks = match_unico_declared_antennas_masks(unico_antenas, real_antenas)
        self.assertEqual(masks, [BIT_N28, BIT_N78, 0, BIT_N28_PLUS])

        # Caso cascada con preferencia N78/N28+ sobre solo N28 (A [N78], B [solo N28], C [N28+]):
        # Distancias:
        # - Nivel 0 (N78 / N28+):
        #   * u-c1 -> OR-1 (~11 m, N78) gana OR-1 (N78)
        #   * u-c3 -> OR-3 (~389 m, N28+) está más cerca de OR-3 que u-c2 (~556 m) -> u-c3 gana OR-3 (N28+)
        #     pese a tener OR-2 (solo N28) a ~55 m
        # - Nivel 1 (solo N28):
        #   * u-c2 sin N78/N28+ libres cae en respaldo a OR-2 (~222 m, solo N28)
        cascade_unico = [
            {"id": "u-c1", "op": "orange", "lat": 41.0001, "lon": -2.0},
            {"id": "u-c2", "op": "orange", "lat": 41.0010, "lon": -2.0},
            {"id": "u-c3", "op": "orange", "lat": 41.0025, "lon": -2.0},
        ]
        cascade_real = [
            {"id": "OR-1", "op": "orange", "lat": 41.0000, "lon": -2.0, "concesiones": [{"ref": "MM-1600001", "freq": "801.00 - 811.00"}, {"ref": "MM-2400001", "freq": "3600.00 - 3700.00"}]},
            {"id": "OR-2", "op": "orange", "lat": 41.0030, "lon": -2.0, "concesiones": [{"ref": "MM-2400002", "freq": "758.00 - 768.00"}]},
            {"id": "OR-3", "op": "orange", "lat": 41.0060, "lon": -2.0, "concesiones": [{"ref": "MM-2400003", "freq": "758.00 - 788.00"}]},
        ]
        cascade_masks = match_unico_declared_antennas_masks(cascade_unico, cascade_real)
        self.assertEqual(cascade_masks, [BIT_N78, BIT_N28, BIT_N28_PLUS])

        # Preferencia N28+ sobre solo N28 más cercana, y orden por cercanía cuando N78 y N28+ compiten:
        # - u-pref-1 (42.0): solo N28 a ~50 m, N28+ a ~1.145 m -> elige N28+
        # - u-pref-2 (42.2): solo N28 a ~50 m, N28+ a ~400 m, N78 a ~900 m -> elige N28+ (más cercana del nivel 0)
        # - u-pref-3 (42.4): solo N28 a ~50 m, N78 a ~1.279 m (> 1.2 km) -> cae en respaldo a solo N28
        pref_unico = [
            {"id": "u-pref-1", "op": "movistar", "lat": 42.0, "lon": -2.5},
            {"id": "u-pref-2", "op": "orange", "lat": 42.2, "lon": -2.5},
            {"id": "u-pref-3", "op": "vodafone", "lat": 42.4, "lon": -2.5},
        ]
        pref_real = [
            {"id": "MV-P1-N28", "op": "movistar", "lat": 42.00045, "lon": -2.5, "concesiones": [{"ref": "MM-2400001", "freq": "758.00 - 768.00"}]},
            {"id": "MV-P1-N28P", "op": "movistar", "lat": 42.0103, "lon": -2.5, "concesiones": [{"ref": "MM-2400002", "freq": "758.00 - 788.00"}]},
            {"id": "OR-P2-N28", "op": "orange", "lat": 42.20045, "lon": -2.5, "concesiones": [{"ref": "MM-2400003", "freq": "758.00 - 768.00"}]},
            {"id": "OR-P2-N28P", "op": "orange", "lat": 42.2036, "lon": -2.5, "concesiones": [{"ref": "MM-2400004", "freq": "758.00 - 788.00"}]},
            {"id": "OR-P2-N78", "op": "orange", "lat": 42.2081, "lon": -2.5, "concesiones": [{"ref": "MM-1600001", "freq": "801.00 - 811.00"}, {"ref": "MM-2400005", "freq": "3600.00 - 3700.00"}]},
            {"id": "VF-P3-N28", "op": "vodafone", "lat": 42.40045, "lon": -2.5, "concesiones": [{"ref": "MM-2400006", "freq": "758.00 - 768.00"}]},
            {"id": "VF-P3-N78-OUT", "op": "vodafone", "lat": 42.4115, "lon": -2.5, "concesiones": [{"ref": "MM-1600002", "freq": "801.00 - 811.00"}, {"ref": "MM-2400007", "freq": "3600.00 - 3700.00"}]},
        ]
        self.assertEqual(
            match_unico_declared_antennas_masks(pref_unico, pref_real),
            [BIT_N28_PLUS, BIT_N28_PLUS, BIT_N28],
        )

        # Empate exacto de distancia: menor unicoIdx gana; entre estaciones equidistantes, menor stationIdx gana
        tie_unico = [
            {"id": "u-t0", "op": "movistar", "lat": 39.5, "lon": -3.0},
            {"id": "u-t1", "op": "movistar", "lat": 39.5, "lon": -3.0},
        ]
        tie_real = [
            {"id": "T-A", "op": "movistar", "lat": 39.501, "lon": -3.0, "concesiones": [{"ref": "MM-1600001", "freq": "801.00 - 811.00"}, {"ref": "MM-2400001", "freq": "3600.00 - 3700.00"}]},
            {"id": "T-B", "op": "movistar", "lat": 39.499, "lon": -3.0, "concesiones": [{"ref": "MM-2400002", "freq": "758.00 - 768.00"}]},
        ]
        self.assertEqual(match_unico_declared_antennas_masks(tie_unico, tie_real), [BIT_N78, BIT_N28])

        # Saltos sobre antenas no válidas (4G-only) y ocupadas de más cercano a lejano hasta 1.200 m:
        # (a) Dos proyectos Vodafone con la misma 4G-only más cercana: ambos la saltan; u-4g-2 está más
        #     cerca de VF-5G (39.105) que u-4g-1 -> u-4g-2 gana VF-5G (N78) y u-4g-1 salta a VF-5G-2 (N28+, ~1.112 m).
        # (b) Fallback tras 5G reclamada (OR-5G-1) que atraviesa dos 4G-only intermedias (OR-4G-2, OR-4G-3)
        #     y alcanza OR-5G-4 (N28 a ~1.112 m <= 1.200 m).
        fourg_unico = [
            {"id": "u-4g-1", "op": "vodafone", "lat": 39.1, "lon": -2.0},
            {"id": "u-4g-2", "op": "vodafone", "lat": 39.1002, "lon": -2.0},
            {"id": "u-fb-1", "op": "orange", "lat": 39.2, "lon": -2.0},
            {"id": "u-fb-2", "op": "orange", "lat": 39.201, "lon": -2.0},
        ]
        fourg_real = [
            {"id": "VF-4G", "op": "vodafone", "lat": 39.1001, "lon": -2.0, "concesiones": [{"ref": "MM-2400001", "freq": "791.00 - 801.00"}]},
            {"id": "VF-5G", "op": "vodafone", "lat": 39.105, "lon": -2.0, "concesiones": [{"ref": "MM-1600001", "freq": "801.00 - 811.00"}, {"ref": "MM-2400002", "freq": "3600.00 - 3700.00"}]},
            {"id": "VF-5G-2", "op": "vodafone", "lat": 39.110, "lon": -2.0, "concesiones": [{"ref": "MM-2400003", "freq": "758.00 - 788.00"}]},
            {"id": "OR-5G-1", "op": "orange", "lat": 39.2, "lon": -2.0, "concesiones": [{"ref": "MM-1600002", "freq": "801.00 - 811.00"}, {"ref": "MM-2400004", "freq": "3600.00 - 3700.00"}]},
            {"id": "OR-4G-2", "op": "orange", "lat": 39.203, "lon": -2.0, "concesiones": [{"ref": "MM-2400005", "freq": "791.00 - 801.00"}]},
            {"id": "OR-4G-3", "op": "orange", "lat": 39.206, "lon": -2.0, "concesiones": [{"ref": "MM-2400006", "freq": "1805.00 - 1825.00"}]},
            {"id": "OR-5G-4", "op": "orange", "lat": 39.211, "lon": -2.0, "concesiones": [{"ref": "MM-2400007", "freq": "758.00 - 768.00"}]},
        ]
        self.assertEqual(
            match_unico_declared_antennas_masks(fourg_unico, fourg_real),
            [BIT_N28_PLUS, BIT_N78, BIT_N78, BIT_N28],
        )

        # Protección ante ID duplicado en dataset sintético y coordenadas no finitas/booleanas/inválidas
        dup_unico = [
            {"id": "u-d1", "op": "movistar", "lat": 39.3, "lon": -2.5},
            {"id": "u-d2", "op": "movistar", "lat": 39.303, "lon": -2.5},
            {"id": "u-bad-nan", "op": "movistar", "lat": float("nan"), "lon": -2.5},
            {"id": "u-bad-bool", "op": "movistar", "lat": True, "lon": False},
            "not-a-dict",
        ]
        dup_real = [
            {"id": "MV-DUP", "op": "movistar", "lat": 39.3001, "lon": -2.5, "concesiones": [{"ref": "MM-1600001", "freq": "801.00 - 811.00"}, {"ref": "MM-2400001", "freq": "3600.00 - 3700.00"}]},
            {"id": "MV-DUP", "op": "movistar", "lat": 39.3035, "lon": -2.5, "concesiones": [{"ref": "MM-2400002", "freq": "758.00 - 768.00"}]},
            {"id": "MV-INF", "op": "movistar", "lat": float("inf"), "lon": -2.5, "concesiones": [{"ref": "MM-1600002", "freq": "801.00 - 811.00"}, {"ref": "MM-2400003", "freq": "3600.00 - 3700.00"}]},
            {"id": "MV-BOOL", "op": "movistar", "lat": True, "lon": False, "concesiones": [{"ref": "MM-1600003", "freq": "801.00 - 811.00"}, {"ref": "MM-2400004", "freq": "3600.00 - 3700.00"}]},
        ]
        self.assertEqual(
            match_unico_declared_antennas_masks(dup_unico, dup_real),  # type: ignore[arg-type]
            [BIT_N78, 0, 0, 0, 0],
        )

    def test_sync_unico_5g_declarations_file_and_cli(self) -> None:
        unico_doc = _sample_unico_dataset()
        antenas_doc = {
            "updatedAt": "2026-11-24T12:34:56Z",
            "total": 2,
            "antenas": [
                {
                    "id": "T-1",
                    "gid": "1",
                    "op": "movistar",
                    "opRaw": "TELEFONICA",
                    "lat": 40.4170,
                    "lon": -3.7038,
                    "frecuencias": ["758.00 - 768.00", "3600.00 - 3700.00"],
                    "concesiones": [
                        {"ref": "MM-2400001", "freq": "758.00 - 768.00"},
                        {"ref": "MM-2400002", "freq": "3600.00 - 3700.00"},
                    ],
                },
                {
                    "id": "A-1",
                    "gid": "2",
                    "op": "otros",
                    "opRaw": "AVATEL TELECOM",
                    "lat": 40.4820,
                    "lon": -3.3635,
                    "frecuencias": ["758.00 - 788.00"],
                    "concesiones": [
                        {"ref": "MM-2400003", "freq": "758.00 - 788.00"},
                    ],
                },
            ],
        }

        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            unico_file = tmp_path / "unico-5g.json"
            antenas_file = tmp_path / "antenas.json"
            unico_file.write_text(json.dumps(unico_doc), encoding="utf-8")
            antenas_file.write_text(json.dumps(antenas_doc), encoding="utf-8")

            # Sync using in-memory dict
            updated = sync_unico_5g_declarations_file(unico_file, antenas_doc)
            self.assertEqual(updated["declaredUpdatedAt"], "2026-11-24T12:34:56Z")
            self.assertEqual(updated["updatedAt"], unico_doc["updatedAt"])
            self.assertEqual(updated["declaredMasks"], [BIT_N28 | BIT_N78, BIT_N28_PLUS, 0])
            self.assertEqual(
                updated["declaredSummary"],
                {
                    "total": 3,
                    "declared": 2,
                    "byBand": {"all": 2, "N78": 1, "N28": 1, "N28+": 1},
                    "byOperator": {
                        "movistar": {"total": 1, "declared": 1, "N78": 1, "N28": 1, "N28+": 0},
                        "orange": {"total": 1, "declared": 1, "N78": 0, "N28": 0, "N28+": 1},
                        "vodafone": {"total": 1, "declared": 0, "N78": 0, "N28": 0, "N28+": 0},
                    },
                },
            )
            first_bytes = unico_file.read_bytes()

            # CLI --sync-antenas is idempotent and does not require Excel files
            bu.main(
                [
                    "--sync-antenas",
                    str(antenas_file),
                    "--unico-file",
                    str(unico_file),
                ]
            )
            self.assertEqual(unico_file.read_bytes(), first_bytes)

            # Verify no forbidden keys were introduced
            reloaded = json.loads(unico_file.read_text(encoding="utf-8"))
            forbidden_keys = {"emplazamiento", "codigoEmplazamiento", "idPropietario", "propietario"}
            for rec in reloaded["antenas"]:
                self.assertTrue(forbidden_keys.isdisjoint(rec.keys()))

    def test_fetch_antenas_sync_unico_helper_and_main_integration(self) -> None:
        default_args = fa.parse_args([])
        self.assertIsNone(default_args.unico_output)
        self.assertFalse(default_args.skip_unico_sync)

        unico_doc = _sample_unico_dataset()
        antenas_doc = {
            "updatedAt": "2026-11-24T15:00:00Z",
            "sourceUrl": fa.PORTAL_SOURCE_URL,
            "total": 1,
            "crawlStats": {
                "requestsCount": 1,
                "durationSeconds": 0.1,
                "gridBoxesVisited": 1,
                "subdividedBoxes": 0,
                "zoomParam": 7,
                "delaySeconds": 0.0,
                "isPartialSeed": True,
                "bandsPopulatedCount": 1,
            },
            "operators": {},
            "provinces": [],
            "antenas": [
                {
                    "id": "TELEFONICA - 280001",
                    "gid": "280001",
                    "op": "movistar",
                    "opRaw": "TELEFONICA MOVILES ESPANA",
                    "lat": 40.4168,
                    "lon": -3.7038,
                    "dir": "SOL",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "bandas": ["800 MHz", "3500 MHz"],
                    "frecuencias": ["801.00 - 811.00", "3600.00 - 3700.00"],
                    "concesiones": [
                        {"ref": "MM-1600001", "freq": "801.00 - 811.00"},
                        {"ref": "MM-2400001", "freq": "3600.00 - 3700.00"},
                    ],
                    "bandsScannedAt": "2026-11-24T15:00:00Z",
                }
            ],
        }

        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            antenas_file = tmp_path / "antenas.json"
            sibling_unico = tmp_path / "unico-5g.json"
            explicit_unico = tmp_path / "custom-unico.json"

            # Missing target -> returns False
            self.assertFalse(
                fa._sync_unico_5g_declarations(antenas_doc, antenas_file, None, False)
            )

            sibling_unico.write_text(json.dumps(unico_doc), encoding="utf-8")
            # skip_unico_sync=True -> returns False and leaves file untouched
            raw_before = sibling_unico.read_text(encoding="utf-8")
            self.assertFalse(
                fa._sync_unico_5g_declarations(antenas_doc, antenas_file, None, True)
            )
            self.assertEqual(sibling_unico.read_text(encoding="utf-8"), raw_before)

            # Default sibling path sync
            self.assertTrue(
                fa._sync_unico_5g_declarations(antenas_doc, antenas_file, None, False)
            )
            synced_sibling = json.loads(sibling_unico.read_text(encoding="utf-8"))
            self.assertEqual(synced_sibling["declaredMasks"], [BIT_N78, 0, 0])
            self.assertEqual(synced_sibling["declaredUpdatedAt"], "2026-11-24T15:00:00Z")

            # Explicit unico_output path sync via --enrich-bands-only in main()
            antenas_file.write_text(json.dumps(antenas_doc), encoding="utf-8")
            explicit_unico.write_text(json.dumps(unico_doc), encoding="utf-8")
            rc_enrich = fa.main(
                [
                    "--enrich-bands-only",
                    "--input",
                    str(antenas_file),
                    "--output",
                    str(antenas_file),
                    "--unico-output",
                    str(explicit_unico),
                    "--delay",
                    "0",
                ]
            )
            self.assertEqual(rc_enrich, 0)
            synced_explicit = json.loads(explicit_unico.read_text(encoding="utf-8"))
            self.assertEqual(synced_explicit["declaredMasks"], [BIT_N78, 0, 0])

            # Full scan mode (non-fetch-bands path) updates sibling unico-5g.json
            sibling_unico.write_text(json.dumps(unico_doc), encoding="utf-8")
            with mock.patch.object(fa.InfoantenasCrawler, "crawl", return_value=antenas_doc):
                rc_full = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(antenas_file),
                        "--delay",
                        "0",
                    ]
                )
            self.assertEqual(rc_full, 0)
            synced_after_full = json.loads(sibling_unico.read_text(encoding="utf-8"))
            self.assertEqual(synced_after_full["declaredMasks"], [BIT_N78, 0, 0])

            # Full scan mode with --fetch-bands updates explicit unico-5g.json
            explicit_unico.write_text(json.dumps(unico_doc), encoding="utf-8")
            with mock.patch.object(fa.InfoantenasCrawler, "crawl", return_value=antenas_doc):
                rc_fetch_bands = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(antenas_file),
                        "--fetch-bands",
                        "--unico-output",
                        str(explicit_unico),
                        "--delay",
                        "0",
                    ]
                )
            self.assertEqual(rc_fetch_bands, 0)
            synced_after_fb = json.loads(explicit_unico.read_text(encoding="utf-8"))
            self.assertEqual(synced_after_fb["declaredMasks"], [BIT_N78, 0, 0])

            # --skip-unico-sync prevents updating unico-5g.json
            sibling_unico.write_text(json.dumps(unico_doc), encoding="utf-8")
            raw_skip_before = sibling_unico.read_text(encoding="utf-8")
            with mock.patch.object(fa.InfoantenasCrawler, "crawl", return_value=antenas_doc):
                rc_skip = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(antenas_file),
                        "--skip-unico-sync",
                        "--delay",
                        "0",
                    ]
                )
            self.assertEqual(rc_skip, 0)
            self.assertEqual(sibling_unico.read_text(encoding="utf-8"), raw_skip_before)

    def test_generated_dataset_integrity(self) -> None:
        repo_root = Path(__file__).resolve().parent.parent
        json_path = repo_root / "public" / "data" / "unico-5g.json"
        if not json_path.exists():
            fase1 = Path("/home/antigravity/UNICO_5G_REDES_ACTIVAS_FASE_1.xlsx")
            fase2 = Path("/home/antigravity/Unico_5G_Redes_Activas_Fase_2.xlsx")
            ine = repo_root / "scripts" / "ine_municipios.json"
            data = build_unico_5g_dataset(fase1, fase2, ine)
        else:
            data = json.loads(json_path.read_text(encoding="utf-8"))

        self.assertEqual(data["fase1Total"], 7330)
        self.assertEqual(data["fase2Total"], 1961)
        self.assertEqual(data["total"], 9291)
        self.assertEqual(len(data["antenas"]), 9291)

        # Agrupación completa de proyectos de Orange + Avatel dentro de 'orange'
        orange_summary = data["operators"]["orange"]
        self.assertEqual(orange_summary["fase1"], 1987)  # 1505 Orange + 482 Avatel
        self.assertEqual(orange_summary["fase2"], 845)   # 445 UTE + 400 Orange Espagne
        self.assertEqual(orange_summary["total"], 2832)
        self.assertNotIn("avatel", data["operators"])

        forbidden_keys = {"emplazamiento", "codigoEmplazamiento", "idPropietario", "propietario"}
        for rec in data["antenas"]:
            self.assertTrue(forbidden_keys.isdisjoint(rec.keys()))
            self.assertIn(rec["op"], OPERATOR_ORDER)
            self.assertIn(rec["fase"], (1, 2))

    def test_public_unico_5g_declarations_consistent_with_antenas(self) -> None:
        repo_root = Path(__file__).resolve().parent.parent
        unico_path = repo_root / "public" / "data" / "unico-5g.json"
        antenas_path = repo_root / "public" / "data" / "antenas.json"
        if not unico_path.exists() or not antenas_path.exists():
            self.skipTest("Datasets públicos no disponibles en disco")

        unico_data = json.loads(unico_path.read_text(encoding="utf-8"))
        antenas_data = json.loads(antenas_path.read_text(encoding="utf-8"))

        self.assertEqual(unico_data.get("declaredUpdatedAt"), antenas_data.get("updatedAt"))

        declared_masks = unico_data.get("declaredMasks")
        self.assertIsInstance(declared_masks, list)
        self.assertEqual(len(declared_masks), len(unico_data["antenas"]))
        self.assertTrue(
            all(isinstance(m, int) and (m & ~UNICO_DECLARED_ANY_MASK) == 0 for m in declared_masks)
        )

        expected = apply_unico_declarations(unico_data, antenas_data)
        self.assertEqual(declared_masks, expected["declaredMasks"])
        self.assertEqual(unico_data.get("declaredSummary"), expected["declaredSummary"])

        summary = unico_data["declaredSummary"]
        self.assertEqual(summary["total"], unico_data["total"])
        self.assertEqual(summary["byBand"]["all"], summary["declared"])
        self.assertGreater(summary["declared"], 0)
        self.assertLessEqual(summary["declared"], summary["total"])
        self.assertEqual(
            sum(summary["byOperator"][op]["total"] for op in OPERATOR_ORDER),
            summary["total"],
        )
        self.assertEqual(
            sum(summary["byOperator"][op]["declared"] for op in OPERATOR_ORDER),
            summary["declared"],
        )
        self.assertEqual(
            summary,
            compute_declared_summary(unico_data["antenas"], declared_masks),
        )

    def test_update_dataset_meta_unico_and_cli_meta_file_behavior(self) -> None:
        unico_doc = _sample_unico_dataset()
        antenas_doc = {
            "updatedAt": "2026-11-29T23:49:28Z",
            "total": 2,
            "antenas": [
                {
                    "id": "T-1",
                    "gid": "1",
                    "op": "movistar",
                    "opRaw": "TELEFONICA",
                    "lat": 40.4170,
                    "lon": -3.7038,
                    "frecuencias": ["758.00 - 768.00", "3600.00 - 3700.00"],
                    "concesiones": [
                        {"ref": "MM-2400001", "freq": "758.00 - 768.00"},
                        {"ref": "MM-2400002", "freq": "3600.00 - 3700.00"},
                    ],
                },
                {
                    "id": "A-1",
                    "gid": "2",
                    "op": "otros",
                    "opRaw": "AVATEL TELECOM",
                    "lat": 40.4820,
                    "lon": -3.3635,
                    "frecuencias": ["758.00 - 788.00"],
                    "concesiones": [
                        {"ref": "MM-2400003", "freq": "758.00 - 788.00"},
                    ],
                },
            ],
        }

        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            unico_file = tmp_path / "unico-5g.json"
            antenas_file = tmp_path / "antenas.json"
            sibling_meta = tmp_path / "meta.json"
            explicit_meta = tmp_path / "custom" / "meta.json"
            unico_file.write_text(json.dumps(unico_doc), encoding="utf-8")
            antenas_file.write_text(json.dumps(antenas_doc), encoding="utf-8")

            # 1) Sin sibling meta.json ni --meta-file, --sync-antenas NO crea meta.json
            bu.main(
                [
                    "--sync-antenas",
                    str(antenas_file),
                    "--unico-file",
                    str(unico_file),
                ]
            )
            self.assertFalse(sibling_meta.exists())

            # 2) update_dataset_meta_unico preserva novedades y eliminaciones existentes
            initial_meta = {
                "schemaVersion": 1,
                "generatedAt": "2026-11-28T00:00:00Z",
                "antenas": {"total": 100, "updatedAt": "2026-11-28T00:00:00Z"},
                "novedades": {"latestScanCount": 42, "updatedAt": "2026-11-28T00:00:00Z"},
                "eliminaciones": {"latestScanCount": 5, "updatedAt": "2026-11-28T00:00:00Z"},
                "unico5g": {"total": 1, "declaredUpdatedAt": None},
            }
            sibling_meta.write_text(json.dumps(initial_meta), encoding="utf-8")

            updated_meta = bu.update_dataset_meta_unico(
                sibling_meta,
                {"total": 3, "declaredUpdatedAt": "2026-11-29T10:00:00Z"},
                antenas_dataset=None,
                generated_at="2026-11-29T10:00:05Z",
            )
            self.assertEqual(updated_meta["schemaVersion"], 1)
            self.assertEqual(updated_meta["generatedAt"], "2026-11-29T10:00:05Z")
            self.assertEqual(updated_meta["antenas"], initial_meta["antenas"])
            self.assertEqual(updated_meta["novedades"], initial_meta["novedades"])
            self.assertEqual(updated_meta["eliminaciones"], initial_meta["eliminaciones"])
            self.assertEqual(
                updated_meta["unico5g"],
                {"total": 3, "declaredUpdatedAt": "2026-11-29T10:00:00Z"},
            )
            self.assertFalse(sibling_meta.with_name(sibling_meta.name + ".tmp").exists())

            # 3) --sync-antenas actualiza automáticamente sibling meta.json cuando ya existe
            bu.main(
                [
                    "--sync-antenas",
                    str(antenas_file),
                    "--unico-file",
                    str(unico_file),
                ]
            )
            reloaded_sibling = json.loads(sibling_meta.read_text(encoding="utf-8"))
            self.assertEqual(reloaded_sibling["novedades"], initial_meta["novedades"])
            self.assertEqual(reloaded_sibling["eliminaciones"], initial_meta["eliminaciones"])
            self.assertEqual(
                reloaded_sibling["antenas"],
                {"total": 2, "updatedAt": "2026-11-29T23:49:28Z"},
            )
            self.assertEqual(
                reloaded_sibling["unico5g"],
                {"total": 3, "declaredUpdatedAt": "2026-11-29T23:49:28Z"},
            )

            # 4) --sync-antenas con --meta-file explícito crea/actualiza la ruta indicada
            bu.main(
                [
                    "--sync-antenas",
                    str(antenas_file),
                    "--unico-file",
                    str(unico_file),
                    "--meta-file",
                    str(explicit_meta),
                ]
            )
            self.assertTrue(explicit_meta.exists())
            reloaded_explicit = json.loads(explicit_meta.read_text(encoding="utf-8"))
            self.assertEqual(reloaded_explicit["schemaVersion"], 1)
            self.assertEqual(
                reloaded_explicit["antenas"],
                {"total": 2, "updatedAt": "2026-11-29T23:49:28Z"},
            )
            self.assertEqual(
                reloaded_explicit["unico5g"],
                {"total": 3, "declaredUpdatedAt": "2026-11-29T23:49:28Z"},
            )

            # 5) Ruta de build completo actualiza --meta-file (con mock de build_unico_5g_dataset)
            full_out = tmp_path / "built_unico.json"
            full_meta = tmp_path / "built_meta.json"
            with mock.patch.object(bu, "build_unico_5g_dataset", return_value=_sample_unico_dataset()):
                bu.main(
                    [
                        "--out",
                        str(full_out),
                        "--antenas",
                        str(antenas_file),
                        "--meta-file",
                        str(full_meta),
                    ]
                )
            self.assertTrue(full_meta.exists())
            reloaded_full = json.loads(full_meta.read_text(encoding="utf-8"))
            self.assertEqual(
                reloaded_full["unico5g"],
                {"total": 3, "declaredUpdatedAt": "2026-11-29T23:49:28Z"},
            )
            self.assertEqual(
                reloaded_full["antenas"],
                {"total": 2, "updatedAt": "2026-11-29T23:49:28Z"},
            )

    def test_safe_nonneg_int_and_corrupt_meta_sanitization(self) -> None:
        # 1) Guardas estrictas en _safe_nonneg_int (bool, +/-inf, nan, negativos, cadenas)
        for invalid in (True, False, float("inf"), float("-inf"), float("nan"), None, "abc", {}):
            res_default = bu._safe_nonneg_int(invalid)
            self.assertEqual(res_default, 0, msg=f"Falló default para {invalid!r}")
            self.assertIs(type(res_default), int)
            res_custom = bu._safe_nonneg_int(invalid, fallback=7)
            self.assertEqual(res_custom, 7, msg=f"Falló fallback para {invalid!r}")
            self.assertIs(type(res_custom), int)

        self.assertEqual(bu._safe_nonneg_int(0, fallback=7), 0)
        self.assertEqual(bu._safe_nonneg_int(42, fallback=7), 42)
        self.assertEqual(bu._safe_nonneg_int(-5, fallback=7), 0)
        self.assertEqual(bu._safe_nonneg_int("12", fallback=7), 12)
        self.assertEqual(bu._safe_nonneg_int("-3", fallback=7), 0)

        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            meta_file = tmp_path / "meta.json"

            # 2) meta.json corrupto con JSON Infinity / -Infinity / NaN, conteos booleanos,
            #    updatedAt numérico y schemaVersion booleano
            meta_file.write_text(
                (
                    '{"schemaVersion":true,"generatedAt":"2020-01-01T00:00:00Z",'
                    '"antenas":{"total":Infinity,"updatedAt":123},'
                    '"novedades":{"latestScanCount":true,"updatedAt":456},'
                    '"eliminaciones":{"latestScanCount":-Infinity,"updatedAt":false},'
                    '"unico5g":{"total":NaN,"declaredUpdatedAt":789}}'
                ),
                encoding="utf-8",
            )

            repaired = bu.update_dataset_meta_unico(
                meta_file,
                {"total": 3, "declaredUpdatedAt": "2026-11-30T10:00:00Z"},
                antenas_dataset=None,
            )
            self.assertFalse(meta_file.with_name(meta_file.name + ".tmp").exists())
            self.assertIs(type(repaired["schemaVersion"]), int)
            self.assertEqual(repaired["schemaVersion"], 1)
            self.assertNotEqual(repaired["generatedAt"], "2020-01-01T00:00:00Z")
            self.assertEqual(repaired["antenas"], {"total": 0, "updatedAt": ""})
            self.assertEqual(repaired["novedades"], {"latestScanCount": 0, "updatedAt": ""})
            self.assertEqual(repaired["eliminaciones"], {"latestScanCount": 0, "updatedAt": ""})
            self.assertEqual(
                repaired["unico5g"],
                {"total": 3, "declaredUpdatedAt": "2026-11-30T10:00:00Z"},
            )
            for count_val in (
                repaired["antenas"]["total"],
                repaired["novedades"]["latestScanCount"],
                repaired["eliminaciones"]["latestScanCount"],
                repaired["unico5g"]["total"],
            ):
                self.assertIs(type(count_val), int)

            # 3) schemaVersion=1 (int) pero conteos booleanos False en disco -> repara a int y refresca generatedAt
            meta_file.write_text(
                json.dumps(
                    {
                        "schemaVersion": 1,
                        "generatedAt": "2020-02-02T00:00:00Z",
                        "antenas": {"total": False, "updatedAt": ""},
                        "novedades": {"latestScanCount": False, "updatedAt": ""},
                        "eliminaciones": {"latestScanCount": False, "updatedAt": ""},
                        "unico5g": {"total": 3, "declaredUpdatedAt": "2026-11-30T10:00:00Z"},
                    }
                ),
                encoding="utf-8",
            )
            repaired_bool = bu.update_dataset_meta_unico(
                meta_file,
                {"total": 3, "declaredUpdatedAt": "2026-11-30T10:00:00Z"},
                antenas_dataset=None,
            )
            self.assertNotEqual(repaired_bool["generatedAt"], "2020-02-02T00:00:00Z")
            self.assertIs(type(repaired_bool["antenas"]["total"]), int)
            self.assertIs(type(repaired_bool["novedades"]["latestScanCount"]), int)
            self.assertIs(type(repaired_bool["eliminaciones"]["latestScanCount"]), int)

            # 4) antenas_dataset con updatedAt numérico cae a "" (nunca "456")
            with_bad_ant = bu.update_dataset_meta_unico(
                meta_file,
                {"total": 3, "declaredUpdatedAt": 999},
                antenas_dataset={"total": 5, "updatedAt": 456},
                generated_at="2026-11-30T14:00:00Z",
            )
            self.assertEqual(with_bad_ant["antenas"], {"total": 5, "updatedAt": ""})
            self.assertEqual(with_bad_ant["unico5g"], {"total": 3, "declaredUpdatedAt": None})

    def test_compute_unico_declarations_changed_v1_v2_and_zero_disk_touch(self) -> None:
        prior_ts = "2026-12-01T23:24:46Z"
        new_scan_ts = "2026-12-02T12:00:00Z"

        v1_antenas_doc = {
            "updatedAt": prior_ts,
            "total": 2,
            "antenas": [
                {
                    "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 280001",
                    "gid": "280001",
                    "op": "movistar",
                    "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                    "lat": 40.4170,
                    "lon": -3.7038,
                    "bandas": ["700 MHz", "3500 MHz"],
                    "frecuencias": ["758.00 - 768.00", "3600.00 - 3700.00"],
                    "concesiones": [
                        {"ref": "MM-2400001", "freq": "758.00 - 768.00"},
                        {"ref": "MM-2400002", "freq": "3600.00 - 3700.00"},
                    ],
                    "bandsScannedAt": prior_ts,
                },
                {
                    "id": "AVATEL TELECOM, S.A. - 280002",
                    "gid": "280002",
                    "op": "otros",
                    "opRaw": "AVATEL TELECOM, S.A.",
                    "lat": 40.4820,
                    "lon": -3.3635,
                    "bandas": ["700 MHz"],
                    "frecuencias": ["758.00 - 788.00"],
                    "concesiones": [
                        {"ref": "MM-2400003", "freq": "758.00 - 788.00"},
                    ],
                    "bandsScannedAt": prior_ts,
                },
            ],
        }
        v2_antenas_doc = {
            "schemaVersion": 2,
            "updatedAt": new_scan_ts,
            "total": 2,
            "antenas": [
                {
                    k: v
                    for k, v in rec.items()
                    if k not in ("bandas", "frecuencias", "bandsScannedAt")
                }
                for rec in v1_antenas_doc["antenas"]
            ],
        }

        # Paridad exacta de máscaras RF entre v1 y v2 despojado
        for v1_rec, v2_rec in zip(
            v1_antenas_doc["antenas"], v2_antenas_doc["antenas"], strict=True
        ):
            self.assertEqual(
                compute_antenna_rf_band_mask(v1_rec),
                compute_antenna_rf_band_mask(v2_rec),
            )
            self.assertEqual(
                compute_antenna_unico_5g_mask(v1_rec),
                compute_antenna_unico_5g_mask(v2_rec),
            )

        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            unico_file = tmp_path / "unico-5g.json"
            missing_file = tmp_path / "missing-unico-5g.json"

            # 1) Si el fichero unico-5g.json no existe -> False
            self.assertFalse(
                compute_unico_declarations_changed(
                    missing_file, v2_antenas_doc, prior_updated_at=prior_ts
                )
            )

            # 2) Sincronizar inicialmente con v1 (declaredUpdatedAt == prior_ts)
            unico_file.write_text(json.dumps(_sample_unico_dataset()), encoding="utf-8")
            synced = sync_unico_5g_declarations_file(unico_file, v1_antenas_doc)
            self.assertEqual(synced["declaredUpdatedAt"], prior_ts)
            self.assertEqual(synced["declaredMasks"], [BIT_N28 | BIT_N78, BIT_N28_PLUS, 0])

            raw_bytes_before = unico_file.read_bytes()
            mtime_ns_before = unico_file.stat().st_mtime_ns

            # 3) Escaneo 0-cambios con dataset v2 (updatedAt nuevo en memoria, pero prior_updated_at == declaredUpdatedAt):
            #    devuelve False y NO toca ni bytes ni mtime del archivo en disco
            self.assertFalse(
                compute_unico_declarations_changed(
                    unico_file, v2_antenas_doc, prior_updated_at=prior_ts
                )
            )
            self.assertFalse(
                compute_unico_declarations_changed(
                    unico_file, v1_antenas_doc, prior_updated_at=prior_ts
                )
            )
            self.assertEqual(unico_file.read_bytes(), raw_bytes_before)
            self.assertEqual(unico_file.stat().st_mtime_ns, mtime_ns_before)

            # 4) Si declaredUpdatedAt en disco estaba desincronizado respecto a prior_updated_at -> True
            self.assertTrue(
                compute_unico_declarations_changed(
                    unico_file,
                    v2_antenas_doc,
                    prior_updated_at="2026-12-01T23:59:59Z",
                )
            )
            self.assertEqual(unico_file.read_bytes(), raw_bytes_before)

            # 5) Si cambia una máscara RF en v2 (Vodafone gana N78 cerca del punto UNICO #3) -> True sin tocar disco
            v2_changed_masks = {
                "schemaVersion": 2,
                "updatedAt": new_scan_ts,
                "total": 3,
                "antenas": [
                    *v2_antenas_doc["antenas"],
                    {
                        "id": "VODAFONE ESPAÑA, S.A.U. - 280003",
                        "gid": "280003",
                        "op": "vodafone",
                        "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                        "lat": 41.3852,
                        "lon": 2.1735,
                        "concesiones": [
                            {"ref": "MM-1600001", "freq": "801.00 - 811.00"},
                            {"ref": "MM-2400004", "freq": "3500.00 - 3600.00"},
                        ],
                    },
                ],
            }
            self.assertTrue(
                compute_unico_declarations_changed(
                    unico_file, v2_changed_masks, prior_updated_at=prior_ts
                )
            )
            self.assertEqual(unico_file.read_bytes(), raw_bytes_before)
            self.assertEqual(unico_file.stat().st_mtime_ns, mtime_ns_before)

            # 6) Si declaredSummary diverge o falta declaredUpdatedAt -> True
            tampered_summary = dict(synced)
            tampered_summary["declaredSummary"] = {
                **synced["declaredSummary"],
                "declared": 0,
            }
            self.assertTrue(
                unico_declarations_need_update(
                    tampered_summary, v2_antenas_doc, prior_updated_at=prior_ts
                )
            )
            missing_decl_at = {k: v for k, v in synced.items() if k != "declaredUpdatedAt"}
            self.assertTrue(
                unico_declarations_need_update(missing_decl_at, v2_antenas_doc)
            )

    def test_cartel_5g_excluded_from_unico_declarations(self) -> None:
        # 1) Clasificación directa de máscara cruda e is_cartel_5g_antenna
        cartel_b3_v2 = {
            "id": "MV-CARTEL-B3",
            "op": "movistar",
            "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
            "lat": 40.5000,
            "lon": -3.6000,
            "concesiones": [
                {"ref": "MM-2400001", "freq": "1825.00 - 1845.00"},
                {"ref": "MM-2400002", "freq": "3600.00 - 3700.00"},
            ],
        }
        cartel_b7_v1 = {
            "id": "MV-CARTEL-B7",
            "op": "movistar",
            "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
            "lat": 40.6000,
            "lon": -3.6000,
            "bandas": ["2600 MHz", "3500 MHz"],
            "frecuencias": ["2620.00 - 2640.00", "3600.00 - 3700.00"],
        }
        mv_extra_unknown_1500 = {
            "id": "MV-N78-B3-1500",
            "op": "movistar",
            "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
            "lat": 40.7000,
            "lon": -3.6000,
            "concesiones": [
                {"ref": "MM-2400003", "freq": "1452.00 - 1492.00"},
                {"ref": "MM-2400004", "freq": "1825.00 - 1845.00"},
                {"ref": "MM-2400005", "freq": "3600.00 - 3700.00"},
            ],
        }
        mv_b7_plus = {
            "id": "MV-N78-B7PLUS",
            "op": "movistar",
            "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
            "lat": 40.8000,
            "lon": -3.6000,
            "concesiones": [
                {"ref": "MM-2400006", "freq": "2680.00 - 2690.00"},
                {"ref": "MM-2400007", "freq": "3600.00 - 3700.00"},
            ],
        }
        mv_b38 = {
            "id": "MV-N78-B38",
            "op": "movistar",
            "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
            "lat": 40.9000,
            "lon": -3.6000,
            "concesiones": [
                {"ref": "MM-2400008", "freq": "2575.00 - 2615.00"},
                {"ref": "MM-2400009", "freq": "3600.00 - 3700.00"},
            ],
        }
        mv_b3_and_b7 = {
            "id": "MV-N78-B3-B7",
            "op": "movistar",
            "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
            "lat": 41.0000,
            "lon": -3.6000,
            "concesiones": [
                {"ref": "MM-2400010", "freq": "1825.00 - 1845.00"},
                {"ref": "MM-2400011", "freq": "2620.00 - 2640.00"},
                {"ref": "MM-2400012", "freq": "3600.00 - 3700.00"},
            ],
        }
        or_n78_b7 = {
            "id": "OR-N78-B7",
            "op": "orange",
            "opRaw": "ORANGE ESPAGNE, S.A.U.",
            "lat": 41.1000,
            "lon": -3.6000,
            "concesiones": [
                {"ref": "MM-2400013", "freq": "2620.00 - 2640.00"},
                {"ref": "MM-2400014", "freq": "3500.00 - 3600.00"},
            ],
        }
        vf_n78_b3 = {
            "id": "VF-N78-B3",
            "op": "vodafone",
            "opRaw": "VODAFONE ESPAÑA, S.A.U.",
            "lat": 41.2000,
            "lon": -3.6000,
            "concesiones": [
                {"ref": "MM-2400015", "freq": "1805.00 - 1825.00"},
                {"ref": "MM-2400016", "freq": "3700.00 - 3790.00"},
            ],
        }

        self.assertTrue(is_cartel_5g_band_mask(BIT_N78 | BIT_B3))
        self.assertTrue(is_cartel_5g_band_mask(BIT_N78 | BIT_B7))
        self.assertFalse(is_cartel_5g_band_mask(BIT_N78 | BIT_B3 | BIT_HAS_UNKNOWN_BAND))
        self.assertTrue(is_cartel_5g_antenna(cartel_b3_v2))
        self.assertTrue(is_cartel_5g_antenna(cartel_b7_v1))
        self.assertEqual(
            compute_antenna_rf_band_mask_raw(mv_extra_unknown_1500),
            BIT_N78 | BIT_B3 | BIT_HAS_UNKNOWN_BAND,
        )
        self.assertFalse(is_cartel_5g_antenna(mv_extra_unknown_1500))
        self.assertFalse(is_cartel_5g_antenna(mv_b7_plus))
        self.assertFalse(is_cartel_5g_antenna(mv_b38))
        self.assertFalse(is_cartel_5g_antenna(mv_b3_and_b7))
        self.assertFalse(is_cartel_5g_antenna(or_n78_b7))
        self.assertFalse(is_cartel_5g_antenna(vf_n78_b3))
        # Las combinaciones N78+B3+B7 (Movistar), N78+B7 (Orange) y N78+B3 (Vodafone) NO son
        # Carteles 5G pero SÍ son Micros (y quedan igualmente excluidas de UNICO 5G).
        self.assertFalse(is_micro_antenna(cartel_b3_v2))
        self.assertFalse(is_micro_antenna(cartel_b7_v1))
        self.assertFalse(is_micro_antenna(mv_extra_unknown_1500))
        self.assertFalse(is_micro_antenna(mv_b7_plus))
        self.assertFalse(is_micro_antenna(mv_b38))
        self.assertTrue(is_micro_antenna(mv_b3_and_b7))
        self.assertTrue(is_micro_antenna(or_n78_b7))
        self.assertTrue(is_micro_antenna(vf_n78_b3))

        # 2) Emparejamiento UNICO 5G:
        # - u-cartel-fallback: Cartel 5G (N78+B3) a 0 m se ignora y cae en respaldo a macro N28 a ~556 m
        # - u-cartel-alone: solo hay Cartel 5G (N78+B7) a 0 m -> queda sin declarar (0)
        # - u-mv-unknown1500 / u-mv-b7p / u-mv-b38: macros no Cartel ni Micro -> sí declaran N78
        # - u-mv-b3-b7 / u-or-n78-b7 / u-vf-n78-b3: son Micros -> excluidas de UNICO 5G (0)
        unico_antenas = [
            {"id": "u-cartel-fallback", "op": "movistar", "lat": 40.5000, "lon": -3.6000},
            {"id": "u-cartel-alone", "op": "movistar", "lat": 40.6000, "lon": -3.6000},
            {"id": "u-mv-unknown1500", "op": "movistar", "lat": 40.7000, "lon": -3.6000},
            {"id": "u-mv-b7p", "op": "movistar", "lat": 40.8000, "lon": -3.6000},
            {"id": "u-mv-b38", "op": "movistar", "lat": 40.9000, "lon": -3.6000},
            {"id": "u-mv-b3-b7", "op": "movistar", "lat": 41.0000, "lon": -3.6000},
            {"id": "u-or-n78-b7", "op": "orange", "lat": 41.1000, "lon": -3.6000},
            {"id": "u-vf-n78-b3", "op": "vodafone", "lat": 41.2000, "lon": -3.6000},
        ]
        real_antenas = [
            cartel_b3_v2,
            {
                "id": "MV-MACRO-N28-FALLBACK",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.5050,
                "lon": -3.6000,
                "concesiones": [{"ref": "MM-2400017", "freq": "758.00 - 768.00"}],
            },
            cartel_b7_v1,
            mv_extra_unknown_1500,
            mv_b7_plus,
            mv_b38,
            mv_b3_and_b7,
            or_n78_b7,
            vf_n78_b3,
        ]

        masks = match_unico_declared_antennas_masks(unico_antenas, real_antenas)
        self.assertEqual(
            masks,
            [BIT_N28, 0, BIT_N78, BIT_N78, BIT_N78, 0, 0, 0],
        )

    def test_b1_narrowing_and_1900_1920_classification(self) -> None:
        self.assertEqual(BIT_HAS_UNRECOGNIZED_1900, 1 << 15)
        self.assertEqual(
            BIT_HAS_ANY_UNKNOWN_BAND,
            BIT_HAS_UNKNOWN_BAND | BIT_HAS_UNRECOGNIZED_1900,
        )
        self.assertEqual(bu.RF_BAND_RAW_BITS_MASK, 0xC7FF)

        # Rangos dentro de 1900-1920 MHz -> BIT_HAS_UNRECOGNIZED_1900 (nunca B1)
        for raw_1900 in (
            "1900.00 - 1905.00",
            "1910.00 - 1915.00",
            "1915.00 - 1920.00",
            "1919.60 - 1920.00",
            "1900.00 - 1920.00",
            "1.905 - 1.915 GHz",
            "1900 MHz",
            "1919.9 MHz",
        ):
            with self.subTest(raw_1900=raw_1900):
                self.assertEqual(
                    classify_frequency_range_bits(raw_1900),
                    BIT_HAS_UNRECOGNIZED_1900,
                )
                self.assertEqual(
                    compute_antenna_rf_band_mask(
                        {"concesiones": [{"ref": "R", "freq": raw_1900}]}
                    ),
                    0,
                )

        # B1 acotada a 1920-2170 MHz
        for raw_b1 in (
            "1920.00 - 1935.00",
            "1920.00 - 1980.00",
            "2110.00 - 2170.00",
            "1.92 - 1.98 GHz",
            "1920 MHz",
            "2100 MHz",
        ):
            with self.subTest(raw_b1=raw_b1):
                self.assertEqual(classify_frequency_range_bits(raw_b1), BIT_B1)

        # Rangos que cruzan fronteras (1915-1925, 1895-1905) u otras bandas desconocidas -> BIT_HAS_UNKNOWN_BAND
        for raw_unknown in (
            "1915.00 - 1925.00",
            "1895.00 - 1905.00",
            "1.915 - 1.925 GHz",
            "1452.00 - 1492.00",
        ):
            with self.subTest(raw_unknown=raw_unknown):
                self.assertEqual(
                    classify_frequency_range_bits(raw_unknown),
                    BIT_HAS_UNKNOWN_BAND,
                )

        # Etiquetas comerciales (incluidas cadenas de rango en `bandas`)
        for label_1900 in ("1900 MHz", "1919.9 MHz", "1.91 GHz", "1910-1915 MHz"):
            with self.subTest(label_1900=label_1900):
                self.assertEqual(
                    classify_commercial_band_label_bits(label_1900, False, False),
                    BIT_HAS_UNRECOGNIZED_1900,
                )
        for label_b1 in ("1920 MHz", "2100 MHz", "1.92 GHz", "1920-1980 MHz"):
            with self.subTest(label_b1=label_b1):
                self.assertEqual(
                    classify_commercial_band_label_bits(label_b1, False, False),
                    BIT_B1,
                )
        for label_unknown in (
            "1915-1925 MHz",
            "1895-1905 MHz",
            "1899.9 MHz",
            "1500 MHz",
        ):
            with self.subTest(label_unknown=label_unknown):
                self.assertEqual(
                    classify_commercial_band_label_bits(label_unknown, False, False),
                    BIT_HAS_UNKNOWN_BAND,
                )

    def test_micro_classification_all_14_sets_exclusions_and_edge_cases(self) -> None:
        expected_14_masks = frozenset(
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
        self.assertEqual(len(expected_14_masks), 14)
        self.assertEqual(MICRO_BAND_MASKS, expected_14_masks)

        # 1) Los 14 conjuntos canónicos permitidos (solos y con 1900-1920 MHz) son Micro;
        #    con cualquier desconocida externa dejan de ser Micro.
        for mask in expected_14_masks:
            self.assertTrue(is_micro_band_mask(mask))
            self.assertTrue(is_micro_band_mask(mask | BIT_HAS_UNRECOGNIZED_1900))
            self.assertFalse(is_micro_band_mask(mask | BIT_HAS_UNKNOWN_BAND))
            self.assertFalse(
                is_micro_band_mask(mask | BIT_HAS_UNRECOGNIZED_1900 | BIT_HAS_UNKNOWN_BAND)
            )

        # 2) Los 17 subconjuntos no vacíos de {N78, B7, B1, B3, G9} fuera de los 14 permitidos -> False
        micro_universe = (BIT_N78, BIT_B7, BIT_B1, BIT_B3, BIT_G9)
        disallowed_subsets: list[int] = []
        for bits in range(1, 1 << len(micro_universe)):
            combo = 0
            for idx, bit in enumerate(micro_universe):
                if bits & (1 << idx):
                    combo |= bit
            if combo not in MICRO_BAND_MASKS:
                disallowed_subsets.append(combo)
        self.assertEqual(len(disallowed_subsets), 17)
        for disallowed in disallowed_subsets:
            self.assertFalse(is_micro_band_mask(disallowed))
            self.assertFalse(is_micro_band_mask(disallowed | BIT_HAS_UNRECOGNIZED_1900))

        # 3) Bandas externas (B20, N28, N28+, B38, B7+, N258) siempre descalifican Micro
        for ext_bit in (BIT_N28, BIT_N28_PLUS, BIT_B20, BIT_B38, BIT_B7_PLUS, BIT_N258):
            self.assertFalse(is_micro_band_mask(ext_bit))
            self.assertFalse(is_micro_band_mask(ext_bit | BIT_HAS_UNRECOGNIZED_1900))
            for allowed in MICRO_BAND_MASKS:
                self.assertFalse(is_micro_band_mask(allowed | ext_bit))
                self.assertFalse(
                    is_micro_band_mask(allowed | ext_bit | BIT_HAS_UNRECOGNIZED_1900)
                )

        # 4) Máscara 0 vs 1900-1920 sola vs desconocida externa
        self.assertFalse(is_micro_band_mask(0))
        self.assertTrue(is_micro_band_mask(BIT_HAS_UNRECOGNIZED_1900))
        self.assertFalse(is_micro_band_mask(BIT_HAS_UNKNOWN_BAND))
        self.assertFalse(
            is_micro_band_mask(BIT_HAS_UNRECOGNIZED_1900 | BIT_HAS_UNKNOWN_BAND)
        )

        # 5) concesiones: [] (escaneada vacía) vs None (pendiente) vs legacy v1 sin concesiones
        self.assertTrue(is_micro_antenna({"op": "movistar", "concesiones": []}))
        self.assertTrue(is_micro_antenna({"op": "orange", "concesiones": [], "bandas": [], "frecuencias": []}))
        self.assertTrue(is_micro_antenna({"op": "vodafone", "concesiones": []}))
        self.assertTrue(is_micro_antenna({"op": "otros", "opRaw": "TELEAST DIGITAL, SL", "concesiones": []}))
        self.assertFalse(is_micro_antenna({"op": "digi", "opRaw": "DS MOBILE NETWORKS, S.L.", "concesiones": []}))
        self.assertFalse(is_micro_antenna({"op": "movistar", "concesiones": None}))
        self.assertFalse(is_micro_antenna({"op": "movistar"}))
        self.assertFalse(is_micro_antenna({"op": "movistar", "bandas": [], "frecuencias": []}))
        self.assertFalse(
            is_micro_antenna({"op": "movistar", "concesiones": [{"ref": "X", "freq": ""}]})
        )

        # 6) Exclusión DIGI estricta (sin falsos positivos en `TELEAST DIGITAL, SL`)
        for digi_ant in (
            {
                "op": "digi",
                "opRaw": "DS MOBILE NETWORKS, S.L.",
                "concesiones": [{"ref": "D1", "freq": "1805.10 - 1825.10"}],
            },
            {
                "op": "otros",
                "opRaw": "DS MOBILE NETWORKS, S.L.",
                "concesiones": [{"ref": "D2", "freq": "2110.00 - 2120.00"}],
            },
            {
                "op": "otros",
                "opRaw": "DIGI SPAIN TELECOM, S.L.U.",
                "concesiones": [{"ref": "D3", "freq": "1910.00 - 1915.00"}],
            },
            {
                "op": "",
                "opRaw": "DIGI SPAIN TELECOM, S.L.U.",
                "concesiones": [],
            },
        ):
            with self.subTest(digi_ant=digi_ant):
                self.assertFalse(is_micro_antenna(digi_ant))

        # TELEAST DIGITAL, SL contiene "DIGI" como subcadena de "DIGITAL" -> NO es DIGI
        teleast_b3 = {
            "op": "otros",
            "opRaw": "TELEAST DIGITAL, SL",
            "concesiones": [{"ref": "T1", "freq": "1805.10 - 1825.10"}],
        }
        teleast_b38 = {
            "op": "otros",
            "opRaw": "TELEAST DIGITAL, SL",
            "concesiones": [{"ref": "T2", "freq": "2575.00 - 2615.00"}],
        }
        self.assertTrue(is_micro_antenna(teleast_b3))
        self.assertFalse(is_micro_antenna(teleast_b38))

        # 7) Precedencia Cartel 5G vs Micro y caso Movistar N78+B3+1910-1915
        mv_n78_b3_1900 = {
            "op": "movistar",
            "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
            "concesiones": [
                {"ref": "C1", "freq": "1805.10 - 1825.10"},
                {"ref": "C2", "freq": "1910.00 - 1915.00"},
                {"ref": "C3", "freq": "3460.00 - 3600.00"},
            ],
        }
        mv_n78_b3_straddle = {
            "op": "movistar",
            "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
            "concesiones": [
                {"ref": "C1", "freq": "1805.10 - 1825.10"},
                {"ref": "C2", "freq": "1915.00 - 1925.00"},
                {"ref": "C3", "freq": "3460.00 - 3600.00"},
            ],
        }
        self.assertFalse(is_cartel_5g_antenna(mv_n78_b3_1900))
        self.assertTrue(is_micro_antenna(mv_n78_b3_1900))
        self.assertFalse(is_cartel_5g_antenna(mv_n78_b3_straddle))
        self.assertFalse(is_micro_antenna(mv_n78_b3_straddle))

        # 8) Normalización de `op` no canónico y coherencia estricta Cartel 5G <-> Micro
        n78_only = [{"ref": "R-N78", "freq": "3500.00 - 3600.00"}]
        n78_b3 = [
            {"ref": "R-N78", "freq": "3500.00 - 3600.00"},
            {"ref": "R-B3", "freq": "1800.00 - 1820.00"},
        ]
        n78_b7 = [
            {"ref": "R-N78", "freq": "3500.00 - 3600.00"},
            {"ref": "R-B7", "freq": "2620.00 - 2640.00"},
        ]

        # Variantes no canónicas de DIGI en `op` (sin `opRaw`) siempre -> "digi" y nunca Micro/Cartel
        for digi_non_canon in (
            {"op": "digi spain", "concesiones": n78_only},
            {"op": "digi spain", "concesiones": []},
            {"op": "DIGI SPAIN TELECOM, S.L.U.", "concesiones": n78_only},
            {"op": "DIGI SPAIN TELECOM, S.L.U.", "concesiones": []},
            {"op": "DS MOBILE NETWORKS, S.L.", "concesiones": n78_only},
            {"op": "DS MOBILE NETWORKS, S.L.", "concesiones": []},
        ):
            with self.subTest(digi_non_canon=digi_non_canon):
                self.assertEqual(resolve_canonical_operator_key(digi_non_canon), "digi")
                self.assertFalse(is_micro_antenna(digi_non_canon))
                self.assertFalse(is_cartel_5g_antenna(digi_non_canon))

        # Variantes de Telefónica / Movistar (incl. acentos, mayúsculas y op="" con opRaw) -> "movistar"
        # y acuerdo total entre is_cartel_5g_antenna (True) e is_micro_antenna (False) en N78+B3 y N78+B7
        for mv_variant in (
            {"op": "TELEFONICA", "concesiones": n78_b3},
            {"op": "TELEFÓNICA", "concesiones": n78_b3},
            {"op": "MOVISTAR", "concesiones": n78_b3},
            {"op": "TELEFÓNICA", "concesiones": n78_b7},
            {
                "op": "",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "concesiones": n78_b3,
            },
            {
                "op": "UNKNOWN_LEGACY_KEY",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "concesiones": n78_b3,
            },
        ):
            with self.subTest(mv_variant=mv_variant):
                self.assertEqual(resolve_canonical_operator_key(mv_variant), "movistar")
                self.assertTrue(is_cartel_5g_antenna(mv_variant))
                self.assertFalse(is_micro_antenna(mv_variant))

        # `op="otros"` explícito con `opRaw` Telefónica se mantiene como "otros" (no Cartel 5G, sí Micro)
        explicit_otros_tef = {
            "op": "otros",
            "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
            "concesiones": n78_b3,
        }
        self.assertEqual(resolve_canonical_operator_key(explicit_otros_tef), "otros")
        self.assertFalse(is_cartel_5g_antenna(explicit_otros_tef))
        self.assertTrue(is_micro_antenna(explicit_otros_tef))

        # Subcadenas con "DIGI" dentro de otras palabras en `op` o `opRaw` nunca se clasifican como "digi"
        for non_digi_name in (
            "TELEAST DIGITAL, SL",
            "DIGITAL TELECOM",
            "INDIGITAL",
            "DIGITEL",
        ):
            with self.subTest(non_digi_name=non_digi_name):
                ant_via_op = {"op": non_digi_name, "concesiones": n78_only}
                ant_via_raw = {"op": "otros", "opRaw": non_digi_name, "concesiones": n78_only}
                self.assertEqual(resolve_canonical_operator_key(ant_via_op), "otros")
                self.assertEqual(resolve_canonical_operator_key(ant_via_raw), "otros")
                self.assertTrue(is_micro_antenna(ant_via_op))
                self.assertTrue(is_micro_antenna(ant_via_raw))
                self.assertFalse(is_cartel_5g_antenna(ant_via_op))
                self.assertFalse(is_cartel_5g_antenna(ant_via_raw))

        # Otras operadoras no canónicas y vacías
        self.assertEqual(
            resolve_canonical_operator_key({"op": "AVATEL TELECOM, S.A."}),
            "orange",
        )
        self.assertEqual(
            resolve_canonical_operator_key({"op": "XFERA MÓVILES, S.A.U."}),
            "orange",
        )
        self.assertEqual(
            resolve_canonical_operator_key({"op": "ORANGE ESPAGNE, S.A.U."}),
            "orange",
        )
        self.assertEqual(
            resolve_canonical_operator_key({"op": "VODAFONE ESPAÑA, S.A.U."}),
            "vodafone",
        )
        self.assertEqual(resolve_canonical_operator_key({"op": "", "opRaw": ""}), "")
        self.assertEqual(resolve_canonical_operator_key({}), "")

    def test_unico_excludes_micros_all_operators_and_public_dataset_invariants(self) -> None:
        # Micros con N78 en Movistar, Orange y Vodafone nunca deben ser elegidos por UNICO 5G
        # y deben permitir el salto a una macro válida disponible <= 1.200 m.
        unico = [
            {"id": "u-mv-fb", "op": "movistar", "lat": 40.0000, "lon": -3.0000},
            {"id": "u-mv-only", "op": "movistar", "lat": 40.1000, "lon": -3.0000},
            {"id": "u-or-fb", "op": "orange", "lat": 40.2000, "lon": -3.0000},
            {"id": "u-vf-only", "op": "vodafone", "lat": 40.3000, "lon": -3.0000},
        ]
        real = [
            # Micro Movistar N78+B3+1910-1915 a 0 m -> excluida
            {
                "id": "MV-MICRO-1900",
                "op": "movistar",
                "lat": 40.0000,
                "lon": -3.0000,
                "concesiones": [
                    {"ref": "MM-2400001", "freq": "1805.10 - 1825.10"},
                    {"ref": "MM-2400002", "freq": "1910.00 - 1915.00"},
                    {"ref": "MM-2400003", "freq": "3460.00 - 3600.00"},
                ],
            },
            # Respaldo macro Movistar N28 a ~556 m -> seleccionada
            {
                "id": "MV-MACRO-FB",
                "op": "movistar",
                "lat": 40.0050,
                "lon": -3.0000,
                "concesiones": [{"ref": "MM-2400004", "freq": "778.00 - 788.00"}],
            },
            # Micro Movistar N78+B7+B1+B3+G9 sola a 0 m -> excluida (0)
            {
                "id": "MV-MICRO-5B",
                "op": "movistar",
                "lat": 40.1000,
                "lon": -3.0000,
                "concesiones": [
                    {"ref": "MM-2400005", "freq": "935.10 - 949.90"},
                    {"ref": "MM-2400006", "freq": "1805.10 - 1825.10"},
                    {"ref": "MM-2400007", "freq": "2110.00 - 2120.00"},
                    {"ref": "MM-2400008", "freq": "2620.00 - 2640.00"},
                    {"ref": "MM-2400009", "freq": "3460.00 - 3600.00"},
                ],
            },
            # Micro Orange N78 sola a 0 m -> excluida, cae a macro Orange N28+ a ~445 m
            {
                "id": "OR-MICRO-N78",
                "op": "orange",
                "lat": 40.2000,
                "lon": -3.0000,
                "concesiones": [{"ref": "MM-2400010", "freq": "3600.00 - 3710.00"}],
            },
            {
                "id": "OR-MACRO-N28P",
                "op": "orange",
                "lat": 40.2040,
                "lon": -3.0000,
                "concesiones": [{"ref": "MM-2400011", "freq": "758.00 - 788.00"}],
            },
            # Micro Vodafone N78+B3+G9 sola a 0 m -> excluida (0)
            {
                "id": "VF-MICRO-3B",
                "op": "vodafone",
                "lat": 40.3000,
                "lon": -3.0000,
                "concesiones": [
                    {"ref": "MM-2400012", "freq": "935.10 - 949.90"},
                    {"ref": "MM-2400013", "freq": "1805.10 - 1825.10"},
                    {"ref": "MM-2400014", "freq": "3700.00 - 3790.00"},
                ],
            },
        ]
        self.assertEqual(
            match_unico_declared_antennas_masks(unico, real),
            [BIT_N28, 0, BIT_N28_PLUS, 0],
        )

        # Verificación real sobre public/data si existe: 0 solapamiento Cartel/Micro y 0 Micros reclamadas por UNICO
        repo_root = Path(__file__).resolve().parent.parent
        antenas_path = repo_root / "public" / "data" / "antenas.json"
        unico_path = repo_root / "public" / "data" / "unico-5g.json"
        if antenas_path.exists() and unico_path.exists():
            antenas_list = json.loads(antenas_path.read_text(encoding="utf-8"))["antenas"]
            unico_list = json.loads(unico_path.read_text(encoding="utf-8"))["antenas"]
            _, claimed_idx_by_op, _ = match_unico_declared_antennas_detailed(
                unico_list, antenas_list
            )
            claimed_all = set().union(*claimed_idx_by_op.values())
            micro_mask = compute_micro_mask_for_antenas(antenas_list)
            for idx, ant in enumerate(antenas_list):
                raw = compute_antenna_rf_band_mask_raw(ant)
                is_c = is_cartel_5g_antenna(ant, raw)
                is_m = micro_mask[idx]
                self.assertFalse(is_c and is_m, msg=f"Solapamiento Cartel/Micro en {ant.get('id')}")
                if ant.get("op") == "digi":
                    self.assertFalse(is_m, msg=f"DIGI clasificada como Micro: {ant.get('id')}")
                if idx in claimed_all:
                    self.assertFalse(is_c, msg=f"Cartel 5G reclamado por UNICO: {ant.get('id')}")
                    self.assertFalse(is_m, msg=f"Micro reclamada por UNICO: {ant.get('id')}")
                    self.assertTrue(
                        bu.has_eligible_5g_declaration_in_year_range(
                            ant, bu.UNICO_ELIGIBLE_5G_MIN_YEAR, bu.UNICO_ELIGIBLE_5G_MAX_YEAR
                        ),
                        msg=f"Estación UNICO fuera de 2023-2026: {ant.get('id')}",
                    )

    def test_unico_5g_declaration_year_2023_2026_eligibility_option2(self) -> None:
        # 1) Extracción de año desde código de concesión MINETUR
        self.assertEqual(bu.extract_concession_declaration_year("M M -2300568"), 2023)
        self.assertEqual(bu.extract_concession_declaration_year("H H -2600224"), 2026)
        self.assertEqual(bu.extract_concession_declaration_year("MM-0436756"), 2004)
        self.assertEqual(bu.extract_concession_declaration_year("MM-9912345"), 1999)
        self.assertIsNone(bu.extract_concession_declaration_year("C-1"))
        self.assertIsNone(bu.extract_concession_declaration_year("SIN-CODIGO"))
        self.assertIsNone(bu.extract_concession_declaration_year(""))
        self.assertIsNone(bu.extract_concession_declaration_year(None))

        # 2) Fronteras exactas 2022 / 2023 / 2026 / 2027, Opción 2 (conserva todas las bandas 5G activas)
        #    y rechazo de 4G/N258 recientes cuando las bandas 5G elegibles son anteriores a 2023.
        unico = [
            {"id": "u-2022", "op": "movistar", "lat": 40.00, "lon": -3.0},
            {"id": "u-2023", "op": "movistar", "lat": 40.10, "lon": -3.0},
            {"id": "u-2026", "op": "movistar", "lat": 40.20, "lon": -3.0},
            {"id": "u-2027", "op": "movistar", "lat": 40.30, "lon": -3.0},
            {"id": "u-opt2-n28old-n78new", "op": "orange", "lat": 40.40, "lon": -3.0},
            {"id": "u-opt2-n78old-n28new", "op": "orange", "lat": 40.50, "lon": -3.0},
            {"id": "u-4g-new-5g-old", "op": "vodafone", "lat": 40.60, "lon": -3.0},
            {"id": "u-fallback", "op": "movistar", "lat": 40.70, "lon": -3.0},
        ]
        real = [
            # 2022 -> excluida
            {
                "id": "MV-2022",
                "op": "movistar",
                "lat": 40.00,
                "lon": -3.0,
                "concesiones": [{"ref": "MM-2200001", "freq": "778.00 - 788.00"}],
            },
            # 2023 -> elegible (límite inferior inclusive)
            {
                "id": "MV-2023",
                "op": "movistar",
                "lat": 40.10,
                "lon": -3.0,
                "concesiones": [{"ref": "MM-2300001", "freq": "778.00 - 788.00"}],
            },
            # 2026 -> elegible (límite superior inclusive)
            {
                "id": "MV-2026",
                "op": "movistar",
                "lat": 40.20,
                "lon": -3.0,
                "concesiones": [
                    {"ref": "MM-1600001", "freq": "801.00 - 811.00"},
                    {"ref": "MM-2600001", "freq": "3460.00 - 3600.00"},
                ],
            },
            # 2027 -> excluida (fuera de 2023-2026)
            {
                "id": "MV-2027",
                "op": "movistar",
                "lat": 40.30,
                "lon": -3.0,
                "concesiones": [
                    {"ref": "MM-1600002", "freq": "801.00 - 811.00"},
                    {"ref": "MM-2700001", "freq": "3460.00 - 3600.00"},
                ],
            },
            # Opción 2: N28 de 2022 + N78 de 2024 -> elegible y conserva AMBAS bandas (N78 | N28)
            {
                "id": "OR-MIX-1",
                "op": "orange",
                "lat": 40.40,
                "lon": -3.0,
                "concesiones": [
                    {"ref": "MM-2200010", "freq": "768.00 - 778.00"},
                    {"ref": "MM-2400010", "freq": "3600.00 - 3710.00"},
                ],
            },
            # Opción 2: N78 de 2021 + N28 de 2025 -> elegible y conserva AMBAS bandas (N78 | N28)
            {
                "id": "OR-MIX-2",
                "op": "orange",
                "lat": 40.50,
                "lon": -3.0,
                "concesiones": [
                    {"ref": "MM-2100020", "freq": "3600.00 - 3710.00"},
                    {"ref": "MM-2500020", "freq": "768.00 - 778.00"},
                ],
            },
            # 4G (B20) y N258 (26 GHz) de 2025 NO habilitan una N28 de 2022
            {
                "id": "VF-4G25-5G22",
                "op": "vodafone",
                "lat": 40.60,
                "lon": -3.0,
                "concesiones": [
                    {"ref": "MM-2500030", "freq": "791.00 - 801.00"},
                    {"ref": "MM-2500031", "freq": "26.50 - 27.50 GHz"},
                    {"ref": "MM-2200032", "freq": "758.00 - 768.00"},
                ],
            },
            # Salto por año: la cercana (0 m) tiene N78+N28 de 2022 -> se salta y declara la de 2024 (~556 m)
            {
                "id": "MV-OLD-NEAR",
                "op": "movistar",
                "lat": 40.70,
                "lon": -3.0,
                "concesiones": [
                    {"ref": "MM-2200040", "freq": "778.00 - 788.00"},
                    {"ref": "MM-2200041", "freq": "3460.00 - 3600.00"},
                ],
            },
            {
                "id": "MV-NEW-FAR",
                "op": "movistar",
                "lat": 40.705,
                "lon": -3.0,
                "concesiones": [{"ref": "MM-2400042", "freq": "758.00 - 788.00"}],
            },
        ]
        self.assertEqual(
            match_unico_declared_antennas_masks(unico, real),
            [
                0,
                BIT_N28,
                BIT_N78,
                0,
                BIT_N78 | BIT_N28,
                BIT_N78 | BIT_N28,
                0,
                BIT_N28_PLUS,
            ],
        )

    def test_madrid_g9_and_b3_g9_proximity_micro_rules(self) -> None:
        self.assertEqual(MICRO_CONFIRMABLE_B3_G9_MASK, BIT_B3 | BIT_G9)
        self.assertTrue(is_comunidad_de_madrid_province("MADRID"))
        self.assertTrue(is_comunidad_de_madrid_province("Comunidad de Madrid"))
        self.assertFalse(is_comunidad_de_madrid_province("BARCELONA"))
        self.assertFalse(is_comunidad_de_madrid_province(""))
        self.assertFalse(is_comunidad_de_madrid_province(None))

        g9 = [{"ref": "G9", "freq": "935.10 - 949.90"}]
        b3_g9 = [
            {"ref": "B3", "freq": "1805.10 - 1825.10"},
            {"ref": "G9", "freq": "935.10 - 949.90"},
        ]
        b7 = [{"ref": "B7", "freq": "2620.00 - 2640.00"}]

        # G9 en Comunidad de Madrid -> Micro (no-DIGI); fuera de Madrid -> False
        self.assertTrue(is_micro_antenna({"op": "movistar", "prov": "MADRID", "concesiones": g9}))
        self.assertTrue(
            is_micro_antenna({"op": "orange", "prov": "Comunidad de Madrid", "concesiones": g9})
        )
        self.assertFalse(is_micro_antenna({"op": "digi", "prov": "MADRID", "concesiones": g9}))
        self.assertFalse(
            is_micro_antenna({"op": "movistar", "prov": "BARCELONA", "concesiones": g9})
        )

        # B3+G9 candidata
        self.assertTrue(is_micro_b3_g9_candidate_band_mask(BIT_B3 | BIT_G9))
        self.assertTrue(
            is_micro_b3_g9_candidate_band_mask(BIT_B3 | BIT_G9 | BIT_HAS_UNRECOGNIZED_1900)
        )
        self.assertFalse(
            is_micro_b3_g9_candidate_band_mask(BIT_B3 | BIT_G9 | BIT_HAS_UNKNOWN_BAND)
        )
        self.assertTrue(is_micro_b3_g9_candidate_antenna({"op": "orange", "concesiones": b3_g9}))
        self.assertFalse(is_micro_b3_g9_candidate_antenna({"op": "digi", "concesiones": b3_g9}))

        # Confirmación espacial < 18 m por Micro de otra operadora (incluida G9 en Madrid)
        antenas = [
            # 0: Orange B3+G9 en BCN junto a Movistar B7 a ~10 m -> confirmada
            {"id": "A0", "op": "orange", "prov": "BARCELONA", "lat": 41.38, "lon": 2.17, "concesiones": b3_g9},
            {"id": "A1", "op": "movistar", "prov": "BARCELONA", "lat": 41.38009, "lon": 2.17, "concesiones": b7},
            # 2: Orange B3+G9 aislada -> False
            {"id": "A2", "op": "orange", "prov": "BARCELONA", "lat": 41.39, "lon": 2.17, "concesiones": b3_g9},
            # 3: Movistar B3+G9 a ~10 m de Movistar B7 (misma operadora) -> False
            {"id": "A3", "op": "movistar", "prov": "BARCELONA", "lat": 41.40, "lon": 2.17, "concesiones": b3_g9},
            {"id": "A4", "op": "movistar", "prov": "BARCELONA", "lat": 41.40009, "lon": 2.17, "concesiones": b7},
            # 5 & 6: Orange B3+G9 confirmada por Movistar G9 en Madrid (< 18 m) -> ambas True
            {"id": "A5", "op": "orange", "prov": "MADRID", "lat": 40.42, "lon": -3.70, "concesiones": b3_g9},
            {"id": "A6", "op": "movistar", "prov": "MADRID", "lat": 40.42005, "lon": -3.70, "concesiones": g9},
            # 7 & 8: Orange B3+G9 junto a Movistar G9 en BCN -> ambas False
            {"id": "A7", "op": "orange", "prov": "BARCELONA", "lat": 41.41, "lon": 2.17, "concesiones": b3_g9},
            {"id": "A8", "op": "movistar", "prov": "BARCELONA", "lat": 41.41005, "lon": 2.17, "concesiones": g9},
        ]
        self.assertEqual(
            compute_micro_mask_for_antenas(antenas),
            [True, True, False, False, True, True, True, False, False],
        )

    def test_micro_exact_zero_meter_macro_exclusion_rule(self) -> None:
        macro_b20 = [{"ref": "M-20", "freq": "801.00 - 811.00"}]
        macro_n78_b20 = [
            {"ref": "M-20", "freq": "801.00 - 811.00"},
            {"ref": "M-78", "freq": "3460.00 - 3600.00"},
        ]
        cartel_b3 = [
            {"ref": "C-B3", "freq": "1805.10 - 1825.10"},
            {"ref": "C-78", "freq": "3460.00 - 3600.00"},
        ]
        cartel_b7 = [
            {"ref": "C-B7", "freq": "2620.00 - 2640.00"},
            {"ref": "C-78", "freq": "3460.00 - 3600.00"},
        ]
        n78_only = [{"ref": "N78", "freq": "3500.00 - 3600.00"}]
        n78_b3_b7 = [
            {"ref": "B3", "freq": "1805.10 - 1825.10"},
            {"ref": "B7", "freq": "2620.00 - 2640.00"},
            {"ref": "N78", "freq": "3460.00 - 3600.00"},
        ]
        b7_only = [{"ref": "B7", "freq": "2620.00 - 2640.00"}]
        g9_only = [{"ref": "G9", "freq": "935.10 - 949.90"}]
        b3_g9 = [
            {"ref": "B3", "freq": "1805.10 - 1825.10"},
            {"ref": "G9", "freq": "935.10 - 949.90"},
        ]

        # 1) Micro intrínseca a 0 m de macro de otra operadora -> descalificada; a > 0 m (~1 m) -> sigue Micro
        ant_other_op = [
            {"id": "M-MAC", "op": "movistar", "prov": "MADRID", "lat": 40.40, "lon": -3.70, "concesiones": macro_b20},
            {"id": "O-MIC-0M", "op": "orange", "prov": "MADRID", "lat": 40.40, "lon": -3.70, "concesiones": b7_only},
            {"id": "O-EMPTY-0M", "op": "orange", "prov": "MADRID", "lat": 40.40, "lon": -3.70, "concesiones": []},
            {"id": "O-G9-MAD-0M", "op": "orange", "prov": "MADRID", "lat": 40.40, "lon": -3.70, "concesiones": g9_only},
            {"id": "O-MIC-1M", "op": "orange", "prov": "MADRID", "lat": 40.400009, "lon": -3.70, "concesiones": b7_only},
        ]
        self.assertEqual(
            compute_micro_mask_for_antenas(ant_other_op),
            [False, False, False, False, True],
        )
        # Incluso con max_distance_meters=0 la exclusión a 0 m sigue activa
        self.assertEqual(
            compute_micro_mask_for_antenas(ant_other_op, max_distance_meters=0),
            [False, False, False, False, True],
        )

        # 2) Misma operadora Movistar 2×N78 a 0 m: la macro descalifica a la micro por bandas
        ant_mv_2xn78 = [
            {"id": "MV-MAC-N78", "op": "movistar", "lat": 40.41, "lon": -3.71, "concesiones": macro_n78_b20},
            {"id": "MV-MIC-N78", "op": "movistar", "lat": 40.41, "lon": -3.71, "concesiones": n78_only},
            {"id": "MV-MIC-N78-B3B7", "op": "movistar", "lat": 40.41, "lon": -3.71, "concesiones": n78_b3_b7},
        ]
        self.assertEqual(
            compute_micro_mask_for_antenas(ant_mv_2xn78),
            [False, False, False],
        )

        # 3) B3+G9:
        #    - Directa a 0 m de macro (aunque haya micro intrínseca superviviente < 18 m) -> False
        #    - Cascada: no está a 0 m de macro, pero su única micro vecina < 18 m está a 0 m de macro -> False
        #    - Superviviente: B3+G9 a 0 m de micro intrínseca de otra operadora sin macro -> True
        ant_b3g9 = [
            # Escena A (directa): macro en (41.00, 2.00), B3+G9 en (41.00, 2.00), micro superviviente a ~5 m
            {"id": "A-MAC", "op": "vodafone", "lat": 41.00, "lon": 2.00, "concesiones": macro_b20},
            {"id": "A-B3G9", "op": "orange", "lat": 41.00, "lon": 2.00, "concesiones": b3_g9},
            {"id": "A-SURV", "op": "movistar", "lat": 41.000045, "lon": 2.00, "concesiones": b7_only},
            # Escena B (cascada): B3+G9 en (41.10, 2.00), única micro vecina en (41.100045, 2.00) junto a macro a 0 m
            {"id": "B-B3G9", "op": "orange", "lat": 41.10, "lon": 2.00, "concesiones": b3_g9},
            {"id": "B-MIC-DISQ", "op": "movistar", "lat": 41.100045, "lon": 2.00, "concesiones": b7_only},
            {"id": "B-MAC", "op": "vodafone", "lat": 41.100045, "lon": 2.00, "concesiones": macro_b20},
            # Escena C (sin macro): B3+G9 en (41.20, 2.00) a 0 m de micro intrínseca de otra operadora
            {"id": "C-B3G9", "op": "orange", "lat": 41.20, "lon": 2.00, "concesiones": b3_g9},
            {"id": "C-MIC", "op": "movistar", "lat": 41.20, "lon": 2.00, "concesiones": b7_only},
        ]
        self.assertEqual(
            compute_micro_mask_for_antenas(ant_b3g9),
            [False, False, True, False, False, False, True, True],
        )

        # 4) Cartel 5G (N78+B3 o N78+B7 Movistar) a 0 m NO es macro y NO descalifica micros ni B3+G9
        ant_cartel = [
            {"id": "CT-B3", "op": "movistar", "lat": 41.30, "lon": 2.10, "concesiones": cartel_b3},
            {"id": "OR-MIC-B3", "op": "orange", "lat": 41.30, "lon": 2.10, "concesiones": b7_only},
            {"id": "VF-B3G9-B3", "op": "vodafone", "lat": 41.30, "lon": 2.10, "concesiones": b3_g9},
            {"id": "CT-B7", "op": "movistar", "lat": 41.31, "lon": 2.10, "concesiones": cartel_b7},
            {"id": "OR-MIC-B7", "op": "orange", "lat": 41.31, "lon": 2.10, "concesiones": n78_only},
        ]
        self.assertEqual(
            compute_micro_mask_for_antenas(ant_cartel),
            [False, True, True, False, True],
        )

        # 5) DIGI SÍ es macro y descalifica tanto micro intrínseca como B3+G9 a 0 m
        ant_digi = [
            {"id": "DG", "op": "digi", "opRaw": "DIGI SPAIN TELECOM, S.L.U.", "lat": 41.40, "lon": 2.20, "concesiones": b7_only},
            {"id": "OR-MIC", "op": "orange", "lat": 41.40, "lon": 2.20, "concesiones": b7_only},
            {"id": "VF-B3G9", "op": "vodafone", "lat": 41.40, "lon": 2.20, "concesiones": b3_g9},
            {"id": "MV-SURV", "op": "movistar", "lat": 41.400045, "lon": 2.20, "concesiones": b7_only},
        ]
        self.assertEqual(
            compute_micro_mask_for_antenas(ant_digi),
            [False, False, False, True],
        )

        # 6) Normalización -0.0 / 0.0
        ant_neg_zero = [
            {"id": "MAC-NZ", "op": "vodafone", "lat": -0.0, "lon": -0.0, "concesiones": macro_b20},
            {"id": "MIC-PZ", "op": "orange", "lat": 0.0, "lon": 0.0, "concesiones": b7_only},
            {"id": "MAC-PZ", "op": "movistar", "lat": 0.0, "lon": 4.0, "concesiones": macro_b20},
            {"id": "MIC-NZ", "op": "orange", "lat": -0.0, "lon": 4.0, "concesiones": b7_only},
        ]
        self.assertEqual(
            compute_micro_mask_for_antenas(ant_neg_zero),
            [False, False, False, False],
        )

        # 7) Coordenadas no finitas / None / bool ignoradas sin fallar ni contaminar exact_macro_coords
        ant_bad_coords = [
            {"id": "MAC-NAN", "op": "vodafone", "lat": float("nan"), "lon": -3.0, "concesiones": macro_b20},
            {"id": "MAC-INF", "op": "vodafone", "lat": float("inf"), "lon": -3.0, "concesiones": macro_b20},
            {"id": "MAC-NINF", "op": "vodafone", "lat": float("-inf"), "lon": -3.0, "concesiones": macro_b20},
            {"id": "MAC-NONE", "op": "vodafone", "lat": None, "lon": -3.0, "concesiones": macro_b20},
            {"id": "MAC-BOOL", "op": "vodafone", "lat": True, "lon": False, "concesiones": macro_b20},
            {"id": "MIC-NAN", "op": "orange", "lat": float("nan"), "lon": -3.0, "concesiones": b7_only},
            {"id": "MIC-VALID-ZERO", "op": "orange", "lat": 0.0, "lon": 0.0, "concesiones": b7_only},
            {"id": "B3G9-NAN", "op": "movistar", "lat": float("nan"), "lon": -3.0, "concesiones": b3_g9},
        ]
        self.assertEqual(
            compute_micro_mask_for_antenas(ant_bad_coords),
            [False, False, False, False, False, True, True, False],
        )

        # 8) Paridad de precomputed_raw_masks y efecto en match_unico_declared_antennas_masks
        raw_masks = [compute_antenna_rf_band_mask_raw(a) for a in ant_b3g9]
        self.assertEqual(
            compute_micro_mask_for_antenas(ant_b3g9, precomputed_raw_masks=raw_masks),
            compute_micro_mask_for_antenas(ant_b3g9),
        )

        unico = [
            {"id": "u-rescued-digi", "op": "orange", "lat": 42.00, "lon": -3.50},
            {"id": "u-rescued-sameop", "op": "movistar", "lat": 42.10, "lon": -3.50},
            {"id": "u-cartel-still-micro", "op": "orange", "lat": 42.20, "lon": -3.50},
        ]
        real_unico = [
            {
                "id": "OR-RESCUED",
                "op": "orange",
                "lat": 42.00,
                "lon": -3.50,
                "concesiones": [
                    {"ref": "MM-2400001", "freq": "1825.10 - 1845.10"},
                    {"ref": "MM-2400002", "freq": "3600.00 - 3710.00"},
                ],
            },
            {
                "id": "DG-MACRO",
                "op": "digi",
                "opRaw": "DIGI SPAIN TELECOM, S.L.U.",
                "lat": 42.00,
                "lon": -3.50,
                "concesiones": [{"ref": "DG-2400001", "freq": "1805.00 - 1815.00"}],
            },
            {
                "id": "MV-RESCUED",
                "op": "movistar",
                "lat": 42.10,
                "lon": -3.50,
                "concesiones": [
                    {"ref": "MM-2400010", "freq": "1805.10 - 1825.10"},
                    {"ref": "MM-2400011", "freq": "2620.00 - 2640.00"},
                    {"ref": "MM-2400012", "freq": "3460.00 - 3600.00"},
                ],
            },
            {
                "id": "MV-MACRO-B20",
                "op": "movistar",
                "lat": 42.10,
                "lon": -3.50,
                "concesiones": [{"ref": "MM-1600001", "freq": "801.00 - 811.00"}],
            },
            {
                "id": "OR-BY-CARTEL",
                "op": "orange",
                "lat": 42.20,
                "lon": -3.50,
                "concesiones": [
                    {"ref": "MM-2400020", "freq": "2620.00 - 2640.00"},
                    {"ref": "MM-2400021", "freq": "3600.00 - 3710.00"},
                ],
            },
            {
                "id": "MV-CARTEL",
                "op": "movistar",
                "lat": 42.20,
                "lon": -3.50,
                "concesiones": [
                    {"ref": "MM-2400022", "freq": "1805.10 - 1825.10"},
                    {"ref": "MM-2400023", "freq": "3460.00 - 3600.00"},
                ],
            },
        ]
        self.assertEqual(
            match_unico_declared_antennas_masks(unico, real_unico),
            [BIT_N78, BIT_N78, 0],
        )


if __name__ == "__main__":
    unittest.main()
