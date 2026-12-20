#!/usr/bin/env python3
"""Suite de pruebas unitarias para `scripts/fetch_antenas.py`."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import gzip
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock
import urllib.error

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import build_unico_5g as bu  # noqa: E402
import fetch_antenas as fa  # noqa: E402
import publish_scan_status as pss  # noqa: E402


class FakeClock:
    def __init__(self) -> None:
        self.now = 100.0
        self.sleeps: list[float] = []

    def time(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.sleeps.append(round(seconds, 6))
        self.now += seconds


class FetchAntenasUnitTests(unittest.TestCase):
    def test_decode_iso_8859_1_preserves_spanish_characters(self) -> None:
        sample = {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "id": "TELEFÓNICA MÓVILES ESPAÑA, S.A.U. - 1500238",
                    "geometry": {"type": "Point", "coordinates": [-8.401234, 43.362345]},
                    "properties": {
                        "Gis_ID": "1500238",
                        "Gis_Latitud": "43.362345",
                        "Gis_Longitud": "-8.401234",
                        "Gis_Codigo": "TELEFÓNICA MÓVILES ESPAÑA, S.A.U. - 1500238",
                        "Dirección": "CL NUESTRA SEÑORA DE FÁTIMA, 33. CORUÑA (A), CORUÑA (A)",
                    },
                }
            ],
        }
        latin1_bytes = json.dumps(sample, ensure_ascii=False).encode("iso-8859-1")
        features = fa.decode_infoantenas_payload(latin1_bytes)
        self.assertEqual(len(features), 1)
        rec = fa.parse_feature(features[0])
        self.assertIsNotNone(rec)
        assert rec is not None
        self.assertEqual(rec["op"], "movistar")
        self.assertEqual(rec["opRaw"], "TELEFÓNICA MÓVILES ESPAÑA, S.A.U.")
        self.assertEqual(rec["dir"], "CL NUESTRA SEÑORA DE FÁTIMA, 33")
        self.assertEqual(rec["mun"], "CORUÑA (A)")
        self.assertEqual(rec["prov"], "A CORUÑA")

        # Gzipped Latin-1 payload & empty payloads
        gz_bytes = gzip.compress(latin1_bytes)
        self.assertEqual(len(fa.decode_infoantenas_payload(gz_bytes)), 1)
        self.assertEqual(fa.decode_infoantenas_payload(b"{}"), [])
        self.assertEqual(fa.decode_infoantenas_payload(b""), [])

    def test_operator_classification_all_groups(self) -> None:
        self.assertEqual(
            fa.OPERATOR_ORDER,
            ("movistar", "orange", "vodafone", "digi", "otros"),
        )
        self.assertNotIn("masmovil", fa.OPERATOR_NAMES)
        cases = [
            ("TELEFONICA MOVILES ESPAÑA, S.A.U.", "movistar", False),
            ("MOVISTAR INFRAESTRUCTURAS", "movistar", False),
            ("ORANGE ESPAGNE, S.A.U.", "orange", False),
            ("MASORANGE, S.L.", "orange", False),
            ("VODAFONE ESPAÑA, S.A.U.", "vodafone", False),
            ("XFERA MOVILES, S.A.U.", "orange", True),
            ("XFERA MÓVILES, S.A.U.", "orange", True),
            ("GRUPO MÁSMÓVIL TELECOM", "orange", True),
            ("YOIGO RED", "orange", True),
            ("EUSKALTEL, S.A.", "orange", True),
            ("R CABLE Y TELECOMUNICACIONES GALICIA, S.A.", "orange", True),
            ("TELECABLE DE ASTURIAS, S.A.", "orange", True),
            ("RETEVISION MOVIL SA", "orange", True),
            ("RETEVISIÓN MÓVIL, S.A.", "orange", True),
            ("DS MOBILE NETWORKS, S.L.", "digi", False),
            ("DIGI SPAIN TELECOM, S.L.U.", "digi", False),
            ("RETEVISION I, S.A.U.", "otros", False),
            ("TELEAST DIGITAL, SL", "otros", False),
            ("TRADIA TELECOM, S.A.", "otros", False),
        ]
        for raw, expected, expected_xfera in cases:
            with self.subTest(raw=raw):
                self.assertEqual(fa.classify_operator(raw), expected)
                self.assertEqual(fa.is_xfera_entity(raw), expected_xfera)

    def test_parse_direccion_with_dots_commas_and_ine_fallback(self) -> None:
        self.assertEqual(len(fa.INE_PROVINCES), 52)
        for code_num in range(1, 53):
            self.assertIn(f"{code_num:02d}", fa.INE_PROVINCES)

        # Calle con punto numérico y coma S/N
        d1, m1, p1 = fa.parse_direccion("MPG 20.304, S/N. MADRID, MADRID", gid="2809999")
        self.assertEqual((d1, m1, p1), ("MPG 20.304, S/N", "MADRID", "MADRID"))

        # Calle con múltiples comas
        d2, m2, p2 = fa.parse_direccion(
            "VP CALLE MANACOR, 4, 4. PALMA, ILLES BALEARS", gid="0700004"
        )
        self.assertEqual((d2, m2, p2), ("VP CALLE MANACOR, 4, 4", "PALMA", "ILLES BALEARS"))

        # Provincias bilingües o con artículo entre paréntesis
        _, _, p_las_palmas = fa.parse_direccion(
            "CL LEON Y CASTILLO, 244. PALMAS DE GRAN CANARIA (LAS), PALMAS (LAS)",
            gid="CANR0012A",
        )
        self.assertEqual(p_las_palmas, "LAS PALMAS")

        _, _, p_alava = fa.parse_direccion(
            "CL FRANCIA, 32. VITORIA-GASTEIZ, ARABA/ÁLAVA", gid="0100253"
        )
        self.assertEqual(p_alava, "ÁLAVA")

        # Dirección truncada sin municipio/provincia -> no debe tomar "14" como provincia; usa INE 41 (SEVILLA)
        d3, m3, p3 = fa.parse_direccion("CL MAYOR, 14", gid="4100123")
        self.assertEqual((d3, m3, p3), ("CL MAYOR, 14", "", "SEVILLA"))

        # Dirección vacía con GID alfanumérico de Ceuta / Canarias
        self.assertEqual(
            fa.parse_direccion("", gid="CYMR1001F", lat=35.889, lon=-5.316)[2],
            "CEUTA",
        )
        self.assertEqual(
            fa.parse_direccion("", gid="CANR9999Z", lat=28.463, lon=-16.251)[2],
            "SANTA CRUZ DE TENERIFE",
        )

    def test_grid_covers_all_spanish_borders_and_archipelagos(self) -> None:
        boxes = fa.build_initial_grid("all")
        self.assertGreaterEqual(len(boxes), 180)
        self.assertLessEqual(len(boxes), 220)
        self.assertEqual(len(boxes), 196)

        must_cover_points = {
            "Estaca de Bares (Galicia N)": (-7.679, 43.789),
            "Cabo Fisterra (Galicia O)": (-9.272, 42.882),
            "A Guarda (Pontevedra SO)": (-8.874, 41.901),
            "Lobios / Xurés (Ourense S)": (-8.106, 41.835),
            "Fuentes de Oñoro (Salamanca O)": (-6.813, 40.589),
            "Olivenza (Badajoz O)": (-7.100, 38.685),
            "Ayamonte (Huelva SO)": (-7.406, 37.214),
            "Tarifa (Cádiz S)": (-5.606, 36.013),
            "Ceuta": (-5.316, 35.889),
            "Melilla": (-2.938, 35.292),
            "Islas Chafarinas": (-2.431, 35.181),
            "Isla de Alborán": (-3.034, 35.939),
            "Cabo de Gata (Almería SE)": (-2.192, 36.722),
            "Cabo de la Nao (Alicante E)": (0.233, 38.732),
            "Formentera (Baleares S)": (1.428, 38.695),
            "Palma (Mallorca)": (2.650, 39.570),
            "Maó (Menorca E)": (4.265, 39.888),
            "Cap de Creus (Girona E)": (3.316, 42.319),
            "Llívia (Girona Pirineos)": (1.981, 42.464),
            "Val d'Aran (Lleida N)": (0.796, 42.704),
            "Hondarribia (Gipuzkoa NE)": (-1.791, 43.362),
            "El Hierro (Canarias SO)": (-18.010, 27.740),
            "La Palma (Canarias NO)": (-17.850, 28.680),
            "Santa Cruz de Tenerife": (-16.252, 28.464),
            "Las Palmas de Gran Canaria": (-15.413, 28.100),
            "La Graciosa / Lanzarote (Canarias NE)": (-13.505, 29.252),
            "Madrid": (-3.704, 40.417),
            "Barcelona": (2.173, 41.385),
        }

        for name, (lon, lat) in must_cover_points.items():
            covered = any(
                b[0] <= lon <= b[2] and b[1] <= lat <= b[3] for b in boxes
            )
            self.assertTrue(covered, f"Punto español sin cobertura en rejilla: {name} ({lon}, {lat})")

    def test_quadtree_subdivision_dedup_rate_limit_retries_and_checkpoint(self) -> None:
        clock = FakeClock()
        attempts_on_ne = 0

        def make_fake_feature(idx: int, lon: float, lat: float) -> dict:
            gid = f"28{idx:05d}"
            code = f"VODAFONE ESPAÑA, S.A.U. - {gid}"
            return {
                "type": "Feature",
                "id": code,
                "geometry": {"type": "Point", "coordinates": [lon, lat]},
                "properties": {
                    "Gis_ID": gid,
                    "Gis_Latitud": f"{lat:.6f}",
                    "Gis_Longitud": f"{lon:.6f}",
                    "Gis_Codigo": code,
                    "Dirección": f"CL ALCALÁ, {idx}. MADRID, MADRID",
                },
            }

        # La primera celda de `sample` devuelve 1000 -> subdivide en 4 cuadrantes.
        # Cada cuadrante devuelve 3 estaciones (con la #0 duplicada en todos los cuadrantes).
        sample_boxes = fa.build_initial_grid("sample")
        first_root = sample_boxes[0]

        def fake_fetch(bbox: fa.BBox, zoom: int) -> list[dict]:
            nonlocal attempts_on_ne
            self.assertEqual(zoom, 7)
            if bbox == first_root:
                return [make_fake_feature(i, -3.700, 40.415) for i in range(1000)]

            quadrants = fa.subdivide_bbox(first_root)
            if bbox == quadrants[1] and attempts_on_ne < 2:
                attempts_on_ne += 1
                raise urllib.error.URLError("transient timeout")

            base = int(abs(round(bbox[0] * 1000))) * 10
            return [
                make_fake_feature(0, -3.700, 40.415),  # Duplicada globalmente
                make_fake_feature(base + 1001, (bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2),
            ]

        with tempfile.TemporaryDirectory() as tmpdir:
            ckpt_path = Path(tmpdir) / "crawl.checkpoint.json"
            out_path = Path(tmpdir) / "antenas.json"

            crawler = fa.InfoantenasCrawler(
                delay_seconds=1.0,
                checkpoint_path=ckpt_path,
                checkpoint_every=2,
                fetch_fn=fake_fetch,
                sleep_fn=clock.sleep,
                clock_fn=clock.time,
            )
            dataset = crawler.crawl(region="sample")
            size_bytes = fa.write_compact_dataset(dataset, out_path)

            # 1 raíz Madrid (1000 -> subdivide) + 4 hijos Madrid (con 2 reintentos en NE) + 1 raíz Barcelona = 8 llamadas HTTP
            self.assertEqual(crawler.subdivided_boxes, 1)
            self.assertEqual(crawler.grid_boxes_visited, 6)
            self.assertEqual(crawler.requests_count, 8)
            self.assertIn(2.0, clock.sleeps)
            self.assertIn(4.0, clock.sleeps)
            self.assertTrue(any(abs(s - 1.0) < 1e-6 for s in clock.sleeps))

            # Verificar JSON compacto y esquema AntenasDataset
            self.assertGreater(size_bytes, 100)
            loaded = json.loads(out_path.read_text(encoding="utf-8"))
            self.assertEqual(
                set(loaded.keys()),
                {
                    "schemaVersion",
                    "updatedAt",
                    "sourceUrl",
                    "total",
                    "crawlStats",
                    "operators",
                    "provinces",
                    "antenas",
                },
            )
            self.assertEqual(loaded["schemaVersion"], fa.ANTENAS_SCHEMA_VERSION)
            self.assertEqual(loaded["total"], len(loaded["antenas"]))
            self.assertTrue(loaded["crawlStats"]["isPartialSeed"])
            self.assertEqual(set(loaded["operators"].keys()), set(fa.OPERATOR_ORDER))
            self.assertEqual(loaded["provinces"][0]["provincia"], "MADRID")

            # Verificar reanudación desde checkpoint sin repetir peticiones HTTP
            resumed = fa.InfoantenasCrawler(
                delay_seconds=1.0,
                checkpoint_path=ckpt_path,
                fetch_fn=lambda *_: (_ for _ in ()).throw(AssertionError("No debe hacer HTTP al reanudar")),
                sleep_fn=clock.sleep,
                clock_fn=clock.time,
            )
            resumed_dataset = resumed.crawl(region="sample")
            self.assertEqual(resumed_dataset["total"], dataset["total"])

    def test_vodafone_duplicates_under_35m_fused_and_counted_as_one(self) -> None:
        self.assertEqual(fa.DEFAULT_VODAFONE_FUSION_M, 35.0)
        # 3 declaraciones de Vodafone en A Coruña a < 35 m (~0 m y ~28.0 m):
        # "00144693" (con 2 ceros), "0144693" (con 1 cero a ~28 m y dirección completa),
        # "144693" (canónico sin ceros, sin dir para comprobar relleno de campos).
        lat_base, lon_base = 42.897686, -8.704622
        lat_28m = 42.897938  # ~28.02 m al norte
        dist_28m = fa.haversine_m(lat_base, lon_base, lat_28m, lon_base)
        self.assertGreater(dist_28m, 25.0)
        self.assertLess(dist_28m, 35.0)

        records = [
            {
                "id": "VODAFONE ESPAÑA, S.A. - 00144693",
                "gid": "00144693",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.",
                "lat": lat_base,
                "lon": lon_base,
                "dir": "LG PG 78 PARC 9000 - ARUFE, S/N",
                "mun": "AMES",
                "prov": "A CORUÑA",
            },
            {
                "id": "VODAFONE ESPAÑA, S.A. - 0144693",
                "gid": "0144693",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.",
                "lat": lat_28m,
                "lon": lon_base,
                "dir": "LG PG 78 PARC 9000 - ARUFE, S/N",
                "mun": "AMES",
                "prov": "A CORUÑA",
            },
            {
                "id": "VODAFONE ESPAÑA, S.A.U. - 144693",
                "gid": "144693",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "lat": lat_base,
                "lon": lon_base,
                "dir": "",
                "mun": "AMES",
                "prov": "A CORUÑA",
            },
        ]

        crawl_stats = {
            "requestsCount": 1,
            "durationSeconds": 1.0,
            "gridBoxesVisited": 1,
            "subdividedBoxes": 0,
            "zoomParam": 7,
            "delaySeconds": 1.0,
        }
        dataset = fa.build_dataset(records, crawl_stats=crawl_stats, updated_at="2026-11-15T18:51:08Z")

        self.assertEqual(dataset["crawlStats"]["vodafoneFusedDuplicates"], 2)
        self.assertEqual(dataset["total"], 1)
        self.assertEqual(len(dataset["antenas"]), 1)
        self.assertEqual(dataset["operators"]["vodafone"]["count"], 1)
        self.assertEqual(len(dataset["provinces"]), 1)
        self.assertEqual(dataset["provinces"][0]["provincia"], "A CORUÑA")
        self.assertEqual(dataset["provinces"][0]["count"], 1)
        self.assertEqual(dataset["provinces"][0]["byOperator"], {"vodafone": 1})

        fused_ant = dataset["antenas"][0]
        self.assertEqual(fused_ant["gid"], "144693")
        self.assertEqual(fused_ant["lat"], lat_base)
        self.assertEqual(fused_ant["lon"], lon_base)
        self.assertEqual(fused_ant["dir"], "LG PG 78 PARC 9000 - ARUFE, S/N")
        self.assertEqual(fused_ant["mergedGids"], ["144693", "0144693", "00144693"])

        # Verificación de malla espacial este-oeste en el extremo norte de España (lat = 43.8°):
        # 0.00042° de longitud equivalen a ~33.7 m (< 35 m) y no deben perderse entre celdas.
        north_lat = 43.800000
        lon_w = -7.680100
        lon_e = -7.679680  # ~33.7 m al este
        ew_dist = fa.haversine_m(north_lat, lon_w, north_lat, lon_e)
        self.assertGreater(ew_dist, 30.0)
        self.assertLess(ew_dist, 35.0)
        ew_fused, ew_dups = fa.fuse_vodafone_duplicates(
            [
                {
                    "id": "VODAFONE ESPAÑA, S.A.U. - 150901",
                    "gid": "150901",
                    "op": "vodafone",
                    "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                    "lat": north_lat,
                    "lon": lon_w,
                    "dir": "CABO ESTACA DE BARES",
                    "mun": "MAÑÓN",
                    "prov": "A CORUÑA",
                },
                {
                    "id": "VODAFONE ESPAÑA, S.A. - 0150901",
                    "gid": "0150901",
                    "op": "vodafone",
                    "opRaw": "VODAFONE ESPAÑA, S.A.",
                    "lat": north_lat,
                    "lon": lon_e,
                    "dir": "CABO ESTACA DE BARES",
                    "mun": "MAÑÓN",
                    "prov": "A CORUÑA",
                },
            ]
        )
        self.assertEqual(ew_dups, 1)
        self.assertEqual(len(ew_fused), 1)
        self.assertEqual(ew_fused[0]["mergedGids"], ["150901", "0150901"])

        # Idempotencia al volver a pasar el dataset ya fusionado por build_dataset
        rebuilt = fa.build_dataset(
            dataset["antenas"],
            crawl_stats=dataset["crawlStats"],
            updated_at=dataset["updatedAt"],
        )
        self.assertEqual(rebuilt["total"], 1)
        self.assertEqual(rebuilt["crawlStats"]["vodafoneFusedDuplicates"], 2)
        self.assertEqual(rebuilt["antenas"][0]["mergedGids"], ["144693", "0144693", "00144693"])

    def test_vodafone_stations_at_35m_or_more_are_not_fused(self) -> None:
        # 0.000342 grados de latitud son ~38.03 metros (>= 35 m)
        lat1, lon1 = 40.416800, -3.703800
        lat2, lon2 = 40.417142, -3.703800
        dist_m = fa.haversine_m(lat1, lon1, lat2, lon2)
        self.assertGreaterEqual(dist_m, 35.0)
        self.assertLess(dist_m, 40.0)

        records = [
            {
                "id": "VODAFONE ESPAÑA, S.A.U. - 280100",
                "gid": "280100",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "lat": lat1,
                "lon": lon1,
                "dir": "PUERTA DEL SOL 1",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "VODAFONE ESPAÑA, S.A.U. - 280101",
                "gid": "280101",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "lat": lat2,
                "lon": lon2,
                "dir": "PUERTA DEL SOL 3",
                "mun": "MADRID",
                "prov": "MADRID",
            },
        ]

        fused, dup_count = fa.fuse_vodafone_duplicates(records)
        self.assertEqual(dup_count, 0)
        self.assertEqual(len(fused), 2)
        self.assertNotIn("mergedGids", fused[0])
        self.assertNotIn("mergedGids", fused[1])

    def test_telefonica_and_other_operators_under_35m_are_never_fused(self) -> None:
        # Estaciones de Telefónica (movistar) en la MISMA coordenada exacta (0 m) sí
        # se fusionan entre sí, pero a ~15 m o ~30 m (coordenadas distintas) JAMÁS
        # deben fusionarse entre ellas, ni tampoco con Orange o Vodafone.
        base_lat, base_lon = 40.416800, -3.703800
        lat_15m = 40.416935  # ~15.01 m
        lat_30m = 40.417070  # ~30.02 m
        self.assertAlmostEqual(fa.haversine_m(base_lat, base_lon, base_lat, base_lon), 0.0)
        self.assertTrue(14.0 <= fa.haversine_m(base_lat, base_lon, lat_15m, base_lon) <= 16.0)
        self.assertTrue(29.0 <= fa.haversine_m(base_lat, base_lon, lat_30m, base_lon) <= 31.0)

        records = [
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001",
                "gid": "2800001",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": base_lat,
                "lon": base_lon,
                "dir": "GRAN VIA 28",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800002",
                "gid": "2800002",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": base_lat,  # 0 m exactos respecto a 2800001 -> SÍ fusiona
                "lon": base_lon,
                "dir": "GRAN VIA 28",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800003",
                "gid": "2800003",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": lat_15m,  # ~15 m -> NO fusiona
                "lon": base_lon,
                "dir": "GRAN VIA 30",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800004",
                "gid": "2800004",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": lat_30m,  # ~30 m (< 35 m) -> NO fusiona
                "lon": base_lon,
                "dir": "GRAN VIA 32",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - 2800005",
                "gid": "2800005",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.416805,  # ~0.7 m
                "lon": -3.703805,
                "dir": "GRAN VIA 28",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "VODAFONE ESPAÑA, S.A.U. - 289001",
                "gid": "289001",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "lat": 40.416802,  # Co-ubicada con Movistar/Orange, pero única de Vodafone
                "lon": -3.703802,
                "dir": "GRAN VIA 28",
                "mun": "MADRID",
                "prov": "MADRID",
            },
        ]

        dataset = fa.build_dataset(
            records,
            crawl_stats={
                "requestsCount": 1,
                "durationSeconds": 0.5,
                "gridBoxesVisited": 1,
                "subdividedBoxes": 0,
                "zoomParam": 7,
                "delaySeconds": 1.0,
            },
        )
        self.assertEqual(dataset["crawlStats"]["vodafoneFusedDuplicates"], 0)
        self.assertEqual(dataset["crawlStats"]["exactCoordFusedDuplicates"], 1)
        self.assertEqual(dataset["total"], 5)
        self.assertEqual(dataset["operators"]["movistar"]["count"], 3)
        self.assertEqual(dataset["operators"]["orange"]["count"], 1)
        self.assertEqual(dataset["operators"]["vodafone"]["count"], 1)
        self.assertEqual(dataset["provinces"][0]["byOperator"]["movistar"], 3)
        movistar_antenas = [a for a in dataset["antenas"] if a["op"] == "movistar"]
        self.assertEqual(len(movistar_antenas), 3)
        by_gid = {a["gid"]: a for a in movistar_antenas}
        self.assertEqual(by_gid["2800001"]["mergedGids"], ["2800001", "2800002"])
        self.assertNotIn("mergedGids", by_gid["2800003"])
        self.assertNotIn("mergedGids", by_gid["2800004"])

    def test_classify_frequency_band_all_spanish_allocations(self) -> None:
        cases = [
            (758.0, 768.0, "700 MHz"),
            (832.0, 842.0, "800 MHz"),
            (935.10, 949.90, "900 MHz"),
            (1452.0, 1472.0, "1500 MHz"),
            (1805.10, 1825.10, "1800 MHz"),
            (2155.0, 2170.0, "2100 MHz"),
            (2620.0, 2640.0, "2600 MHz"),
            (3460.0, 3600.0, "3500 MHz"),
            (25.70, 26.70, "26 GHz"),
            (26.70, 27.10, "26 GHz"),
            (26500.0, 27500.0, "26 GHz"),
            (450.0, 460.0, "455 MHz"),
        ]
        for min_mhz, max_mhz, expected in cases:
            with self.subTest(min_mhz=min_mhz, max_mhz=max_mhz):
                self.assertEqual(
                    fa.classify_frequency_band(min_mhz, max_mhz),
                    expected,
                )

        # Verificar orden numérico de bandas y frecuencias sin duplicados
        bandas, frecuencias = fa.summarize_frequency_ranges(
            [
                (26500.0, 27500.0),
                (3460.0, 3600.0),
                (935.1, 949.9),
                (935.10, 949.90),
                (758.0, 768.0),
                (2155.0, 2170.0),
                (832.0, 842.0),
                (2620.0, 2640.0),
                (1805.1, 1825.1),
            ]
        )
        self.assertEqual(
            bandas,
            [
                "700 MHz",
                "800 MHz",
                "900 MHz",
                "1800 MHz",
                "2100 MHz",
                "2600 MHz",
                "3500 MHz",
                "26 GHz",
            ],
        )
        self.assertEqual(
            frecuencias,
            [
                "758.00 - 768.00",
                "832.00 - 842.00",
                "935.10 - 949.90",
                "1805.10 - 1825.10",
                "2155.00 - 2170.00",
                "2620.00 - 2640.00",
                "3460.00 - 3600.00",
                "26500.00 - 27500.00",
            ],
        )

    def test_mmwave_26ghz_unification_and_legacy_label_normalization(self) -> None:
        # Las concesiones mmWave declaradas en MINETUR sin unidad GHz (25.70..27.10)
        # clasifican y se unifican en una sola entrada "26 GHz" situada tras "3500 MHz".
        self.assertEqual(fa.classify_frequency_band(25.70, 26.70), "26 GHz")
        self.assertEqual(fa.classify_frequency_band(26.70, 27.10), "26 GHz")
        self.assertEqual(fa._band_sort_key("26 GHz"), (26000.0, "26 GHz"))

        mmwave_bandas, mmwave_freqs = fa.summarize_frequency_ranges(
            [
                "25.70 - 26.70",
                "26.70 - 27.10",
                "3460.00 - 3600.00",
                "758.00 - 768.00",
            ]
        )
        self.assertEqual(mmwave_bandas, ["700 MHz", "3500 MHz", "26 GHz"])
        self.assertEqual(
            mmwave_freqs,
            [
                "25.70 - 26.70",
                "26.70 - 27.10",
                "758.00 - 768.00",
                "3460.00 - 3600.00",
            ],
        )

        # Todas las variantes históricas ("26 MHz", "27 MHz", "26MHz", "27MHz", etc.) -> "26 GHz"
        for variant in (
            "26 MHz",
            "27 MHz",
            "26MHz",
            "27MHz",
            "26 GHz",
            "27 GHz",
            "26GHz",
            "27GHz",
            " 26 mhz ",
            "27ghz",
        ):
            with self.subTest(variant=variant):
                self.assertEqual(fa.normalize_band_label(variant), "26 GHz")

        self.assertEqual(
            fa.normalize_band_labels(
                ["26 MHz", "27 MHz", "3500 MHz", "2600 MHz", "700 MHz", "27GHz"]
            ),
            ["700 MHz", "2600 MHz", "3500 MHz", "26 GHz"],
        )

        # Restauración y fusión desde JSON previos normalizan bandas heredadas a "26 GHz"
        prior_ds = {
            "antenas": [
                {
                    "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2811597",
                    "gid": "2811597",
                    "op": "movistar",
                    "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                    "lat": 40.42,
                    "lon": -3.70,
                    "dir": "CL TEST, 1",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "bandas": ["26 MHz", "1800 MHz", "3500 MHz"],
                    "frecuencias": ["25.70 - 26.70", "1805.10 - 1825.10", "3460.00 - 3600.00"],
                }
            ]
        }
        target_records = [
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2811597",
                "gid": "2811597",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.42,
                "lon": -3.70,
                "dir": "CL TEST, 1",
                "mun": "MADRID",
                "prov": "MADRID",
            }
        ]
        fa.preserve_bands_in_records(target_records, prior_ds)
        self.assertEqual(
            target_records[0]["bandas"],
            ["1800 MHz", "3500 MHz", "26 GHz"],
        )

        # Fusión Vodafone sin frecuencias declaradas explícitas también normaliza extra_bands
        voda_fused, _ = fa.fuse_vodafone_duplicates(
            [
                {
                    "id": "VODAFONE ESPAÑA, S.A.U. - 1001",
                    "gid": "1001",
                    "op": "vodafone",
                    "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                    "lat": 40.420000,
                    "lon": -3.700000,
                    "dir": "CL VODA, 1",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "bandas": ["26 MHz", "3500 MHz"],
                    "frecuencias": [],
                },
                {
                    "id": "VODAFONE ESPAÑA, S.A. - 01001",
                    "gid": "01001",
                    "op": "vodafone",
                    "opRaw": "VODAFONE ESPAÑA, S.A.",
                    "lat": 40.420050,
                    "lon": -3.700000,
                    "dir": "CL VODA, 1",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "bandas": ["27 MHz", "700 MHz"],
                    "frecuencias": [],
                },
            ]
        )
        self.assertEqual(
            voda_fused[0]["bandas"],
            ["700 MHz", "3500 MHz", "26 GHz"],
        )

    def test_parse_detalle_estacion_html_extracts_caracteristicas_and_ignores_niveles_medidos(
        self,
    ) -> None:
        sample_html = """
        <html><body>
        <table class="tablaDetalleEstacion">
            <tr><td><h1>ESTACIONES DE TELEFON&Iacute;A M&Oacute;VIL</h1></td></tr>
            <tr><td><h2>LOCALIZACI&Oacute;N</h2></td></tr>
            <tr><td>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr><td><h3>C&oacute;digo</h3></td><td><h3>Direcci&oacute;n</h3></td></tr>
                    <tr>
                        <td><p>TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800006</p></td>
                        <td><p>CL EMILIO FERRARI, 11. MADRID, MADRID</p></td>
                    </tr>
                </table>
            </td></tr>
            <tr><tr><td><h2>CARACTERISTICAS T&Eacute;CNICAS</h2></td></tr>
            <tr><tr><td>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr>
                        <td><h3>Operador</h3></td>
                        <td><h3>Referencia</h3></td>
                        <td><h3>Banda Asignada (MHz)</h3></td>
                    </tr>
                    <tr>
                        <td><p>TELEFONICA MOVILES ESPAÑA, S.A.U.</p></td>
                        <td><p>M M -2200490</p></td>
                        <td><p>935.10 - 949.90</p></td>
                    </tr>
                    <tr>
                        <td><p>DS MOBILE NETWORKS, S.L.</p></td>
                        <td><p>M M -2602235</p></td>
                        <td><p>1845.10 - 1855.10</p></td>
                    </tr>
                    <tr>
                        <td><p>TELEFONICA MOVILES ESPAÑA, S.A.U.</p></td>
                        <td><p>M M -2205199</p></td>
                        <td><p>3460.00 - 3600.00</p></td>
                    </tr>
                </table>
            </td></tr>
            <tr><td><h2>NIVELES MEDIDOS EN EL ENTORNO</h2></td></tr>
            <tr><td>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr>
                        <td><h3>Distancia (m)</h3></td>
                        <td><h3>(*) Acimut (&ordm;)</h3></td>
                        <td><h3>Valor Medido (&micro;W/cm<sup>2</sup>)</h3></td>
                    </tr>
                    <tr>
                        <td><p>84.0</p></td>
                        <td><p>120.0</p></td>
                        <td><p>0.21966</p></td>
                    </tr>
                    <tr>
                        <td><p>700.0 - 800.0</p></td>
                        <td><p>165.0</p></td>
                        <td><p>800.00 - 900.00</p></td>
                    </tr>
                </table>
            </td></tr>
        </table>
        </body></html>
        """
        latin1_bytes = sample_html.encode("iso-8859-1")
        decoded_html = fa.decode_detalle_estacion_payload(latin1_bytes)
        rows = fa.parse_detalle_estacion_html(decoded_html)
        self.assertEqual(len(rows), 3)
        self.assertEqual(
            [(r["op"], r["frecuencia"], r["banda"]) for r in rows],
            [
                ("movistar", "935.10 - 949.90", "900 MHz"),
                ("digi", "1845.10 - 1855.10", "1800 MHz"),
                ("movistar", "3460.00 - 3600.00", "3500 MHz"),
            ],
        )

        # Respuesta 200 válida sin filas de bandas (ej. código no válido o tabla vacía)
        empty_html = """
        <table class="tablaDetalleEstacion">
            <tr><td><h2>LOCALIZACI&Oacute;N</h2></td></tr>
            <tr><td><b>C&oacute;digo de emplazamiento no v&aacute;lido</b></td></tr>
        </table>
        """
        self.assertEqual(fa.parse_detalle_estacion_html(empty_html), [])
        self.assertEqual(
            fa.build_detalle_estacion_url("2800006"),
            "https://geoportal.minetur.gob.es/VCTEL/detalleEstacion.do?emplazamiento=2800006",
        )
        self.assertEqual(
            fa.build_detalle_estacion_url("A/B 12"),
            "https://geoportal.minetur.gob.es/VCTEL/detalleEstacion.do?emplazamiento=A%2FB%2012",
        )

    def test_enrich_bands_rate_limit_shared_gid_vodafone_merged_and_preservation(
        self,
    ) -> None:
        clock = FakeClock()
        fetched_gids: list[str] = []
        transient_failed_once = False

        html_by_gid: dict[str, str] = {
            # Emplazamiento compartido por Movistar y DIGI -> 1 sola petición HTTP
            "2800006": """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                    <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>R1</td><td>3460.00 - 3600.00</td></tr>
                    <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>R2</td><td>935.10 - 949.90</td></tr>
                    <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>R3</td><td>935.10 - 949.90</td></tr>
                    <tr><td>DS MOBILE NETWORKS, S.L.</td><td>D1</td><td>2110.00 - 2120.00</td></tr>
                    <tr><td>DS MOBILE NETWORKS, S.L.</td><td>D2</td><td>1845.10 - 1855.10</td></tr>
                </table>
            """,
            # Vodafone fusionado (144693 + 0144693) -> unión de ambos GIDs
            "144693": """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                    <tr><td>VODAFONE ESPAÑA, S.A.U.</td><td>V1</td><td>842.00 - 852.00</td></tr>
                </table>
            """,
            "0144693": """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                    <tr><td>VODAFONE ESPAÑA, S.A.</td><td>V2</td><td>1825.10 - 1845.10</td></tr>
                    <tr><td>VODAFONE ESPAÑA, S.A.</td><td>V3</td><td>949.90 - 959.90</td></tr>
                </table>
            """,
            # Único registro con ese GID y razón social histórica/atípica -> respaldo a todas las filas
            "3309999": """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                    <tr><td>FILIAL REGIONAL CONCESIONARIA, S.L.</td><td>O1</td><td>758.00 - 768.00</td></tr>
                </table>
            """,
            # Estación 200 válida sin filas de frecuencias -> [] (no debe repetirse en bucle)
            "4108888": """
                <table class="tablaDetalleEstacion">
                    <tr><td><h2>LOCALIZACIÓN</h2></td></tr>
                </table>
            """,
        }

        def fake_detalle_fetch(gid: str) -> bytes:
            nonlocal transient_failed_once
            fetched_gids.append(gid)
            if gid == "0144693" and not transient_failed_once:
                transient_failed_once = True
                raise urllib.error.URLError("transient reset")
            return html_by_gid[gid].encode("iso-8859-1")

        raw_records = [
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800006",
                "gid": "2800006",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.434322,
                "lon": -3.642914,
                "dir": "CL EMILIO FERRARI, 11",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "DS MOBILE NETWORKS, S.L. - 2800006",
                "gid": "2800006",
                "op": "digi",
                "opRaw": "DS MOBILE NETWORKS, S.L.",
                "lat": 40.434322,
                "lon": -3.642914,
                "dir": "CL EMILIO FERRARI, 11",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "VODAFONE ESPAÑA, S.A.U. - 144693",
                "gid": "144693",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "lat": 42.897686,
                "lon": -8.704622,
                "dir": "LG PG 78 PARC 9000 - ARUFE, S/N",
                "mun": "AMES",
                "prov": "A CORUÑA",
            },
            {
                "id": "VODAFONE ESPAÑA, S.A. - 0144693",
                "gid": "0144693",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.",
                "lat": 42.897900,
                "lon": -8.704622,
                "dir": "LG PG 78 PARC 9000 - ARUFE, S/N",
                "mun": "AMES",
                "prov": "A CORUÑA",
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - 3309999",
                "gid": "3309999",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 43.3619,
                "lon": -5.8494,
                "dir": "CL URÍA, 10",
                "mun": "OVIEDO",
                "prov": "ASTURIAS",
            },
            {
                "id": "XFERA MOVILES, S.A.U. - 4108888",
                "gid": "4108888",
                "op": "masmovil",
                "opRaw": "XFERA MOVILES, S.A.U.",
                "lat": 37.3891,
                "lon": -5.9845,
                "dir": "AV CONSTITUCIÓN, 1",
                "mun": "SEVILLA",
                "prov": "SEVILLA",
            },
        ]

        base_stats = {
            "requestsCount": 2,
            "durationSeconds": 2.0,
            "gridBoxesVisited": 2,
            "subdividedBoxes": 0,
            "zoomParam": 7,
            "delaySeconds": 1.0,
        }
        dataset = fa.build_dataset(raw_records, crawl_stats=base_stats)
        self.assertEqual(dataset["total"], 5)  # 2 de Vodafone fusionadas en 1

        with tempfile.TemporaryDirectory() as tmpdir:
            out_path = Path(tmpdir) / "antenas.json"
            # BandEnricher respeta delay_seconds sub-segundo (ej. 0.2s) sin suelo forzado de 1.0s
            enricher = fa.BandEnricher(
                delay_seconds=0.2,
                checkpoint_path=out_path,
                checkpoint_every=2,
                fail_fast=True,
                fetch_fn=fake_detalle_fetch,
                sleep_fn=clock.sleep,
                clock_fn=clock.time,
            )
            self.assertAlmostEqual(enricher.delay_seconds, 0.2)
            enricher.enrich_dataset(dataset)

            # 2800006 consultado 1 sola vez (el primero por ser compartido en MADRID)
            self.assertEqual(fetched_gids[0], "2800006")
            self.assertEqual(fetched_gids.count("2800006"), 1)
            # 5 GIDs únicos + 1 reintento transitorio en 0144693 = 6 peticiones
            self.assertEqual(enricher.requests_count, 6)
            self.assertTrue(all(s >= 0.2 for s in clock.sleeps))
            self.assertIn(2.0, clock.sleeps)

            by_id = {a["id"]: a for a in dataset["antenas"]}

            # Movistar y DIGI en 2800006 tienen cada uno exclusivamente sus propias bandas
            mov = by_id["TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800006"]
            digi = by_id["DS MOBILE NETWORKS, S.L. - 2800006"]
            self.assertEqual(mov["bandas"], ["900 MHz", "3500 MHz"])
            self.assertEqual(mov["frecuencias"], ["935.10 - 949.90", "3460.00 - 3600.00"])
            self.assertEqual(digi["bandas"], ["1800 MHz", "2100 MHz"])
            self.assertEqual(digi["frecuencias"], ["1845.10 - 1855.10", "2110.00 - 2120.00"])

            # Vodafone fusionado une frecuencias de 144693 y 0144693
            voda = by_id["VODAFONE ESPAÑA, S.A.U. - 144693"]
            self.assertEqual(voda["mergedGids"], ["144693", "0144693"])
            self.assertEqual(voda["bandas"], ["800 MHz", "900 MHz", "1800 MHz"])
            self.assertEqual(
                voda["frecuencias"],
                ["842.00 - 852.00", "949.90 - 959.90", "1825.10 - 1845.10"],
            )

            # Respaldo en GID único con razón social atípica
            ora = by_id["ORANGE ESPAGNE, S.A.U. - 3309999"]
            self.assertEqual(ora["bandas"], ["700 MHz"])
            self.assertEqual(ora["frecuencias"], ["758.00 - 768.00"])

            # Emplazamiento independiente de Xfera sin filas guarda [] y se contabiliza en Orange
            self.assertNotIn("masmovil", dataset["operators"])
            self.assertEqual(dataset["operators"]["orange"]["count"], 2)
            masm = by_id["XFERA MOVILES, S.A.U. - 4108888"]
            self.assertEqual(masm["op"], "orange")
            self.assertEqual(masm["bandas"], [])
            self.assertEqual(masm["frecuencias"], [])

            self.assertEqual(dataset["crawlStats"]["bandsPopulatedCount"], 5)
            self.assertEqual(dataset["crawlStats"]["bandRequestsCount"], 6)

            # Segunda pasada incremental sobre out_path: 0 peticiones HTTP (incluyendo la de bandas=[])
            saved_dataset = json.loads(out_path.read_text(encoding="utf-8"))
            fa.enrich_dataset_bands(
                saved_dataset,
                fetch_fn=lambda *_: (_ for _ in ()).throw(
                    AssertionError("No debe repetir peticiones HTTP para antenas ya enriquecidas")
                ),
                sleep_fn=clock.sleep,
                clock_fn=clock.time,
            )
            self.assertEqual(saved_dataset["crawlStats"]["bandRequestsCount"], 0)
            self.assertEqual(saved_dataset["crawlStats"]["bandsPopulatedCount"], 5)

            # Nuevo crawl diario (raw_records sin bandas) preservando desde out_path:
            # conserva el 100% de bandas existentes y solo consulta una antena nueva añadida hoy.
            new_day_records = list(raw_records) + [
                {
                    "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 0800555",
                    "gid": "0800555",
                    "op": "movistar",
                    "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                    "lat": 41.3874,
                    "lon": 2.1686,
                    "dir": "PL CATALUNYA, 1",
                    "mun": "BARCELONA",
                    "prov": "BARCELONA",
                }
            ]
            html_by_gid["0800555"] = """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                    <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>B1</td><td>2620.00 - 2640.00</td></tr>
                </table>
            """
            rebuilt_day2 = fa.build_dataset(
                new_day_records,
                crawl_stats=base_stats,
                preserve_from=out_path,
            )
            self.assertEqual(rebuilt_day2["total"], 6)
            self.assertEqual(rebuilt_day2["crawlStats"]["bandsPopulatedCount"], 5)

            fetched_day2: list[str] = []

            def fake_day2_fetch(gid: str) -> str:
                fetched_day2.append(gid)
                return html_by_gid[gid]

            fa.enrich_dataset_bands(
                rebuilt_day2,
                fetch_fn=fake_day2_fetch,
                sleep_fn=clock.sleep,
                clock_fn=clock.time,
            )
            self.assertEqual(fetched_day2, ["0800555"])
            self.assertEqual(rebuilt_day2["crawlStats"]["bandsPopulatedCount"], 6)
            self.assertEqual(rebuilt_day2["crawlStats"]["bandRequestsCount"], 1)

    def test_max_band_requests_and_max_band_seconds_budget_limits(self) -> None:
        clock = FakeClock()
        records = [
            {
                "id": f"TELEFONICA MOVILES ESPAÑA, S.A.U. - 280100{i}",
                "gid": f"280100{i}",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.40 + i * 0.01,
                "lon": -3.70,
                "dir": f"CL TEST, {i}",
                "mun": "MADRID",
                "prov": "MADRID",
            }
            for i in range(5)
        ]
        dataset = fa.build_dataset(
            records,
            crawl_stats={
                "requestsCount": 1,
                "durationSeconds": 1.0,
                "gridBoxesVisited": 1,
                "subdividedBoxes": 0,
                "zoomParam": 7,
                "delaySeconds": 1.0,
            },
        )

        def fake_html(gid: str) -> str:
            return """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                    <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>T1</td><td>1805.10 - 1825.10</td></tr>
                </table>
            """

        with tempfile.TemporaryDirectory() as tmpdir:
            ckpt = Path(tmpdir) / "antenas.json"
            # Lote 1 limitado por max_band_requests=2
            fa.enrich_dataset_bands(
                dataset,
                delay_seconds=1.0,
                max_band_requests=2,
                checkpoint_path=ckpt,
                fetch_fn=fake_html,
                sleep_fn=clock.sleep,
                clock_fn=clock.time,
            )
            self.assertEqual(dataset["crawlStats"]["bandsPopulatedCount"], 2)
            self.assertEqual(dataset["crawlStats"]["bandRequestsCount"], 2)

            # Lote 2 limitado por max_band_seconds=1.5 (permite 2 peticiones con 1.0s entre ellas y para antes de la 3ª)
            fa.enrich_dataset_bands(
                dataset,
                delay_seconds=1.0,
                max_band_seconds=1.5,
                checkpoint_path=ckpt,
                fetch_fn=fake_html,
                sleep_fn=clock.sleep,
                clock_fn=clock.time,
            )
            self.assertEqual(dataset["crawlStats"]["bandsPopulatedCount"], 4)
            self.assertEqual(dataset["crawlStats"]["bandRequestsCount"], 2)

            # Lote 3 completa la última pendiente
            fa.enrich_dataset_bands(
                dataset,
                delay_seconds=1.0,
                checkpoint_path=ckpt,
                fetch_fn=fake_html,
                sleep_fn=clock.sleep,
                clock_fn=clock.time,
            )
            self.assertEqual(dataset["crawlStats"]["bandsPopulatedCount"], 5)
            self.assertEqual(dataset["crawlStats"]["bandRequestsCount"], 1)

    def test_format_spain_datetime_cet_and_cest(self) -> None:
        # Invierno CET (UTC+1): 17:14:09Z -> 18:14:09
        self.assertEqual(
            fa.format_spain_datetime("2026-11-16T17:14:09Z"),
            "16/11/2026 18:14:09",
        )
        # Verano CEST (UTC+2): 16:14:09Z -> 18:14:09
        self.assertEqual(
            fa.format_spain_datetime("2026-07-16T16:14:09Z"),
            "16/07/2026 18:14:09",
        )
        # Cambio de día en medianoche española (CEST UTC+2)
        self.assertEqual(
            fa.format_spain_datetime("2026-08-01T22:05:59Z"),
            "02/08/2026 00:05:59",
        )
        # Acepta también objetos datetime UTC directamente
        dt_utc = datetime(2026, 12, 31, 23, 30, 45, tzinfo=timezone.utc)
        self.assertEqual(
            fa.format_spain_datetime(dt_utc),
            "01/01/2027 00:30:45",
        )

    def test_format_exact_ministry_frequency_and_concesiones_preservation(self) -> None:
        # Sin abreviación ni pérdida de decimales declarados en MINETUR
        self.assertEqual(
            fa.format_exact_ministry_frequency("3460.00 - 3600.00"),
            "3460.00 - 3600.00 MHz",
        )
        self.assertEqual(
            fa.format_exact_ministry_frequency("935.10 - 949.90"),
            "935.10 - 949.90 MHz",
        )
        self.assertEqual(
            fa.format_exact_ministry_frequency("  1805.125   -   1825.125  "),
            "1805.125 - 1825.125 MHz",
        )
        self.assertEqual(
            fa.format_exact_ministry_frequency("3460.00 - 3600.00 MHz"),
            "3460.00 - 3600.00 MHz",
        )
        self.assertEqual(
            fa.format_exact_ministry_frequency("26.50 - 27.50 GHz"),
            "26.50 - 27.50 GHz",
        )
        self.assertEqual(fa.format_exact_ministry_frequency("   "), "")

        sample_html = """
            <h2>CARACTERISTICAS TÉCNICAS</h2>
            <table class="tablaDetalleEstacionNivelesMedidos">
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M M -2205199</td><td>3460.00 - 3600.00</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M M -2200490</td><td>935.10 - 949.90</td></tr>
            </table>
        """
        rows = fa.parse_detalle_estacion_html(sample_html)
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["frecuenciaDeclarada"], "3460.00 - 3600.00")
        self.assertEqual(rows[0]["referencia"], "M M -2205199")

        clock = FakeClock()
        fixed_utc = datetime(2026, 11, 15, 17, 10, 0, tzinfo=timezone.utc)
        rec = {
            "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800006",
            "gid": "2800006",
            "op": "movistar",
            "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
            "lat": 40.434322,
            "lon": -3.642914,
            "dir": "CL EMILIO FERRARI, 11",
            "mun": "MADRID",
            "prov": "MADRID",
        }
        ds = fa.build_dataset(
            [rec],
            crawl_stats={
                "requestsCount": 1,
                "durationSeconds": 1.0,
                "gridBoxesVisited": 1,
                "subdividedBoxes": 0,
                "zoomParam": 7,
                "delaySeconds": 1.0,
            },
        )
        fa.enrich_dataset_bands(
            ds,
            fetch_fn=lambda _gid: sample_html,
            sleep_fn=clock.sleep,
            clock_fn=clock.time,
            now_utc_fn=lambda: fixed_utc,
        )
        enriched = ds["antenas"][0]
        self.assertEqual(
            enriched["concesiones"],
            [
                {"ref": "M M -2200490", "freq": "935.10 - 949.90"},
                {"ref": "M M -2205199", "freq": "3460.00 - 3600.00"},
            ],
        )
        self.assertEqual(enriched["bandsScannedAt"], "2026-11-15T17:10:00Z")

        # Verificar que preserve_bands_in_records conserva también concesiones y bandsScannedAt
        fresh_copy = [dict(rec)]
        restored = fa.preserve_bands_in_records(fresh_copy, ds)
        self.assertEqual(restored, 1)
        self.assertEqual(fresh_copy[0]["concesiones"], enriched["concesiones"])
        self.assertEqual(fresh_copy[0]["bandsScannedAt"], "2026-11-15T17:10:00Z")

    def test_novedades_diff_new_antenna_new_frequency_cold_scan_and_vodafone_dedup(
        self,
    ) -> None:
        base_stats = {
            "requestsCount": 2,
            "durationSeconds": 2.0,
            "gridBoxesVisited": 2,
            "subdividedBoxes": 0,
            "zoomParam": 7,
            "delaySeconds": 1.0,
        }
        # Escaneo previo (día 1):
        # 1) Movistar 2800006 YA escaneada con 900 MHz (M M -2200490)
        # 2) Orange 4600111 existente pero FRÍA (nunca escaneada aún: sin bandas/concesiones)
        # 3) Vodafone 0144693 YA escaneada con 800 MHz (V-800)
        prior_records = [
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800006",
                "gid": "2800006",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.434322,
                "lon": -3.642914,
                "dir": "CL EMILIO FERRARI, 11",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["900 MHz"],
                "frecuencias": ["935.10 - 949.90"],
                "concesiones": [{"ref": "M M -2200490", "freq": "935.10 - 949.90"}],
                "bandsScannedAt": "2026-11-15T17:05:00Z",
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - 4600111",
                "gid": "4600111",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 39.4699,
                "lon": -0.3763,
                "dir": "PL AYUNTAMIENTO, 1",
                "mun": "VALENCIA",
                "prov": "VALENCIA",
            },
            {
                "id": "VODAFONE ESPAÑA, S.A. - 0144693",
                "gid": "0144693",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.",
                "lat": 42.897900,
                "lon": -8.704622,
                "dir": "LG PG 78 PARC 9000 - ARUFE, S/N",
                "mun": "AMES",
                "prov": "A CORUÑA",
                "bandas": ["800 MHz"],
                "frecuencias": ["842.00 - 852.00"],
                "concesiones": [{"ref": "V-800", "freq": "842.00 - 852.00"}],
                "bandsScannedAt": "2026-11-15T17:06:00Z",
            },
        ]
        prior_dataset = fa.build_dataset(
            prior_records,
            crawl_stats=base_stats,
            updated_at="2026-11-15T17:30:00Z",
        )

        # Escaneo día 2 a las 18:00 España (17:00 UTC invierno):
        # - Movistar 2800006 añade banda 3500 MHz (M M -2205199, 3460.00 - 3600.00)
        # - Movistar 2800007 NUEVA a 10 m de 2800006 (Telefónica NUNCA se fusiona consigo misma)
        # - DIGI 0800999 NUEVA en Barcelona
        # - Orange 4600111 existente fría -> se escanea por 1ª vez -> 0 falsos positivos
        # - Vodafone añade duplicado administrativo 144693 a < 35 m (~24 m) con la misma banda V-800 ->
        #   se fusiona con 0144693 y NO genera antena nueva falsa ni frecuencia nueva falsa!
        day2_raw_records = [
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800006",
                "gid": "2800006",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.434322,
                "lon": -3.642914,
                "dir": "CL EMILIO FERRARI, 11",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800007",
                "gid": "2800007",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.434400,  # ~8.7 m de 2800006 -> jamás se fusiona en Telefónica
                "lon": -3.642914,
                "dir": "CL EMILIO FERRARI, 13",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "DS MOBILE NETWORKS, S.L. - 0800999",
                "gid": "0800999",
                "op": "digi",
                "opRaw": "DS MOBILE NETWORKS, S.L.",
                "lat": 41.3874,
                "lon": 2.1686,
                "dir": "PL CATALUNYA, 5",
                "mun": "BARCELONA",
                "prov": "BARCELONA",
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - 4600111",
                "gid": "4600111",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 39.4699,
                "lon": -0.3763,
                "dir": "PL AYUNTAMIENTO, 1",
                "mun": "VALENCIA",
                "prov": "VALENCIA",
            },
            {
                "id": "VODAFONE ESPAÑA, S.A. - 0144693",
                "gid": "0144693",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.",
                "lat": 42.897900,
                "lon": -8.704622,
                "dir": "LG PG 78 PARC 9000 - ARUFE, S/N",
                "mun": "AMES",
                "prov": "A CORUÑA",
            },
            {
                "id": "VODAFONE ESPAÑA, S.A.U. - 144693",
                "gid": "144693",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "lat": 42.897686,
                "lon": -8.704622,
                "dir": "LG PG 78 PARC 9000 - ARUFE, S/N",
                "mun": "AMES",
                "prov": "A CORUÑA",
            },
        ]

        crawl_iso = "2026-11-16T17:02:00Z"
        day2_dataset = fa.build_dataset(
            day2_raw_records,
            crawl_stats=base_stats,
            updated_at=crawl_iso,
        )
        # 6 registros brutos -> 5 antenas únicas (las 2 de Vodafone fusionadas; las 2 de Movistar intactas)
        self.assertEqual(day2_dataset["total"], 5)

        prior_index = fa.build_prior_antenna_index(prior_dataset)
        ant_novedades, new_ant_ids = fa.diff_new_antennas(
            day2_dataset["antenas"],
            prior_index,
            scanned_at_iso=crawl_iso,
        )
        # Exactamente 2 antenas nuevas: Movistar 2800007 y DIGI 0800999 (Vodafone 144693 NO cuenta como nueva)
        self.assertEqual(
            new_ant_ids,
            {
                "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800007",
                "DS MOBILE NETWORKS, S.L. - 0800999",
            },
        )
        self.assertEqual(len(ant_novedades), 2)
        digi_nov = next(n for n in ant_novedades if n["op"] == "digi")
        self.assertEqual(
            digi_nov,
            {
                "id": "ant:DS MOBILE NETWORKS, S.L. - 0800999",
                "tipo": "antena",
                "op": "digi",
                "opRaw": "DS MOBILE NETWORKS, S.L.",
                "codigo": "0800999",
                "antennaId": "DS MOBILE NETWORKS, S.L. - 0800999",
                "codigoBanda": "",
                "frecuencia": "",
                "ubicacion": "BARCELONA",
                "prov": "BARCELONA",
                "scannedAt": "2026-11-16T17:02:00Z",
                "fecha": "16/11/2026 18:02:00",
            },
        )

        fa.preserve_bands_in_records(day2_dataset["antenas"], prior_dataset)

        html_day2: dict[str, str] = {
            "2800006": """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                    <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M M -2200490</td><td>935.10 - 949.90</td></tr>
                    <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M M -2205199</td><td>3460.00 - 3600.00</td></tr>
                </table>
            """,
            "2800007": """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                    <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M M -2208888</td><td>2620.00 - 2640.00</td></tr>
                    <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M M -2209999</td><td>758.00 - 768.00</td></tr>
                    <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>OR-SHARED</td><td>832.00 - 842.00</td></tr>
                </table>
            """,
            "0800999": """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                    <tr><td>DS MOBILE NETWORKS, S.L.</td><td>M M -2602235</td><td>1845.10 - 1855.10</td></tr>
                </table>
            """,
            "4600111": """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                    <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>OR-1800</td><td>1805.10 - 1825.10</td></tr>
                </table>
            """,
            "144693": """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                    <tr><td>VODAFONE ESPAÑA, S.A.U.</td><td>V-800</td><td>842.00 - 852.00</td></tr>
                </table>
            """,
            "0144693": """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                    <tr><td>VODAFONE ESPAÑA, S.A.</td><td>V-800</td><td>842.00 - 852.00</td></tr>
                </table>
            """,
        }

        clock = FakeClock()
        step_counter = 0

        def next_utc() -> datetime:
            nonlocal step_counter
            step_counter += 1
            return datetime(2026, 11, 16, 17, 14, step_counter, tzinfo=timezone.utc)

        enricher = fa.BandEnricher(
            delay_seconds=1.0,
            rescan_since="2026-11-16T17:00:00Z",
            new_antenna_ids=new_ant_ids,
            prior_index=prior_index,
            record_novedades=True,
            fetch_fn=lambda gid: html_day2[gid],
            sleep_fn=clock.sleep,
            clock_fn=clock.time,
            now_utc_fn=next_utc,
        )
        enricher.enrich_dataset(day2_dataset)

        # Novedades de frecuencia emitidas:
        # - Antenas nuevas (2800007 con 2 frecuencias de Movistar ignorando OR-SHARED, y 0800999 con 1 de DIGI)
        #   SÍ emiten sus frecuencias escaneadas del operador.
        # - Movistar 2800006 existente emite solo su nueva frecuencia 3460.00 - 3600.00 MHz.
        # - Orange 4600111 (fría sin escaneo previo) NO genera falsos positivos.
        # - Vodafone fusionada (V-800 ya conocida en 0144693) NO genera novedad falsa.
        self.assertEqual(len(enricher.discovered_novedades), 4)
        discovered_codes = {n["codigo"] for n in enricher.discovered_novedades}
        self.assertEqual(discovered_codes, {"2800007", "0800999", "2800006"})
        self.assertNotIn("4600111", discovered_codes)
        self.assertNotIn("0144693", discovered_codes)
        self.assertNotIn("144693", discovered_codes)

        freq_nov = next(
            n for n in enricher.discovered_novedades if n["codigo"] == "2800006"
        )
        self.assertEqual(freq_nov["tipo"], "frecuencia")
        self.assertEqual(freq_nov["op"], "movistar")
        self.assertEqual(freq_nov["opRaw"], "TELEFONICA MOVILES ESPAÑA, S.A.U.")
        self.assertEqual(freq_nov["codigo"], "2800006")
        self.assertEqual(
            freq_nov["antennaId"], "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800006"
        )
        self.assertEqual(freq_nov["codigoBanda"], "M M -2205199")
        self.assertEqual(freq_nov["frecuencia"], "3460.00 - 3600.00 MHz")
        self.assertEqual(freq_nov["ubicacion"], "MADRID")
        self.assertEqual(freq_nov["prov"], "MADRID")
        self.assertRegex(freq_nov["fecha"], r"^16/11/2026 18:14:\d{2}$")

        nov_dataset = fa.build_novedades_dataset(
            [*ant_novedades, *enricher.discovered_novedades],
            scan_id="daily-20261116",
            previous_scan_at=prior_dataset["updatedAt"],
            updated_at="2026-11-16T17:20:00Z",
            is_baseline_scan=False,
        )
        self.assertFalse(nov_dataset["isBaselineScan"])
        self.assertEqual(nov_dataset["total"], 6)
        self.assertEqual(nov_dataset["antenasNuevas"], 2)
        self.assertEqual(nov_dataset["frecuenciasNuevas"], 4)
        self.assertEqual(nov_dataset["previousScanAt"], "2026-11-15T17:30:00Z")
        # Orden agrupado: cada antena nueva seguida inmediatamente de sus frecuencias asociadas (ordenadas por MHz),
        # y al final las frecuencias nuevas de antenas ya existentes (Movistar 2800006).
        self.assertEqual(
            [
                (n["tipo"], n["codigo"], n["frecuencia"])
                for n in nov_dataset["novedades"]
            ],
            [
                ("antena", "0800999", ""),
                ("frecuencia", "0800999", "1845.10 - 1855.10 MHz"),
                ("antena", "2800007", ""),
                ("frecuencia", "2800007", "758.00 - 768.00 MHz"),
                ("frecuencia", "2800007", "2620.00 - 2640.00 MHz"),
                ("frecuencia", "2800006", "3460.00 - 3600.00 MHz"),
            ],
        )

    def test_skip_novedades_produces_empty_baseline_in_reset_and_append(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            ant_path = tmp / "antenas.json"
            nov_path = tmp / "novedades.json"

            # Crear dataset previo con una antena ya escaneada y novedades antiguas
            ds = fa.build_dataset(
                [
                    {
                        "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800006",
                        "gid": "2800006",
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "lat": 40.434322,
                        "lon": -3.642914,
                        "dir": "CL EMILIO FERRARI, 11",
                        "mun": "MADRID",
                        "prov": "MADRID",
                        "bandas": ["900 MHz"],
                        "frecuencias": ["935.10 - 949.90"],
                        "concesiones": [
                            {"ref": "M M -2200490", "freq": "935.10 - 949.90"}
                        ],
                        "bandsScannedAt": "2026-11-14T17:00:00Z",
                    },
                    {
                        "id": "ORANGE ESPAGNE, S.A.U. - 2800999",
                        "gid": "2800999",
                        "op": "orange",
                        "opRaw": "ORANGE ESPAGNE, S.A.U.",
                        "lat": 40.420000,
                        "lon": -3.700000,
                        "dir": "GRAN VÍA, 1",
                        "mun": "MADRID",
                        "prov": "MADRID",
                        "bandas": ["800 MHz"],
                        "frecuencias": ["832.00 - 842.00"],
                        "concesiones": [{"ref": "OR-1", "freq": "832.00 - 842.00"}],
                        "bandsScannedAt": "2026-11-14T17:01:00Z",
                    },
                ],
                crawl_stats={
                    "requestsCount": 1,
                    "durationSeconds": 1.0,
                    "gridBoxesVisited": 1,
                    "subdividedBoxes": 0,
                    "zoomParam": 7,
                    "delaySeconds": 1.0,
                },
                updated_at="2026-11-14T17:05:00Z",
            )
            fa.write_compact_dataset(ds, ant_path)

            # Poblar novedades previas para verificar que --novedades-mode reset --skip-novedades limpia a 0
            old_nov = fa.build_novedades_dataset(
                [
                    {
                        "id": "ant:OLD",
                        "tipo": "antena",
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "codigo": "9999999",
                        "antennaId": "OLD",
                        "codigoBanda": "",
                        "frecuencia": "",
                        "ubicacion": "MADRID",
                        "prov": "MADRID",
                        "scannedAt": "2026-11-14T17:05:00Z",
                        "fecha": "14/11/2026 18:05:00",
                    }
                ],
                scan_id="old-scan",
                is_baseline_scan=False,
            )
            fa.write_novedades_dataset(old_nov, nov_path)

            # Aunque ambas antenas traen frecuencias nuevas en MINETUR, --skip-novedades NO registra ninguna
            new_html = """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                    <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M M -2205199</td><td>3460.00 - 3600.00</td></tr>
                    <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>OR-3500</td><td>3600.00 - 3710.00</td></tr>
                </table>
            """

            class _FakeHTTPResp:
                def __init__(self, body: bytes) -> None:
                    self._body = body

                def read(self) -> bytes:
                    return self._body

                def __enter__(self) -> _FakeHTTPResp:
                    return self

                def __exit__(self, *_: object) -> None:
                    return None

            with (
                mock.patch(
                    "urllib.request.urlopen",
                    side_effect=lambda *_a, **_kw: _FakeHTTPResp(
                        new_html.encode("iso-8859-1")
                    ),
                ),
                mock.patch("time.sleep", return_value=None),
            ):
                rc1 = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--max-band-requests",
                        "1",
                        "--rescan-since",
                        "2099-01-01T00:00:00Z",
                        "--novedades-output",
                        str(nov_path),
                        "--novedades-mode",
                        "reset",
                        "--skip-novedades",
                        "--scan-id",
                        "forced-now",
                    ]
                )
                self.assertEqual(rc1, 0)
                nov_after_part1 = json.loads(nov_path.read_text(encoding="utf-8"))
                self.assertTrue(nov_after_part1["isBaselineScan"])
                self.assertEqual(nov_after_part1["total"], 0)
                self.assertEqual(nov_after_part1["antenasNuevas"], 0)
                self.assertEqual(nov_after_part1["frecuenciasNuevas"], 0)
                self.assertEqual(nov_after_part1["novedades"], [])

                rc2 = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--max-band-requests",
                        "1",
                        "--rescan-since",
                        "2099-01-01T00:00:00Z",
                        "--novedades-output",
                        str(nov_path),
                        "--novedades-mode",
                        "append",
                        "--skip-novedades",
                        "--scan-id",
                        "forced-now",
                    ]
                )
                self.assertEqual(rc2, 0)
                nov_after_part2 = json.loads(nov_path.read_text(encoding="utf-8"))
                self.assertTrue(nov_after_part2["isBaselineScan"])
                self.assertEqual(nov_after_part2["total"], 0)
                self.assertEqual(nov_after_part2["novedades"], [])

    def test_multipart_scan_append_rescan_since_and_priority_order(self) -> None:
        clock = FakeClock()
        # Verificar orden estricto de prioridad en BandEnricher:
        # 1) Antena nueva (gid="9000001")
        # 2) Antena sin concesiones escaneadas aún (gid="9000002")
        # 3) Antena existente más antigua (gid="9000003", bandsScannedAt="2026-11-10T17:00:00Z")
        # 4) Antena existente menos antigua (gid="9000004", bandsScannedAt="2026-11-14T17:00:00Z")
        # Mientras que gid="9000005" (bandsScannedAt="2026-11-16T17:05:00Z" >= rescan_since) se omite.
        records = [
            {
                "id": "ORANGE ESPAGNE, S.A.U. - 9000004",
                "gid": "9000004",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.41,
                "lon": -3.70,
                "dir": "C 4",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["800 MHz"],
                "frecuencias": ["832.00 - 842.00"],
                "concesiones": [{"ref": "R-800", "freq": "832.00 - 842.00"}],
                "bandsScannedAt": "2026-11-14T17:00:00Z",
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - 9000005",
                "gid": "9000005",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.45,
                "lon": -3.70,
                "dir": "C 5",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["800 MHz"],
                "frecuencias": ["832.00 - 842.00"],
                "concesiones": [{"ref": "R-800", "freq": "832.00 - 842.00"}],
                "bandsScannedAt": "2026-11-16T17:05:00Z",
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - 9000003",
                "gid": "9000003",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.43,
                "lon": -3.70,
                "dir": "C 3",
                "mun": "SEBÚLCOR",
                "prov": "SEGOVIA",
                "bandas": ["800 MHz"],
                "frecuencias": ["832.00 - 842.00"],
                "concesiones": [{"ref": "R-800", "freq": "832.00 - 842.00"}],
                "bandsScannedAt": "2026-11-10T17:00:00Z",
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - 9000002",
                "gid": "9000002",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.42,
                "lon": -3.70,
                "dir": "C 2",
                "mun": "ZAMORA",
                "prov": "ZAMORA",
            },
            {
                "id": "DS MOBILE NETWORKS, S.L. - 9000001",
                "gid": "9000001",
                "op": "digi",
                "opRaw": "DS MOBILE NETWORKS, S.L.",
                "lat": 40.40,
                "lon": -3.70,
                "dir": "C 1",
                "mun": "SORIA",
                "prov": "SORIA",
            },
        ]
        dataset = fa.build_dataset(
            records,
            crawl_stats={
                "requestsCount": 1,
                "durationSeconds": 1.0,
                "gridBoxesVisited": 1,
                "subdividedBoxes": 0,
                "zoomParam": 7,
                "delaySeconds": 1.0,
            },
            updated_at="2026-11-16T17:00:00Z",
        )

        html_by_gid = {
            "9000001": """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table><tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>DS MOBILE NETWORKS, S.L.</td><td>DG-1</td><td>2110.00 - 2120.00</td></tr></table>
            """,
            "9000002": """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table><tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>OR-COLD</td><td>1805.10 - 1825.10</td></tr></table>
            """,
            "9000003": """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table><tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>R-800</td><td>832.00 - 842.00</td></tr>
                <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>OR-NEW-3</td><td>758.00 - 768.00</td></tr></table>
            """,
            "9000004": """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table><tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>R-800</td><td>832.00 - 842.00</td></tr>
                <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>OR-NEW-4</td><td>3600.00 - 3710.00</td></tr></table>
            """,
        }

        fetched_order: list[str] = []
        tick = 0

        def next_utc() -> datetime:
            nonlocal tick
            tick += 1
            return datetime(2026, 11, 16, 17, 10, 0, tzinfo=timezone.utc) + timedelta(
                seconds=tick
            )

        def fake_fetch(gid: str) -> str:
            fetched_order.append(gid)
            return html_by_gid[gid]

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            ant_path = tmp / "antenas.json"
            nov_path = tmp / "novedades.json"
            ckpt_path = tmp / "bands-checkpoint.json.gz"
            initial_scanned_at_by_id = {
                a["id"]: a["bandsScannedAt"]
                for a in dataset["antenas"]
                if isinstance(a.get("bandsScannedAt"), str) and a.get("bandsScannedAt")
            }
            fa.write_compact_dataset(dataset, ant_path)

            initial_ant_nov = [
                {
                    "id": "ant:DS MOBILE NETWORKS, S.L. - 9000001",
                    "tipo": "antena",
                    "op": "digi",
                    "opRaw": "DS MOBILE NETWORKS, S.L.",
                    "codigo": "9000001",
                    "antennaId": "DS MOBILE NETWORKS, S.L. - 9000001",
                    "codigoBanda": "",
                    "frecuencia": "",
                    "ubicacion": "SORIA",
                    "prov": "SORIA",
                    "scannedAt": "2026-11-16T17:01:00Z",
                    "fecha": "16/11/2026 18:01:00",
                }
            ]

            # Parte 1 (reset, max_band_requests=3): procesa 9000001 (nueva), 9000002 (fría) y 9000003 (más antigua)
            nov_writer_1, seeded_1 = fa._prepare_novedades_writer(
                novedades_output=nov_path,
                novedades_mode="reset",
                skip_novedades=False,
                scan_id="run-1800",
                previous_scan_at="2026-11-15T17:00:00Z",
                initial_novedades=initial_ant_nov,
            )
            ds_part1 = json.loads(ant_path.read_text(encoding="utf-8"))
            enr1 = fa.BandEnricher(
                delay_seconds=1.0,
                max_band_requests=3,
                checkpoint_path=ant_path,
                rescan_since="2026-11-16T17:00:00Z",
                scanned_at_by_id=initial_scanned_at_by_id,
                new_antenna_ids=seeded_1,
                record_novedades=True,
                novedades_checkpoint_fn=nov_writer_1,
                fetch_fn=fake_fetch,
                sleep_fn=clock.sleep,
                clock_fn=clock.time,
                now_utc_fn=next_utc,
            )
            enr1.enrich_dataset(ds_part1)
            assert nov_writer_1 is not None
            nov_writer_1(enr1.discovered_novedades)
            fa.write_bands_checkpoint(
                ckpt_path,
                scan_id="run-1800",
                started_at="2026-11-16T17:00:00Z",
                scan_mode="completo",
                part1_has_data_changes=True,
                scanned_at_by_id=enr1.scanned_at_by_id,
                force_band_rescan_ids=enr1.force_band_rescan_ids,
            )

            self.assertEqual(fetched_order, ["9000001", "9000002", "9000003"])
            nov_doc_1 = json.loads(nov_path.read_text(encoding="utf-8"))
            self.assertEqual(nov_doc_1["antenasNuevas"], 1)
            self.assertEqual(nov_doc_1["frecuenciasNuevas"], 2)  # DG-1 (de nueva 9000001) + OR-NEW-3
            self.assertEqual(nov_doc_1["total"], 3)
            self.assertEqual(
                [(n["tipo"], n["codigo"]) for n in nov_doc_1["novedades"]],
                [
                    ("antena", "9000001"),
                    ("frecuencia", "9000001"),
                    ("frecuencia", "9000003"),
                ],
            )

            # Parte 2 (append, max_band_requests=3): solo queda pendiente 9000004 (9000005 ya >= rescan_since)
            nov_writer_2, seeded_2 = fa._prepare_novedades_writer(
                novedades_output=nov_path,
                novedades_mode="append",
                skip_novedades=False,
                scan_id="run-1800",
                previous_scan_at=None,
            )
            ds_part2 = json.loads(ant_path.read_text(encoding="utf-8"))
            ckpt_loaded = fa.load_bands_checkpoint(ckpt_path)
            assert ckpt_loaded is not None
            enr2 = fa.BandEnricher(
                delay_seconds=1.0,
                max_band_requests=3,
                checkpoint_path=ant_path,
                rescan_since="2026-11-16T17:00:00Z",
                scanned_at_by_id=ckpt_loaded["scannedAtById"],
                new_antenna_ids=seeded_2,
                record_novedades=True,
                novedades_checkpoint_fn=nov_writer_2,
                fetch_fn=fake_fetch,
                sleep_fn=clock.sleep,
                clock_fn=clock.time,
                now_utc_fn=next_utc,
            )
            enr2.enrich_dataset(ds_part2)
            assert nov_writer_2 is not None
            nov_writer_2(enr2.discovered_novedades)

            self.assertEqual(
                fetched_order, ["9000001", "9000002", "9000003", "9000004"]
            )
            nov_doc_2 = json.loads(nov_path.read_text(encoding="utf-8"))
            self.assertEqual(nov_doc_2["scanId"], "run-1800")
            self.assertEqual(nov_doc_2["previousScanAt"], "2026-11-15T17:00:00Z")
            self.assertFalse(nov_doc_2["isBaselineScan"])
            self.assertEqual(nov_doc_2["antenasNuevas"], 1)
            self.assertEqual(
                nov_doc_2["frecuenciasNuevas"], 3
            )  # DG-1 (de nueva 9000001) + OR-NEW-3 + OR-NEW-4
            self.assertEqual(nov_doc_2["total"], 4)
            self.assertEqual(
                [(n["tipo"], n["codigo"]) for n in nov_doc_2["novedades"]],
                [
                    ("antena", "9000001"),
                    ("frecuencia", "9000001"),
                    ("frecuencia", "9000004"),
                    ("frecuencia", "9000003"),
                ],
            )

    def test_main_full_crawl_cli_end_to_end_novedades_and_skip_novedades(self) -> None:
        class _FakeResp:
            def __init__(self, body: bytes) -> None:
                self._body = body

            def read(self) -> bytes:
                return self._body

            def __enter__(self) -> _FakeResp:
                return self

            def __exit__(self, *_: object) -> None:
                return None

        madrid_feat = {
            "type": "Feature",
            "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800006",
            "geometry": {"type": "Point", "coordinates": [-3.700000, 40.415000]},
            "properties": {
                "Gis_ID": "2800006",
                "Gis_Latitud": "40.415000",
                "Gis_Longitud": "-3.700000",
                "Gis_Codigo": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800006",
                "Dirección": "CL MAYOR, 1. MADRID, MADRID",
            },
        }
        bcn_feat = {
            "type": "Feature",
            "id": "DS MOBILE NETWORKS, S.L. - 0800777",
            "geometry": {"type": "Point", "coordinates": [2.170000, 41.385000]},
            "properties": {
                "Gis_ID": "0800777",
                "Gis_Latitud": "41.385000",
                "Gis_Longitud": "2.170000",
                "Gis_Codigo": "DS MOBILE NETWORKS, S.L. - 0800777",
                "Dirección": "PS DE GRÀCIA, 10. BARCELONA, BARCELONA",
            },
        }

        def make_urlopen(include_bcn: bool, mov_extra_3500: bool):
            def _urlopen(req: object, timeout: float = 30.0) -> _FakeResp:
                url = getattr(req, "full_url", str(req))
                if "infoantenasGeoJSON.do" in url:
                    if "-3.715000" in url:
                        payload = {"type": "FeatureCollection", "features": [madrid_feat]}
                    else:
                        feats = [bcn_feat] if include_bcn else []
                        payload = {"type": "FeatureCollection", "features": feats}
                    return _FakeResp(
                        json.dumps(payload, ensure_ascii=False).encode("iso-8859-1")
                    )
                if "emplazamiento=2800006" in url:
                    extra_row = (
                        "<tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M M -2205199</td><td>3460.00 - 3600.00</td></tr>"
                        if mov_extra_3500
                        else ""
                    )
                    html = f"""
                        <h2>CARACTERISTICAS TÉCNICAS</h2>
                        <table>
                            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                            <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M M -2200490</td><td>935.10 - 949.90</td></tr>
                            {extra_row}
                        </table>
                    """
                    return _FakeResp(html.encode("iso-8859-1"))
                html_digi = """
                    <h2>CARACTERISTICAS TÉCNICAS</h2>
                    <table>
                        <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                        <tr><td>DS MOBILE NETWORKS, S.L.</td><td>M M -2602235</td><td>1845.10 - 1855.10</td></tr>
                    </table>
                """
                return _FakeResp(html_digi.encode("iso-8859-1"))

            return _urlopen

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            ant_path = tmp / "antenas.json"
            nov_path = tmp / "novedades.json"

            # 1) Escaneo forzado inicial (--skip-novedades): crea base limpia con 0 novedades
            with (
                mock.patch(
                    "urllib.request.urlopen",
                    side_effect=make_urlopen(include_bcn=False, mov_extra_3500=False),
                ),
                mock.patch("time.sleep", return_value=None),
            ):
                rc_base = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--delay",
                        "1.0",
                        "--fetch-bands",
                        "--rescan-since",
                        "2099-01-01T00:00:00Z",
                        "--novedades-output",
                        str(nov_path),
                        "--novedades-mode",
                        "reset",
                        "--skip-novedades",
                        "--scan-id",
                        "forced-baseline",
                    ]
                )
            self.assertEqual(rc_base, 0)
            nov_base = json.loads(nov_path.read_text(encoding="utf-8"))
            self.assertTrue(nov_base["isBaselineScan"])
            self.assertEqual(nov_base["total"], 0)
            self.assertEqual(nov_base["novedades"], [])

            # 2) Siguiente escaneo diario 18:00 (sin --skip-novedades):
            # detecta antena nueva DIGI 0800777 seguida de su frecuencia asociada 1845.10 - 1855.10 MHz,
            # y después la frecuencia nueva 3460.00 - 3600.00 MHz en Movistar 2800006 existente.
            with (
                mock.patch(
                    "urllib.request.urlopen",
                    side_effect=make_urlopen(include_bcn=True, mov_extra_3500=True),
                ),
                mock.patch("time.sleep", return_value=None),
            ):
                rc_daily = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--preserve-from",
                        str(ant_path),
                        "--delay",
                        "1.0",
                        "--fetch-bands",
                        "--rescan-since",
                        "2099-01-01T00:00:00Z",
                        "--novedades-output",
                        str(nov_path),
                        "--novedades-mode",
                        "reset",
                        "--scan-id",
                        "daily-1800",
                    ]
                )
            self.assertEqual(rc_daily, 0)
            nov_daily = json.loads(nov_path.read_text(encoding="utf-8"))
            self.assertFalse(nov_daily["isBaselineScan"])
            self.assertEqual(nov_daily["scanId"], "daily-1800")
            self.assertEqual(nov_daily["total"], 3)
            self.assertEqual(nov_daily["antenasNuevas"], 1)
            self.assertEqual(nov_daily["frecuenciasNuevas"], 2)

            items = nov_daily["novedades"]
            self.assertEqual(len(items), 3)
            self.assertEqual(items[0]["tipo"], "antena")
            self.assertEqual(items[0]["codigo"], "0800777")
            self.assertEqual(items[0]["ubicacion"], "BARCELONA")
            self.assertEqual(items[0]["codigoBanda"], "")
            self.assertEqual(items[0]["frecuencia"], "")

            self.assertEqual(items[1]["tipo"], "frecuencia")
            self.assertEqual(items[1]["codigo"], "0800777")
            self.assertEqual(items[1]["codigoBanda"], "M M -2602235")
            self.assertEqual(items[1]["frecuencia"], "1845.10 - 1855.10 MHz")
            self.assertEqual(items[1]["ubicacion"], "BARCELONA")

            self.assertEqual(items[2]["tipo"], "frecuencia")
            self.assertEqual(items[2]["codigo"], "2800006")
            self.assertEqual(items[2]["codigoBanda"], "M M -2205199")
            self.assertEqual(items[2]["frecuencia"], "3460.00 - 3600.00 MHz")
            self.assertEqual(items[2]["ubicacion"], "MADRID")
            self.assertRegex(
                items[2]["fecha"],
                r"^\d{2}/\d{2}/\d{4} \d{2}:\d{2}:\d{2}$",
            )

    def test_build_scan_status_payload_and_cli_status_output(self) -> None:
        # 1) Fase de censo (0% -> 0.39%)
        censo_zero = fa.build_scan_status_payload(
            state="running",
            scan_id="run-100",
            trigger="schedule",
            record_novedades=True,
            part="1/4",
            phase="censo",
            started_at="2026-04-06T16:00:00Z",
            total_antennas=62230,
            scanned_antennas=0,
            census_boxes_visited=0,
            discovered_antennas=0,
            updated_at="2026-04-06T16:00:02Z",
        )
        self.assertEqual(censo_zero["percent"], 0.0)
        self.assertEqual(censo_zero["trigger"], "schedule")
        self.assertTrue(censo_zero["recordNovedades"])

        censo_mid = fa.build_scan_status_payload(
            state="running",
            scan_id="run-100",
            trigger="schedule",
            record_novedades=True,
            part="1/4",
            phase="censo",
            started_at="2026-04-06T16:00:00Z",
            total_antennas=62230,
            scanned_antennas=0,
            census_boxes_visited=120,
            discovered_antennas=31000,
            updated_at="2026-04-06T16:02:00Z",
        )
        self.assertGreater(censo_mid["percent"], 0.15)
        self.assertLessEqual(censo_mid["percent"], 0.39)

        # 2) Fase de frecuencias (monótona desde >= 0.40% en parte 1/4 hasta 100%)
        freq_start = fa.build_scan_status_payload(
            state="running",
            scan_id="run-100",
            trigger="workflow_dispatch",
            record_novedades=False,
            part="1/4",
            phase="frecuencias",
            started_at="2026-04-06T16:00:00Z",
            total_antennas=62230,
            scanned_antennas=10,
            updated_at="2026-04-06T16:04:15Z",
        )
        self.assertEqual(freq_start["percent"], 0.40)
        self.assertFalse(freq_start["recordNovedades"])

        freq_half = fa.build_scan_status_payload(
            state="running",
            scan_id="run-100",
            trigger="workflow_dispatch",
            record_novedades=False,
            part="2/4",
            phase="frecuencias",
            started_at="2026-04-06T16:00:00Z",
            total_antennas=62230,
            scanned_antennas=31115,
            updated_at="2026-04-06T21:30:00Z",
        )
        self.assertEqual(freq_half["percent"], 50.0)

        freq_done = fa.build_scan_status_payload(
            state="completed",
            scan_id="run-100",
            trigger="schedule",
            record_novedades=True,
            part="4/4",
            phase="frecuencias",
            started_at="2026-04-06T16:00:00Z",
            total_antennas=62230,
            scanned_antennas=62230,
            updated_at="2026-04-07T08:00:00Z",
        )
        self.assertEqual(freq_done["percent"], 100.0)
        self.assertEqual(freq_done["scannedAntennas"], 62230)

        # 3) Emisión real desde CLI con --status-output
        class _FakeResp:
            def __init__(self, payload: bytes) -> None:
                self._payload = payload

            def read(self) -> bytes:
                return self._payload

            def __enter__(self) -> "_FakeResp":
                return self

            def __exit__(self, *args: object) -> None:
                return None

        def _fake_urlopen(req: object, timeout: float = 30.0) -> _FakeResp:
            url = req.full_url if hasattr(req, "full_url") else str(req)
            if "infoantenasGeoJSON" in url:
                fc = {
                    "type": "FeatureCollection",
                    "features": [
                        {
                            "type": "Feature",
                            "geometry": {
                                "type": "Point",
                                "coordinates": [-3.642914, 40.434322],
                            },
                            "properties": {
                                "Gis_ID": "2800006",
                                "Operador": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800006",
                                "Direccion": "CL EMILIO FERRARI, 11. MADRID, MADRID",
                            },
                        }
                    ],
                }
                return _FakeResp(json.dumps(fc).encode("utf-8"))
            html = """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table>
                    <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                    <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M M -2200490</td><td>935.10 - 949.90</td></tr>
                </table>
            """
            return _FakeResp(html.encode("iso-8859-1"))

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            ant_path = tmp / "antenas.json"
            status_path = tmp / "scan-status.json"
            with (
                mock.patch("urllib.request.urlopen", side_effect=_fake_urlopen),
                mock.patch("time.sleep", return_value=None),
            ):
                rc = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--delay",
                        "1.0",
                        "--fetch-bands",
                        "--scan-id",
                        "live-test-1",
                        "--scan-trigger",
                        "workflow_dispatch",
                        "--scan-part",
                        "1/4",
                        "--skip-novedades",
                        "--status-output",
                        str(status_path),
                    ]
                )
            self.assertEqual(rc, 0)
            self.assertTrue(status_path.exists())
            status_doc = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(status_doc["state"], "completed")
            self.assertEqual(status_doc["scanId"], "live-test-1")
            self.assertEqual(status_doc["trigger"], "workflow_dispatch")
            self.assertFalse(status_doc["recordNovedades"])
            self.assertEqual(status_doc["scannedAntennas"], 1)
            self.assertEqual(status_doc["totalAntennas"], 1)
            self.assertEqual(status_doc["percent"], 100.0)
            self.assertEqual(status_doc["schemaVersion"], 2)
            self.assertIn("completedDatasetUpdatedAt", status_doc)

    def test_keepalive_http_client_socket_reuse_gzip_reconnect_and_429_cooldown(self) -> None:
        seen_client_ports: list[int] = []
        drop_state = {"dropped_once": False}
        lock = threading.Lock()

        html_sample = """
            <h2>CARACTERISTICAS TÉCNICAS</h2>
            <table>
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M M -2200490</td><td>935.10 - 949.90</td></tr>
            </table>
        """.encode("iso-8859-1")
        gz_html = gzip.compress(html_sample)

        class _KeepAliveHandler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, format: str, *args: object) -> None:  # noqa: A002
                return None

            def do_GET(self) -> None:  # noqa: N802
                with lock:
                    seen_client_ports.append(int(self.client_address[1]))

                if self.path == "/ok-gzip":
                    self.send_response(200)
                    self.send_header("Content-Type", "text/html; charset=ISO-8859-1")
                    self.send_header("Content-Encoding", "gzip")
                    self.send_header("Content-Length", str(len(gz_html)))
                    self.send_header("Connection", "keep-alive")
                    self.end_headers()
                    self.wfile.write(gz_html)
                    return

                if self.path == "/ok-plain":
                    self.send_response(200)
                    self.send_header("Content-Type", "text/html; charset=ISO-8859-1")
                    self.send_header("Content-Length", str(len(html_sample)))
                    self.send_header("Connection", "keep-alive")
                    self.end_headers()
                    self.wfile.write(html_sample)
                    return

                if self.path == "/drop-once":
                    with lock:
                        should_drop = not drop_state["dropped_once"]
                        drop_state["dropped_once"] = True
                    if should_drop:
                        # Simula cierre abrupto de socket Keep-Alive reutilizado en el servidor
                        self.close_connection = True
                        return
                    self.send_response(200)
                    self.send_header("Content-Type", "text/html; charset=ISO-8859-1")
                    self.send_header("Content-Length", str(len(html_sample)))
                    self.send_header("Connection", "keep-alive")
                    self.end_headers()
                    self.wfile.write(html_sample)
                    return

                if self.path == "/rate-limit":
                    body = b"Too Many Requests"
                    self.send_response(429)
                    self.send_header("Retry-After", "1.5")
                    self.send_header("Content-Length", str(len(body)))
                    self.send_header("Connection", "keep-alive")
                    self.end_headers()
                    self.wfile.write(body)
                    return

                self.send_response(404)
                self.send_header("Content-Length", "0")
                self.end_headers()

        server = ThreadingHTTPServer(("127.0.0.1", 0), _KeepAliveHandler)
        port = server.server_address[1]
        srv_thread = threading.Thread(target=server.serve_forever, daemon=True)
        srv_thread.start()
        client = fa._ThreadLocalKeepAliveClient()

        try:
            b1 = client.fetch_bytes(
                f"http://127.0.0.1:{port}/ok-gzip",
                headers={"User-Agent": "TestKeepAlive/1.0"},
                timeout=5.0,
            )
            parsed1 = fa.parse_detalle_estacion_html(fa.decode_detalle_estacion_payload(b1))
            self.assertEqual(len(parsed1), 1)
            self.assertEqual(parsed1[0]["referencia"], "M M -2200490")

            b2 = client.fetch_bytes(
                f"http://127.0.0.1:{port}/ok-plain",
                headers={"User-Agent": "TestKeepAlive/1.0"},
                timeout=5.0,
            )
            self.assertIn("CARACTERISTICAS TÉCNICAS", fa.decode_detalle_estacion_payload(b2))
            # Ambas peticiones reutilizan exactamente el mismo socket TCP efímero
            self.assertEqual(seen_client_ports[0], seen_client_ports[1])

            # Si el servidor corta el socket Keep-Alive reutilizado, se reconecta de forma transparente
            b3 = client.fetch_bytes(
                f"http://127.0.0.1:{port}/drop-once",
                headers={"User-Agent": "TestKeepAlive/1.0"},
                timeout=5.0,
            )
            self.assertIn("935.10 - 949.90", fa.decode_detalle_estacion_payload(b3))
            self.assertEqual(len(seen_client_ports), 4)
            self.assertEqual(seen_client_ports[2], seen_client_ports[0])
            self.assertNotEqual(seen_client_ports[3], seen_client_ports[0])

            # HTTP 429 registra enfriamiento adaptativo compartido y propaga HTTPError
            fake_clock = FakeClock()
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                client.fetch_bytes(
                    f"http://127.0.0.1:{port}/rate-limit",
                    headers={"User-Agent": "TestKeepAlive/1.0"},
                    timeout=5.0,
                    clock_fn=fake_clock.time,
                )
            ctx.exception.close()
            self.assertEqual(ctx.exception.code, 429)
            client.wait_if_cooled_down(clock_fn=fake_clock.time, sleep_fn=fake_clock.sleep)
            self.assertEqual(fake_clock.sleeps, [1.5])
        finally:
            client.close_all()
            server.shutdown()
            server.server_close()
            srv_thread.join(timeout=3.0)

    def test_parallel_multi_worker_census_and_band_enrichment_speedup_and_fusion_invariants(self) -> None:
        # 1) Censo paralelo (workers=8) con subdivisión quadtree (>= 450) + invariantes de fusión:
        #    - 2 declaraciones Vodafone a ~14 m se fusionan en 1 antena con mergedGids
        #    - 2 declaraciones Telefónica a ~10 m NUNCA se fusionan
        def _feat(gid: str, op_label: str, lat: float, lon: float, mun: str = "MADRID") -> dict[str, object]:
            return {
                "type": "Feature",
                "id": f"{op_label} - {gid}",
                "geometry": {"type": "Point", "coordinates": [lon, lat]},
                "properties": {
                    "Gis_ID": gid,
                    "Gis_Codigo": f"{op_label} - {gid}",
                    "Dirección": f"CL PRUEBA, 1. {mun}, MADRID",
                },
            }

        capped_parent_features = [
            _feat(f"287{i:04d}", "ORANGE ESPAGNE, S.A.U.", 40.40 + (i % 20) * 0.002, -3.70 + (i // 20) * 0.002)
            for i in range(fa.SERVER_FEATURE_CAP)
        ]

        def parallel_bbox_fetch(bbox: fa.BBox, _zoom: int) -> list[dict[str, object]]:
            min_lon, min_lat, max_lon, max_lat = bbox
            span_lon = max_lon - min_lon
            # La hoja pre-subdividida que contiene Madrid centro (-3.70, 40.42, span_lon ~0.043°) dispara subdivisión dinámica
            if min_lon <= -3.70 < max_lon and min_lat <= 40.42 < max_lat:
                if span_lon > 0.03:
                    return capped_parent_features
                # Hijos subdivididos devuelven los registros finales incluyendo Vodafone <35m y Telefónica <35m
                return [
                    _feat("144693", "VODAFONE ESPAÑA, S.A.U.", 40.420000, -3.700000),
                    _feat("0144693", "VODAFONE ESPAÑA, S.A.U.", 40.420100, -3.700000),  # ~11.1 m (< 35m -> fusiona)
                    _feat("2890001", "TELEFONICA MOVILES ESPAÑA, S.A.U.", 40.421000, -3.700000),
                    _feat("2890002", "TELEFONICA MOVILES ESPAÑA, S.A.U.", 40.421080, -3.700000),  # ~8.9 m (Telefónica -> NO fusiona)
                ]
            return []

        crawler = fa.InfoantenasCrawler(
            delay_seconds=0.0,
            workers=8,
            fetch_fn=parallel_bbox_fetch,
        )
        census_ds = crawler.crawl(region="all")
        self.assertGreaterEqual(census_ds["crawlStats"]["subdividedBoxes"], 1)
        self.assertEqual(census_ds["crawlStats"]["vodafoneFusedDuplicates"], 1)
        census_by_id = {a["id"]: a for a in census_ds["antenas"]}
        self.assertIn("VODAFONE ESPAÑA, S.A.U. - 144693", census_by_id)
        self.assertNotIn("VODAFONE ESPAÑA, S.A.U. - 0144693", census_by_id)
        self.assertEqual(
            census_by_id["VODAFONE ESPAÑA, S.A.U. - 144693"]["mergedGids"],
            ["144693", "0144693"],
        )
        # Telefónica a < 35 m se conserva íntegra como 2 antenas independientes
        self.assertIn("TELEFONICA MOVILES ESPAÑA, S.A.U. - 2890001", census_by_id)
        self.assertIn("TELEFONICA MOVILES ESPAÑA, S.A.U. - 2890002", census_by_id)

        # 2) Aceleración real > 5x en enriquecimiento paralelo de bandas (workers=16 sobre 32 GIDs con latencia 0.04s)
        #    Tiempo secuencial equivalente = 32 * 0.04s = 1.28s; en paralelo con 16 hilos debe tardar < 0.25s (> 5.1x más rápido).
        bench_records: list[dict[str, object]] = [
            {
                "id": "VODAFONE ESPAÑA, S.A.U. - 144693",
                "gid": "144693",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "lat": 40.420000,
                "lon": -3.700000,
                "dir": "CL ALCALA, 1",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "VODAFONE ESPAÑA, S.A.U. - 0144693",
                "gid": "0144693",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "lat": 40.420100,
                "lon": -3.700000,
                "dir": "CL ALCALA, 1",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800006",
                "gid": "2800006",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.430000,
                "lon": -3.650000,
                "dir": "CL EMILIO FERRARI, 11",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "DS MOBILE NETWORKS, S.L. - 2800006",
                "gid": "2800006",
                "op": "digi",
                "opRaw": "DS MOBILE NETWORKS, S.L.",
                "lat": 40.430000,
                "lon": -3.650000,
                "dir": "CL EMILIO FERRARI, 11",
                "mun": "MADRID",
                "prov": "MADRID",
            },
        ]
        for idx in range(29):
            gid = f"285{idx:04d}"
            bench_records.append(
                {
                    "id": f"TELEFONICA MOVILES ESPAÑA, S.A.U. - {gid}",
                    "gid": gid,
                    "op": "movistar",
                    "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                    "lat": 40.30 + idx * 0.005,
                    "lon": -3.70,
                    "dir": f"AV PARALELA, {idx}",
                    "mun": "MADRID",
                    "prov": "MADRID",
                }
            )

        bench_ds = fa.build_dataset(
            bench_records,
            crawl_stats={
                "requestsCount": 1,
                "durationSeconds": 0.1,
                "gridBoxesVisited": 1,
                "subdividedBoxes": 0,
                "zoomParam": 7,
                "delaySeconds": 0.0,
            },
        )
        # 1 fusionada Vodafone + 2 en 2800006 + 29 individuales = 32 antenas y 32 GIDs únicos (144693, 0144693, 2800006 + 29)
        self.assertEqual(bench_ds["total"], 32)

        def simulated_network_detalle(gid: str) -> str:
            time.sleep(0.04)
            if gid == "144693":
                return """
                    <h2>CARACTERISTICAS TÉCNICAS</h2>
                    <table>
                        <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                        <tr><td>VODAFONE ESPAÑA, S.A.U.</td><td>V1</td><td>842.00 - 852.00</td></tr>
                    </table>
                """
            if gid == "0144693":
                return """
                    <h2>CARACTERISTICAS TÉCNICAS</h2>
                    <table>
                        <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                        <tr><td>VODAFONE ESPAÑA, S.A.U.</td><td>V2</td><td>3600.00 - 3690.00</td></tr>
                    </table>
                """
            if gid == "2800006":
                return """
                    <h2>CARACTERISTICAS TÉCNICAS</h2>
                    <table>
                        <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                        <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M1</td><td>935.10 - 949.90</td></tr>
                        <tr><td>DS MOBILE NETWORKS, S.L.</td><td>D1</td><td>2110.00 - 2120.00</td></tr>
                    </table>
                """
            return f"""
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table>
                    <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                    <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>REF-{gid}</td><td>1805.10 - 1825.10</td></tr>
                </table>
            """

        sequential_equivalent_s = 32 * 0.04  # 1.28s
        t0 = time.monotonic()
        enricher = fa.BandEnricher(
            delay_seconds=0.0,
            workers=16,
            fetch_fn=simulated_network_detalle,
        )
        enricher.enrich_dataset(bench_ds)
        elapsed_s = time.monotonic() - t0

        self.assertEqual(enricher.requests_count, 32)
        self.assertEqual(bench_ds["crawlStats"]["bandsPopulatedCount"], 32)
        speedup = sequential_equivalent_s / max(0.001, elapsed_s)
        self.assertGreater(
            speedup,
            5.0,
            f"Se esperaba aceleración paralela > 5x, obtenida {speedup:.2f}x (elapsed={elapsed_s:.3f}s)",
        )

        by_id = {a["id"]: a for a in bench_ds["antenas"]}
        self.assertEqual(
            by_id["VODAFONE ESPAÑA, S.A.U. - 144693"]["bandas"],
            ["800 MHz", "3500 MHz"],
        )
        self.assertEqual(
            by_id["TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800006"]["bandas"],
            ["900 MHz"],
        )
        self.assertEqual(
            by_id["DS MOBILE NETWORKS, S.L. - 2800006"]["bandas"],
            ["2100 MHz"],
        )

    def test_live_delta_stream_writer_chunking_reconciliation_skip_novedades_and_append(self) -> None:
        # 1) Prueba unitaria directa de LiveDeltaStreamWriter con chunk_capacity=2 y reconciliación post-censo
        with tempfile.TemporaryDirectory() as tmpdir:
            live_dir = Path(tmpdir) / "live-unit"
            writer = fa.LiveDeltaStreamWriter(
                live_dir,
                scan_id="scan-live-1",
                mode="reset",
                record_novedades=True,
                previous_scan_at="2026-11-15T18:00:00Z",
                chunk_capacity=2,
                flush_interval_seconds=0.0,
            )
            # Emisión provisional durante el censo (sin mergedGids aún)
            prov_ant = {
                "id": "VODAFONE ESPAÑA, S.A.U. - 144693",
                "gid": "144693",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "lat": 40.42,
                "lon": -3.70,
                "dir": "CL ALCALA, 1",
                "mun": "MADRID",
                "prov": "MADRID",
            }
            writer.record_provisional_new_antennas(
                [prov_ant],
                [
                    {
                        "id": "ant:VODAFONE ESPAÑA, S.A.U. - 144693",
                        "tipo": "antena",
                        "op": "vodafone",
                        "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                        "codigo": "144693",
                        "antennaId": "VODAFONE ESPAÑA, S.A.U. - 144693",
                        "codigoBanda": "",
                        "frecuencia": "",
                        "ubicacion": "MADRID",
                        "prov": "MADRID",
                        "scannedAt": "2026-11-16T18:00:01Z",
                        "fecha": "16/11/2026 19:00:01",
                    }
                ],
            )
            # Con chunk_capacity=2 (1 antena + 1 novedad = 2 ítems), se sella live-chunk-0.json
            self.assertEqual(writer.chunk_count, 1)
            self.assertTrue((live_dir / "live-chunk-0.json").exists())

            # Reconciliación post-fusión Vodafone (< 35m) emite replacesNewAntennas=True con mergedGids
            canon_ant = {**prov_ant, "mergedGids": ["144693", "0144693"]}
            writer.reconcile_post_census_new_antennas(
                [canon_ant],
                [
                    {
                        "id": "ant:VODAFONE ESPAÑA, S.A.U. - 144693",
                        "tipo": "antena",
                        "op": "vodafone",
                        "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                        "codigo": "144693",
                        "antennaId": "VODAFONE ESPAÑA, S.A.U. - 144693",
                        "codigoBanda": "",
                        "frecuencia": "",
                        "ubicacion": "MADRID",
                        "prov": "MADRID",
                        "scannedAt": "2026-11-16T18:00:02Z",
                        "fecha": "16/11/2026 19:00:02",
                    }
                ],
            )
            self.assertEqual(writer.chunk_count, 2)
            chunk1 = json.loads((live_dir / "live-chunk-1.json").read_text(encoding="utf-8"))
            self.assertTrue(chunk1["replacesNewAntennas"])
            self.assertEqual(chunk1["newAntennas"][0]["mergedGids"], ["144693", "0144693"])
            self.assertEqual(writer.total_new_antennas, 1)

            # Parche RF posterior va a live-tail.json sin perder los chunks previos
            writer.record_band_updates(
                [
                    {
                        "id": "VODAFONE ESPAÑA, S.A.U. - 144693",
                        "gid": "144693",
                        "mergedGids": ["144693", "0144693"],
                        "bandas": ["800 MHz", "3500 MHz"],
                        "frecuencias": ["842.00 - 852.00", "3600.00 - 3690.00"],
                        "concesiones": [{"ref": "V1", "range": "842.00 - 852.00", "banda": "800 MHz"}],
                        "bandsScannedAt": "2026-11-16T18:00:05Z",
                    }
                ],
                [],
                force_flush=True,
            )
            tail_doc = json.loads((live_dir / "live-tail.json").read_text(encoding="utf-8"))
            self.assertTrue(tail_doc["isTail"])
            self.assertEqual(tail_doc["chunkIndex"], 2)
            self.assertEqual(len(tail_doc["bandPatches"]), 1)
            self.assertEqual(writer.total_updated_antennas, 1)

        # 2) Prueba CLI end-to-end: --skip-novedades vs normal + continuación --live-mode append
        class _FakeResp:
            def __init__(self, payload: bytes) -> None:
                self._payload = payload

            def read(self) -> bytes:
                return self._payload

            def __enter__(self) -> "_FakeResp":
                return self

            def __exit__(self, *args: object) -> None:
                return None

        def make_cli_urlopen(*, add_new_voda_pair: bool, upgrade_mov_3500: bool):
            def _urlopen(req: object, timeout: float = 30.0) -> _FakeResp:
                url = req.full_url if hasattr(req, "full_url") else str(req)
                if "infoantenasGeoJSON" in url:
                    feats = [
                        {
                            "type": "Feature",
                            "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800006",
                            "geometry": {"type": "Point", "coordinates": [-3.642914, 40.434322]},
                            "properties": {
                                "Gis_ID": "2800006",
                                "Gis_Codigo": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800006",
                                "Dirección": "CL EMILIO FERRARI, 11. MADRID, MADRID",
                            },
                        }
                    ]
                    if add_new_voda_pair and "-3.7" in url:
                        feats.extend(
                            [
                                {
                                    "type": "Feature",
                                    "id": "VODAFONE ESPAÑA, S.A.U. - 144693",
                                    "geometry": {"type": "Point", "coordinates": [-3.700000, 40.420000]},
                                    "properties": {
                                        "Gis_ID": "144693",
                                        "Gis_Codigo": "VODAFONE ESPAÑA, S.A.U. - 144693",
                                        "Dirección": "CL ALCALA, 1. MADRID, MADRID",
                                    },
                                },
                                {
                                    "type": "Feature",
                                    "id": "VODAFONE ESPAÑA, S.A.U. - 0144693",
                                    "geometry": {"type": "Point", "coordinates": [-3.700000, 40.420090]},
                                    "properties": {
                                        "Gis_ID": "0144693",
                                        "Gis_Codigo": "VODAFONE ESPAÑA, S.A.U. - 0144693",
                                        "Dirección": "CL ALCALA, 1. MADRID, MADRID",
                                    },
                                },
                            ]
                        )
                    return _FakeResp(json.dumps({"type": "FeatureCollection", "features": feats}).encode("utf-8"))

                if "emplazamiento=2800006" in url:
                    extra = (
                        "<tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M M -2205199</td><td>3460.00 - 3600.00</td></tr>"
                        if upgrade_mov_3500
                        else ""
                    )
                    html = f"""
                        <h2>CARACTERISTICAS TÉCNICAS</h2>
                        <table>
                            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                            <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M M -2200490</td><td>935.10 - 949.90</td></tr>
                            {extra}
                        </table>
                    """
                    return _FakeResp(html.encode("iso-8859-1"))

                if "emplazamiento=0144693" in url:
                    html_voda_3500 = """
                        <h2>CARACTERISTICAS TÉCNICAS</h2>
                        <table>
                            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                            <tr><td>VODAFONE ESPAÑA, S.A.U.</td><td>V-3500</td><td>3600.00 - 3690.00</td></tr>
                        </table>
                    """
                    return _FakeResp(html_voda_3500.encode("iso-8859-1"))

                html_voda_800 = """
                    <h2>CARACTERISTICAS TÉCNICAS</h2>
                    <table>
                        <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                        <tr><td>VODAFONE ESPAÑA, S.A.U.</td><td>V-800</td><td>842.00 - 852.00</td></tr>
                    </table>
                """
                return _FakeResp(html_voda_800.encode("iso-8859-1"))

            return _urlopen

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            ant_path = tmp / "antenas.json"
            nov_path = tmp / "novedades.json"
            live_dir = tmp / "scan-live"
            status_path = live_dir / "scan-status.json"

            # Paso A: Línea base inicial con --skip-novedades
            with mock.patch(
                "urllib.request.urlopen",
                side_effect=make_cli_urlopen(add_new_voda_pair=False, upgrade_mov_3500=False),
            ):
                rc0 = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--delay",
                        "0.0",
                        "--workers",
                        "4",
                        "--census-workers",
                        "2",
                        "--fetch-bands",
                        "--skip-novedades",
                        "--scan-id",
                        "base-0",
                        "--novedades-output",
                        str(nov_path),
                        "--live-dir",
                        str(live_dir),
                        "--status-output",
                        str(status_path),
                    ]
                )
            self.assertEqual(rc0, 0)
            st0 = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(st0["liveNovedadesCount"], 0)
            self.assertGreaterEqual(st0["liveUpdatedAntennasCount"], 1)
            tail0 = json.loads((live_dir / "live-tail.json").read_text(encoding="utf-8"))
            self.assertEqual(tail0["novedades"], [])
            self.assertEqual(len(tail0["bandPatches"]), 1)

            # Paso B: Escaneo forzado CON --skip-novedades cuando entra una antena nueva + banda nueva:
            # el mapa recibe newAntennas y bandPatches en vivo, pero novedades permanece vacío ([]).
            ant_skip_copy = tmp / "antenas_skip.json"
            ant_skip_copy.write_bytes(ant_path.read_bytes())
            live_skip_dir = tmp / "scan-live-skip"
            status_skip_path = live_skip_dir / "scan-status.json"
            with mock.patch(
                "urllib.request.urlopen",
                side_effect=make_cli_urlopen(add_new_voda_pair=True, upgrade_mov_3500=True),
            ):
                rc_skip = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_skip_copy),
                        "--preserve-from",
                        str(ant_skip_copy),
                        "--delay",
                        "0.0",
                        "--workers",
                        "4",
                        "--census-workers",
                        "2",
                        "--fetch-bands",
                        "--rescan-since",
                        "2099-01-01T00:00:00Z",
                        "--skip-novedades",
                        "--scan-id",
                        "forced-skip-1",
                        "--live-dir",
                        str(live_skip_dir),
                        "--status-output",
                        str(status_skip_path),
                    ]
                )
            self.assertEqual(rc_skip, 0)
            st_skip = json.loads(status_skip_path.read_text(encoding="utf-8"))
            self.assertFalse(st_skip["recordNovedades"])
            self.assertEqual(st_skip["liveNewAntennasCount"], 1)
            self.assertEqual(st_skip["liveUpdatedAntennasCount"], 2)
            self.assertEqual(st_skip["liveNovedadesCount"], 0)
            tail_skip = json.loads((live_skip_dir / "live-tail.json").read_text(encoding="utf-8"))
            self.assertEqual(tail_skip["novedades"], [])
            self.assertEqual(len(tail_skip["newAntennas"]), 1)
            self.assertEqual(tail_skip["newAntennas"][0]["mergedGids"], ["144693", "0144693"])
            self.assertEqual(len(tail_skip["bandPatches"]), 2)

            # Paso C: Escaneo diario (Parte 1/2 limitada a --max-band-requests 2 para Vodafone fusionada,
            # seguida de Parte 2/2 con --enrich-bands-only, --bands-checkpoint-file y --live-mode append para Movistar 2800006)
            base_ds = json.loads(ant_path.read_text(encoding="utf-8"))
            for a_rec in base_ds["antenas"]:
                a_rec["bandsScannedAt"] = "2000-01-01T00:00:00Z"
            ant_path.write_text(json.dumps(base_ds), encoding="utf-8")
            bands_ckpt_path = tmp / "bands-checkpoint.json.gz"

            with mock.patch(
                "urllib.request.urlopen",
                side_effect=make_cli_urlopen(add_new_voda_pair=True, upgrade_mov_3500=True),
            ):
                rc_p1 = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--preserve-from",
                        str(ant_path),
                        "--delay",
                        "0.0",
                        "--workers",
                        "2",
                        "--census-workers",
                        "2",
                        "--fetch-bands",
                        "--max-band-requests",
                        "2",
                        "--rescan-since",
                        "2020-01-01T00:00:00Z",
                        "--bands-checkpoint-file",
                        str(bands_ckpt_path),
                        "--novedades-output",
                        str(nov_path),
                        "--novedades-mode",
                        "reset",
                        "--scan-id",
                        "daily-2part",
                        "--scan-part",
                        "1/2",
                        "--live-dir",
                        str(live_dir),
                        "--live-mode",
                        "reset",
                        "--status-output",
                        str(status_path),
                    ]
                )
            self.assertEqual(rc_p1, 0)
            self.assertTrue(bands_ckpt_path.exists())
            st_p1 = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(st_p1["state"], "running")
            self.assertEqual(st_p1["scannedAntennas"], 1)
            self.assertEqual(st_p1["totalAntennas"], 2)
            seq_after_p1 = st_p1["deltaSeq"]
            self.assertGreater(seq_after_p1, 0)

            with mock.patch(
                "urllib.request.urlopen",
                side_effect=make_cli_urlopen(add_new_voda_pair=True, upgrade_mov_3500=True),
            ):
                rc_p2 = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--delay",
                        "0.0",
                        "--workers",
                        "2",
                        "--rescan-since",
                        "2020-01-01T00:00:00Z",
                        "--bands-checkpoint-file",
                        str(bands_ckpt_path),
                        "--novedades-output",
                        str(nov_path),
                        "--novedades-mode",
                        "append",
                        "--scan-id",
                        "daily-2part",
                        "--scan-part",
                        "2/2",
                        "--live-dir",
                        str(live_dir),
                        "--live-mode",
                        "append",
                        "--status-output",
                        str(status_path),
                    ]
                )
            self.assertEqual(rc_p2, 0)
            st_p2 = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(st_p2["state"], "completed")
            self.assertGreater(st_p2["deltaSeq"], seq_after_p1)
            self.assertEqual(st_p2["liveNewAntennasCount"], 1)
            self.assertEqual(st_p2["liveUpdatedAntennasCount"], 2)
            # 1 antena nueva Vodafone + sus 2 frecuencias asociadas + 1 frecuencia nueva en Movistar 2800006 existente = 4
            self.assertEqual(st_p2["liveNovedadesCount"], 4)
            final_ds = json.loads(ant_path.read_text(encoding="utf-8"))
            self.assertEqual(st_p2["completedDatasetUpdatedAt"], final_ds["updatedAt"])

            nov_p2 = json.loads(nov_path.read_text(encoding="utf-8"))
            self.assertEqual(nov_p2["total"], 4)
            self.assertEqual(nov_p2["antenasNuevas"], 1)
            self.assertEqual(nov_p2["frecuenciasNuevas"], 3)
            self.assertEqual(
                [
                    (n["tipo"], n["op"], n["codigo"], n["frecuencia"])
                    for n in nov_p2["novedades"]
                ],
                [
                    ("antena", "vodafone", "144693", ""),
                    ("frecuencia", "vodafone", "144693", "842.00 - 852.00 MHz"),
                    ("frecuencia", "vodafone", "144693", "3600.00 - 3690.00 MHz"),
                    ("frecuencia", "movistar", "2800006", "3460.00 - 3600.00 MHz"),
                ],
            )

    def test_sort_novedades_grouped_interleaves_each_new_antenna_with_its_frequencies_before_existing(
        self,
    ) -> None:
        scrambled: list[dict[str, object]] = [
            # Frecuencias de antenas ya existentes (incluso con marca temporal más reciente que las nuevas)
            {
                "id": "freq:EXIST-1:M2:3460.00 - 3600.00",
                "tipo": "frecuencia",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "codigo": "4100500",
                "antennaId": "EXIST-1",
                "codigoBanda": "M2",
                "frecuencia": "3460.00 - 3600.00 MHz",
                "ubicacion": "SEVILLA",
                "prov": "SEVILLA",
                "scannedAt": "2026-11-16T18:25:00Z",
                "fecha": "16/11/2026 19:25:00",
            },
            {
                "id": "freq:EXIST-2:OR1:1805.10 - 1825.10",
                "tipo": "frecuencia",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "codigo": "4600600",
                "antennaId": "",  # Prueba respaldo de clave op::codigo cuando antennaId está vacío
                "codigoBanda": "OR1",
                "frecuencia": "1805.10 - 1825.10 MHz",
                "ubicacion": "VALENCIA",
                "prov": "VALENCIA",
                "scannedAt": "2026-11-16T18:20:00Z",
                "fecha": "16/11/2026 19:20:00",
            },
            {
                "id": "freq:EXIST-1:M1:935.10 - 949.90",
                "tipo": "frecuencia",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "codigo": "4100500",
                "antennaId": "EXIST-1",
                "codigoBanda": "M1",
                "frecuencia": "935.10 - 949.90 MHz",
                "ubicacion": "SEVILLA",
                "prov": "SEVILLA",
                "scannedAt": "2026-11-16T18:25:00Z",
                "fecha": "16/11/2026 19:25:00",
            },
            # Frecuencias desordenadas de Antena Nueva A (incluye 26 GHz para verificar * 1000 MHz)
            {
                "id": "freq:NEW-A:D3:26.50 - 27.50 GHz",
                "tipo": "frecuencia",
                "op": "digi",
                "opRaw": "DS MOBILE NETWORKS, S.L.",
                "codigo": "0800100",
                "antennaId": "NEW-A",
                "codigoBanda": "D3",
                "frecuencia": "26.50 - 27.50 GHz",
                "ubicacion": "BARCELONA",
                "prov": "BARCELONA",
                "scannedAt": "2026-11-16T18:10:00Z",
                "fecha": "16/11/2026 19:10:00",
            },
            {
                "id": "freq:NEW-B:V2:3600.00 - 3690.00",
                "tipo": "frecuencia",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "codigo": "2800200",
                "antennaId": "NEW-B",
                "codigoBanda": "V2",
                "frecuencia": "3600.00 - 3690.00 MHz",
                "ubicacion": "MADRID",
                "prov": "MADRID",
                "scannedAt": "2026-11-16T18:08:00Z",
                "fecha": "16/11/2026 19:08:00",
            },
            # Antena Nueva B (escaneada a las 18:01Z -> va después de Antena Nueva A de las 18:05Z)
            {
                "id": "ant:NEW-B",
                "tipo": "antena",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "codigo": "2800200",
                "antennaId": "NEW-B",
                "codigoBanda": "",
                "frecuencia": "",
                "ubicacion": "MADRID",
                "prov": "MADRID",
                "scannedAt": "2026-11-16T18:01:00Z",
                "fecha": "16/11/2026 19:01:00",
            },
            {
                "id": "freq:NEW-A:D2:3420.00 - 3460.00",
                "tipo": "frecuencia",
                "op": "digi",
                "opRaw": "DS MOBILE NETWORKS, S.L.",
                "codigo": "0800100",
                "antennaId": "NEW-A",
                "codigoBanda": "D2",
                "frecuencia": "3420.00 - 3460.00 MHz",
                "ubicacion": "BARCELONA",
                "prov": "BARCELONA",
                "scannedAt": "2026-11-16T18:10:00Z",
                "fecha": "16/11/2026 19:10:00",
            },
            # Duplicado previo de NEW-A que debe deduplicarse conservando la última copia
            {
                "id": "ant:NEW-A",
                "tipo": "antena",
                "op": "digi",
                "opRaw": "DS MOBILE NETWORKS, S.L.",
                "codigo": "0800100",
                "antennaId": "NEW-A",
                "codigoBanda": "",
                "frecuencia": "",
                "ubicacion": "ANTIGUO",
                "prov": "BARCELONA",
                "scannedAt": "2026-11-16T18:00:00Z",
                "fecha": "16/11/2026 19:00:00",
            },
            {
                "id": "freq:NEW-B:V1:758.00 - 768.00",
                "tipo": "frecuencia",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "codigo": "2800200",
                "antennaId": "NEW-B",
                "codigoBanda": "V1",
                "frecuencia": "758.00 - 768.00 MHz",
                "ubicacion": "MADRID",
                "prov": "MADRID",
                "scannedAt": "2026-11-16T18:08:00Z",
                "fecha": "16/11/2026 19:08:00",
            },
            {
                "id": "freq:NEW-A:D1:1845.10 - 1855.10",
                "tipo": "frecuencia",
                "op": "digi",
                "opRaw": "DS MOBILE NETWORKS, S.L.",
                "codigo": "0800100",
                "antennaId": "NEW-A",
                "codigoBanda": "D1",
                "frecuencia": "1845.10 - 1855.10 MHz",
                "ubicacion": "BARCELONA",
                "prov": "BARCELONA",
                "scannedAt": "2026-11-16T18:10:00Z",
                "fecha": "16/11/2026 19:10:00",
            },
            # Copia final de Antena Nueva A (18:05Z -> primera antena nueva)
            {
                "id": "ant:NEW-A",
                "tipo": "antena",
                "op": "digi",
                "opRaw": "DS MOBILE NETWORKS, S.L.",
                "codigo": "0800100",
                "antennaId": "NEW-A",
                "codigoBanda": "",
                "frecuencia": "",
                "ubicacion": "BARCELONA",
                "prov": "BARCELONA",
                "scannedAt": "2026-11-16T18:05:00Z",
                "fecha": "16/11/2026 19:05:00",
            },
        ]

        ordered = fa.sort_novedades_grouped(scrambled)  # type: ignore[arg-type]
        self.assertEqual(len(ordered), 10)
        self.assertEqual(ordered[0]["ubicacion"], "BARCELONA")
        self.assertEqual(
            [(item["id"], item["tipo"], item["frecuencia"]) for item in ordered],
            [
                # 1) Antena Nueva A + sus 3 frecuencias ordenadas por MHz (1800 -> 3500 -> 26 GHz)
                ("ant:NEW-A", "antena", ""),
                ("freq:NEW-A:D1:1845.10 - 1855.10", "frecuencia", "1845.10 - 1855.10 MHz"),
                ("freq:NEW-A:D2:3420.00 - 3460.00", "frecuencia", "3420.00 - 3460.00 MHz"),
                ("freq:NEW-A:D3:26.50 - 27.50 GHz", "frecuencia", "26.50 - 27.50 GHz"),
                # 2) Antena Nueva B + sus 2 frecuencias ordenadas por MHz (700 -> 3500)
                ("ant:NEW-B", "antena", ""),
                ("freq:NEW-B:V1:758.00 - 768.00", "frecuencia", "758.00 - 768.00 MHz"),
                ("freq:NEW-B:V2:3600.00 - 3690.00", "frecuencia", "3600.00 - 3690.00 MHz"),
                # 3) Antenas ya existentes agrupadas (EXIST-1 a las 18:25Z antes que EXIST-2 a las 18:20Z)
                ("freq:EXIST-1:M1:935.10 - 949.90", "frecuencia", "935.10 - 949.90 MHz"),
                ("freq:EXIST-1:M2:3460.00 - 3600.00", "frecuencia", "3460.00 - 3600.00 MHz"),
                ("freq:EXIST-2:OR1:1805.10 - 1825.10", "frecuencia", "1805.10 - 1825.10 MHz"),
            ],
        )

    def test_publish_scan_status_git_tree_push_blob_cache_finalize_and_restore(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            bare_origin = tmp / "origin.git"
            work_repo = tmp / "work"
            work_repo.mkdir(parents=True)

            subprocess.run(
                ["git", "init", "--bare", str(bare_origin)],
                check=True,
                capture_output=True,
            )
            subprocess.run(
                ["git", "init", str(work_repo)],
                check=True,
                capture_output=True,
            )
            subprocess.run(
                ["git", "remote", "add", "origin", str(bare_origin)],
                cwd=work_repo,
                check=True,
                capture_output=True,
            )

            live_dir = tmp / "live-out"
            live_dir.mkdir(parents=True)
            status_path = live_dir / "scan-status.json"
            chunk0_path = live_dir / "live-chunk-0.json"
            tail_path = live_dir / "live-tail.json"
            ant_path = tmp / "antenas.json"

            ant_path.write_text(
                json.dumps(
                    {
                        "updatedAt": "2026-11-16T18:12:34Z",
                        "total": 62240,
                        "antenas": [],
                    }
                ),
                encoding="utf-8",
            )
            chunk0_doc = {
                "schemaVersion": 1,
                "scanId": "scan-git-1",
                "seq": 1,
                "chunkIndex": 0,
                "isTail": False,
                "updatedAt": "2026-11-16T18:01:00Z",
                "recordNovedades": True,
                "previousScanAt": "2026-11-15T18:00:00Z",
                "replacesNewAntennas": True,
                "newAntennas": [{"id": "MOV-1", "gid": "2800001"}],
                "bandPatches": [],
                "novedades": [],
            }
            tail_doc = {
                "schemaVersion": 1,
                "scanId": "scan-git-1",
                "seq": 2,
                "chunkIndex": 1,
                "isTail": True,
                "updatedAt": "2026-11-16T18:02:00Z",
                "recordNovedades": True,
                "previousScanAt": "2026-11-15T18:00:00Z",
                "replacesNewAntennas": False,
                "newAntennas": [],
                "bandPatches": [{"id": "MOV-1", "gid": "2800001", "bandas": ["3500 MHz"]}],
                "novedades": [],
            }
            status_doc = fa.build_scan_status_payload(
                state="running",
                scan_id="scan-git-1",
                trigger="schedule",
                record_novedades=True,
                part="1/2",
                phase="frecuencias",
                started_at="2026-11-16T18:00:00Z",
                total_antennas=62240,
                scanned_antennas=31120,
                delta_seq=2,
                chunk_count=1,
                live_new_antennas_count=1,
                live_updated_antennas_count=1,
                live_novedades_count=0,
                requests_per_second=48.5,
            )

            chunk0_path.write_text(json.dumps(chunk0_doc), encoding="utf-8")
            tail_path.write_text(json.dumps(tail_doc), encoding="utf-8")
            status_path.write_text(json.dumps(status_doc), encoding="utf-8")

            blob_cache: dict[str, str] = {}
            ok1 = pss.push_status_to_branch(
                status_path,
                live_dir=live_dir,
                branch="scan-status",
                blob_sha_cache=blob_cache,
                cwd=work_repo,
            )
            self.assertTrue(ok1)
            self.assertIn("live-chunk-0.json", blob_cache)
            cached_sha = blob_cache["live-chunk-0.json"]

            # Segunda publicación reutiliza el SHA en caché de live-chunk-0.json
            tail_doc["seq"] = 3
            tail_path.write_text(json.dumps(tail_doc), encoding="utf-8")
            ok2 = pss.push_status_to_branch(
                status_path,
                live_dir=live_dir,
                branch="scan-status",
                blob_sha_cache=blob_cache,
                cwd=work_repo,
            )
            self.assertTrue(ok2)
            self.assertEqual(blob_cache["live-chunk-0.json"], cached_sha)

            ls_tree = subprocess.run(
                ["git", "ls-tree", "--name-only", "refs/heads/scan-status"],
                cwd=bare_origin,
                check=True,
                capture_output=True,
                text=True,
            )
            self.assertEqual(
                sorted(ls_tree.stdout.strip().splitlines()),
                ["live-chunk-0.json", "live-tail.json", "scan-status.json"],
            )

            # Finalize marca completed y sella completedDatasetUpdatedAt desde antenas.json
            rc_fin = pss.main(
                [
                    "--status-file",
                    str(status_path),
                    "--live-dir",
                    str(live_dir),
                    "--mode",
                    "finalize",
                    "--scan-id",
                    "scan-git-1",
                    "--part",
                    "1/2",
                    "--antenas-file",
                    str(ant_path),
                    "--job-status",
                    "success",
                    "--has-more",
                    "false",
                    "--cwd",
                    str(work_repo),
                ]
            )
            self.assertEqual(rc_fin, 0)

            # Restore con scanId distinto no sobrescribe; con el scanId correcto restaura los 3 archivos
            restore_dir = tmp / "restored-live"
            restored_status = restore_dir / "scan-status.json"
            pss.main(
                [
                    "--status-file",
                    str(restored_status),
                    "--live-dir",
                    str(restore_dir),
                    "--mode",
                    "restore",
                    "--scan-id",
                    "other-scan-id",
                    "--cwd",
                    str(work_repo),
                ]
            )
            self.assertFalse(restored_status.exists())

            rc_res = pss.main(
                [
                    "--status-file",
                    str(restored_status),
                    "--live-dir",
                    str(restore_dir),
                    "--mode",
                    "restore",
                    "--scan-id",
                    "scan-git-1",
                    "--cwd",
                    str(work_repo),
                ]
            )
            self.assertEqual(rc_res, 0)
            self.assertTrue(restored_status.exists())
            self.assertTrue((restore_dir / "live-chunk-0.json").exists())
            self.assertTrue((restore_dir / "live-tail.json").exists())
            res_status_doc = json.loads(restored_status.read_text(encoding="utf-8"))
            self.assertEqual(res_status_doc["state"], "completed")
            self.assertEqual(
                res_status_doc["completedDatasetUpdatedAt"],
                "2026-11-16T18:12:34Z",
            )
            self.assertEqual(res_status_doc["deltaSeq"], 3)

    def test_permanent_novedades_accumulate_across_multiple_scans_without_replacing(
        self,
    ) -> None:
        # Verificar que el modo por defecto en CLI es 'append' (permanente)
        default_args = fa.parse_args([])
        self.assertEqual(default_args.novedades_mode, "append")

        class _FakeResp:
            def __init__(self, body: bytes) -> None:
                self._body = body

            def read(self) -> bytes:
                return self._body

            def __enter__(self) -> "_FakeResp":
                return self

            def __exit__(self, *_: object) -> None:
                return None

        mov_base_feat = {
            "type": "Feature",
            "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800006",
            "geometry": {"type": "Point", "coordinates": [-3.700000, 40.415000]},
            "properties": {
                "Gis_ID": "2800006",
                "Gis_Latitud": "40.415000",
                "Gis_Longitud": "-3.700000",
                "Gis_Codigo": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800006",
                "Dirección": "CL MAYOR, 1. MADRID, MADRID",
            },
        }
        ant_a_feat = {
            "type": "Feature",
            "id": "DS MOBILE NETWORKS, S.L. - 0800777",
            "geometry": {"type": "Point", "coordinates": [2.170000, 41.385000]},
            "properties": {
                "Gis_ID": "0800777",
                "Gis_Latitud": "41.385000",
                "Gis_Longitud": "2.170000",
                "Gis_Codigo": "DS MOBILE NETWORKS, S.L. - 0800777",
                "Dirección": "PS DE GRÀCIA, 10. BARCELONA, BARCELONA",
            },
        }
        ant_b_feat = {
            "type": "Feature",
            "id": "ORANGE ESPAGNE, S.A.U. - 2800888",
            "geometry": {"type": "Point", "coordinates": [-3.705000, 40.420000]},
            "properties": {
                "Gis_ID": "2800888",
                "Gis_Latitud": "40.420000",
                "Gis_Longitud": "-3.705000",
                "Gis_Codigo": "ORANGE ESPAGNE, S.A.U. - 2800888",
                "Dirección": "CL GRAN VIA, 42. MADRID, MADRID",
            },
        }

        def make_urlopen(
            *,
            include_ant_a: bool,
            include_ant_b: bool,
            mov_has_3500: bool,
            ant_a_has_700: bool,
        ):
            def _urlopen(req: object, timeout: float = 30.0) -> _FakeResp:
                url = getattr(req, "full_url", str(req))
                if "infoantenasGeoJSON.do" in url:
                    if "-3.715000" in url:
                        madrid_feats = [mov_base_feat]
                        if include_ant_b:
                            madrid_feats.append(ant_b_feat)
                        payload = {
                            "type": "FeatureCollection",
                            "features": madrid_feats,
                        }
                    else:
                        bcn_feats = [ant_a_feat] if include_ant_a else []
                        payload = {"type": "FeatureCollection", "features": bcn_feats}
                    return _FakeResp(
                        json.dumps(payload, ensure_ascii=False).encode("iso-8859-1")
                    )

                if "emplazamiento=2800006" in url:
                    extra_3500 = (
                        "<tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M M -2205199</td><td>3460.00 - 3600.00</td></tr>"
                        if mov_has_3500
                        else ""
                    )
                    html = f"""
                        <h2>CARACTERISTICAS TÉCNICAS</h2>
                        <table>
                            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                            <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M M -2200490</td><td>935.10 - 949.90</td></tr>
                            {extra_3500}
                        </table>
                    """
                    return _FakeResp(html.encode("iso-8859-1"))

                if "emplazamiento=0800777" in url:
                    extra_700 = (
                        "<tr><td>DS MOBILE NETWORKS, S.L.</td><td>D-700</td><td>758.00 - 768.00</td></tr>"
                        if ant_a_has_700
                        else ""
                    )
                    html_a = f"""
                        <h2>CARACTERISTICAS TÉCNICAS</h2>
                        <table>
                            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                            <tr><td>DS MOBILE NETWORKS, S.L.</td><td>M M -2602235</td><td>1845.10 - 1855.10</td></tr>
                            {extra_700}
                        </table>
                    """
                    return _FakeResp(html_a.encode("iso-8859-1"))

                html_b = """
                    <h2>CARACTERISTICAS TÉCNICAS</h2>
                    <table>
                        <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                        <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>OR-800</td><td>832.00 - 842.00</td></tr>
                    </table>
                """
                return _FakeResp(html_b.encode("iso-8859-1"))

            return _urlopen

        def make_clock_iso(base_dt: datetime):
            counter = 0

            def _next_iso(_now_fn: object = None) -> str:
                nonlocal counter
                counter += 1
                return (base_dt + timedelta(seconds=counter)).strftime(
                    "%Y-%m-%dT%H:%M:%SZ"
                )

            return _next_iso

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            ant_path = tmp / "antenas.json"
            nov_path = tmp / "novedades.json"

            # Día 0: Línea base inicial con Movistar 2800006 (900 MHz)
            with (
                mock.patch(
                    "urllib.request.urlopen",
                    side_effect=make_urlopen(
                        include_ant_a=False,
                        include_ant_b=False,
                        mov_has_3500=False,
                        ant_a_has_700=False,
                    ),
                ),
                mock.patch.object(
                    fa,
                    "_utc_now_iso",
                    side_effect=make_clock_iso(
                        datetime(2026, 11, 16, 17, 0, 0, tzinfo=timezone.utc)
                    ),
                ),
                mock.patch("time.sleep", return_value=None),
            ):
                rc0 = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--delay",
                        "0.0",
                        "--workers",
                        "1",
                        "--census-workers",
                        "1",
                        "--fetch-bands",
                        "--rescan-since",
                        "2026-11-16T17:00:00Z",
                        "--novedades-output",
                        str(nov_path),
                        "--novedades-mode",
                        "reset",
                        "--skip-novedades",
                        "--scan-id",
                        "baseline-day-0",
                    ]
                )
            self.assertEqual(rc0, 0)

            # Escaneo 1 (scan-day-1, modo por defecto 'append'):
            # Descubre Antena A (0800777) + su frecuencia (1845.10 - 1855.10 MHz) +
            # 1 frecuencia nueva en antena existente 2800006 (3460.00 - 3600.00 MHz) -> total == 3
            with (
                mock.patch(
                    "urllib.request.urlopen",
                    side_effect=make_urlopen(
                        include_ant_a=True,
                        include_ant_b=False,
                        mov_has_3500=True,
                        ant_a_has_700=False,
                    ),
                ),
                mock.patch.object(
                    fa,
                    "_utc_now_iso",
                    side_effect=make_clock_iso(
                        datetime(2026, 11, 17, 17, 0, 0, tzinfo=timezone.utc)
                    ),
                ),
                mock.patch("time.sleep", return_value=None),
            ):
                rc1 = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--preserve-from",
                        str(ant_path),
                        "--delay",
                        "0.0",
                        "--workers",
                        "1",
                        "--census-workers",
                        "1",
                        "--fetch-bands",
                        "--rescan-since",
                        "2026-11-17T17:00:00Z",
                        "--novedades-output",
                        str(nov_path),
                        "--scan-id",
                        "scan-day-1",
                    ]
                )
            self.assertEqual(rc1, 0)
            nov_day1 = json.loads(nov_path.read_text(encoding="utf-8"))
            self.assertFalse(nov_day1["isBaselineScan"])
            self.assertEqual(nov_day1["scanId"], "scan-day-1")
            self.assertEqual(nov_day1["total"], 3)
            self.assertEqual(nov_day1["antenasNuevas"], 1)
            self.assertEqual(nov_day1["frecuenciasNuevas"], 2)
            self.assertEqual(
                [
                    (n["tipo"], n["codigo"], n["frecuencia"], n.get("scanId"))
                    for n in nov_day1["novedades"]
                ],
                [
                    ("antena", "0800777", "", "scan-day-1"),
                    ("frecuencia", "0800777", "1845.10 - 1855.10 MHz", "scan-day-1"),
                    ("frecuencia", "2800006", "3460.00 - 3600.00 MHz", "scan-day-1"),
                ],
            )
            day1_snapshot = [
                (n["id"], n["scannedAt"], n["fecha"], n.get("scanId"))
                for n in nov_day1["novedades"]
            ]
            for n in nov_day1["novedades"]:
                self.assertTrue(
                    str(n["scannedAt"]).startswith("2026-11-17T17:00:"),
                    f"scannedAt inesperado en scan-day-1: {n}",
                )

            # Escaneo 2 (scan-day-2, modo por defecto 'append'):
            # Re-escanea todo pero encuentra 0 cambios nuevos -> conserva intactas las 3 novedades
            # de scan-day-1 con sus fechas/horas originales y sin re-emitir falsamente Antena A
            with (
                mock.patch(
                    "urllib.request.urlopen",
                    side_effect=make_urlopen(
                        include_ant_a=True,
                        include_ant_b=False,
                        mov_has_3500=True,
                        ant_a_has_700=False,
                    ),
                ),
                mock.patch.object(
                    fa,
                    "_utc_now_iso",
                    side_effect=make_clock_iso(
                        datetime(2026, 11, 18, 17, 0, 0, tzinfo=timezone.utc)
                    ),
                ),
                mock.patch("time.sleep", return_value=None),
            ):
                rc2 = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--preserve-from",
                        str(ant_path),
                        "--delay",
                        "0.0",
                        "--workers",
                        "1",
                        "--census-workers",
                        "1",
                        "--fetch-bands",
                        "--rescan-since",
                        "2026-11-18T17:00:00Z",
                        "--novedades-output",
                        str(nov_path),
                        "--scan-id",
                        "scan-day-2",
                    ]
                )
            self.assertEqual(rc2, 0)
            nov_day2 = json.loads(nov_path.read_text(encoding="utf-8"))
            self.assertFalse(nov_day2["isBaselineScan"])
            # Con Q4 (omisión en 0 cambios), novedades.json no se reescribe si no hubo ítems nuevos
            self.assertEqual(nov_day2["scanId"], "scan-day-1")
            self.assertEqual(nov_day2["total"], 3)
            self.assertEqual(nov_day2["antenasNuevas"], 1)
            self.assertEqual(nov_day2["frecuenciasNuevas"], 2)
            self.assertEqual(
                [
                    (n["id"], n["scannedAt"], n["fecha"], n.get("scanId"))
                    for n in nov_day2["novedades"]
                ],
                day1_snapshot,
            )

            # Escaneo intermedio con --skip-novedades en modo 'append' (por defecto):
            # NO debe borrar ni pisar las novedades permanentes ya guardadas en novedades.json
            with (
                mock.patch(
                    "urllib.request.urlopen",
                    side_effect=make_urlopen(
                        include_ant_a=True,
                        include_ant_b=False,
                        mov_has_3500=True,
                        ant_a_has_700=False,
                    ),
                ),
                mock.patch.object(
                    fa,
                    "_utc_now_iso",
                    side_effect=make_clock_iso(
                        datetime(2026, 11, 18, 20, 0, 0, tzinfo=timezone.utc)
                    ),
                ),
                mock.patch("time.sleep", return_value=None),
            ):
                rc_skip_append = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--preserve-from",
                        str(ant_path),
                        "--delay",
                        "0.0",
                        "--workers",
                        "1",
                        "--census-workers",
                        "1",
                        "--fetch-bands",
                        "--rescan-since",
                        "2026-11-18T20:00:00Z",
                        "--novedades-output",
                        str(nov_path),
                        "--skip-novedades",
                        "--scan-id",
                        "scan-skip-append",
                    ]
                )
            self.assertEqual(rc_skip_append, 0)
            nov_after_skip = json.loads(nov_path.read_text(encoding="utf-8"))
            self.assertFalse(nov_after_skip["isBaselineScan"])
            self.assertEqual(nov_after_skip["total"], 3)
            self.assertEqual(
                [
                    (n["id"], n["scannedAt"], n["fecha"], n.get("scanId"))
                    for n in nov_after_skip["novedades"]
                ],
                day1_snapshot,
            )

            # Escaneo 3 (scan-day-3, modo por defecto 'append'):
            # Descubre Antena B (2800888) + su frecuencia (832.00 - 842.00 MHz) +
            # 1 frecuencia nueva (758.00 - 768.00 MHz) en 0800777 (que ya era antena existente).
            # Resultado: total == 6, bloque agrupado de Escaneo 3 arriba seguido del bloque
            # agrupado intacto de Escaneo 1 debajo (sin mezclar la ampliación de 0800777 en el bloque antiguo).
            with (
                mock.patch(
                    "urllib.request.urlopen",
                    side_effect=make_urlopen(
                        include_ant_a=True,
                        include_ant_b=True,
                        mov_has_3500=True,
                        ant_a_has_700=True,
                    ),
                ),
                mock.patch.object(
                    fa,
                    "_utc_now_iso",
                    side_effect=make_clock_iso(
                        datetime(2026, 11, 19, 17, 0, 0, tzinfo=timezone.utc)
                    ),
                ),
                mock.patch("time.sleep", return_value=None),
            ):
                rc3 = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--preserve-from",
                        str(ant_path),
                        "--delay",
                        "0.0",
                        "--workers",
                        "1",
                        "--census-workers",
                        "1",
                        "--fetch-bands",
                        "--rescan-since",
                        "2026-11-19T17:00:00Z",
                        "--novedades-output",
                        str(nov_path),
                        "--scan-id",
                        "scan-day-3",
                    ]
                )
            self.assertEqual(rc3, 0)
            nov_day3 = json.loads(nov_path.read_text(encoding="utf-8"))
            self.assertFalse(nov_day3["isBaselineScan"])
            self.assertEqual(nov_day3["scanId"], "scan-day-3")
            self.assertEqual(nov_day3["total"], 6)
            self.assertEqual(nov_day3["antenasNuevas"], 2)
            self.assertEqual(nov_day3["frecuenciasNuevas"], 4)
            self.assertEqual(
                [
                    (n["tipo"], n["codigo"], n["frecuencia"], n.get("scanId"))
                    for n in nov_day3["novedades"]
                ],
                [
                    # Lote Escaneo 3 arriba (Antena B -> Freq B -> Freq en antena existente)
                    ("antena", "2800888", "", "scan-day-3"),
                    ("frecuencia", "2800888", "832.00 - 842.00 MHz", "scan-day-3"),
                    ("frecuencia", "0800777", "758.00 - 768.00 MHz", "scan-day-3"),
                    # Lote Escaneo 1 preservado íntegro debajo (Antena A -> Freq A -> Freq existente)
                    ("antena", "0800777", "", "scan-day-1"),
                    ("frecuencia", "0800777", "1845.10 - 1855.10 MHz", "scan-day-1"),
                    ("frecuencia", "2800006", "3460.00 - 3600.00 MHz", "scan-day-1"),
                ],
            )
            self.assertEqual(
                [
                    (n["id"], n["scannedAt"], n["fecha"], n.get("scanId"))
                    for n in nov_day3["novedades"][3:]
                ],
                day1_snapshot,
            )
            for n in nov_day3["novedades"][:3]:
                self.assertTrue(
                    str(n["scannedAt"]).startswith("2026-11-19T17:00:"),
                    f"scannedAt inesperado en scan-day-3: {n}",
                )

            # Fusión sin pérdidas entre archivos (merge_novedades_files / --merge-novedades-from)
            # simulando rebase concurrente en GitHub Actions
            remote_nov_path = tmp / "remote_main_novedades.json"
            backup_nov_path = tmp / "backup_scan_novedades.json"
            backup_nov_path.write_text(
                json.dumps(nov_day3, ensure_ascii=False), encoding="utf-8"
            )
            concurrent_remote_doc = fa.build_novedades_dataset(
                [
                    *nov_day1["novedades"],
                    {
                        "id": "freq:CONCURRENT-41:M9:2620.00 - 2640.00",
                        "tipo": "frecuencia",
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "codigo": "4100999",
                        "antennaId": "CONCURRENT-41",
                        "codigoBanda": "M9",
                        "frecuencia": "2620.00 - 2640.00 MHz",
                        "ubicacion": "SEVILLA",
                        "prov": "SEVILLA",
                        "scannedAt": "2026-11-18T18:30:00Z",
                        "fecha": "18/11/2026 19:30:00",
                    },
                ],
                scan_id="scan-day-2-concurrent",
                previous_scan_at="2026-11-17T17:05:00Z",
                updated_at="2026-11-18T18:35:00Z",
                is_baseline_scan=False,
            )
            fa.write_novedades_dataset(concurrent_remote_doc, remote_nov_path)

            rc_merge = fa.main(
                [
                    "--merge-novedades-from",
                    str(backup_nov_path),
                    "--novedades-output",
                    str(remote_nov_path),
                ]
            )
            self.assertEqual(rc_merge, 0)
            merged_doc = json.loads(remote_nov_path.read_text(encoding="utf-8"))
            self.assertEqual(merged_doc["scanId"], "scan-day-3")
            self.assertFalse(merged_doc["isBaselineScan"])
            self.assertEqual(merged_doc["total"], 7)
            self.assertEqual(merged_doc["antenasNuevas"], 2)
            self.assertEqual(merged_doc["frecuenciasNuevas"], 5)
            self.assertEqual(
                [
                    (n["tipo"], n["codigo"], n.get("scanId"))
                    for n in merged_doc["novedades"]
                ],
                [
                    ("antena", "2800888", "scan-day-3"),
                    ("frecuencia", "2800888", "scan-day-3"),
                    ("frecuencia", "0800777", "scan-day-3"),
                    ("frecuencia", "4100999", "scan-day-2-concurrent"),
                    ("antena", "0800777", "scan-day-1"),
                    ("frecuencia", "0800777", "scan-day-1"),
                    ("frecuencia", "2800006", "scan-day-1"),
                ],
            )
            self.assertEqual(
                [
                    (n["id"], n["scannedAt"], n["fecha"], n.get("scanId"))
                    for n in merged_doc["novedades"][4:]
                ],
                day1_snapshot,
            )

    def test_fuse_xfera_into_orange_same_gid_colocated_standalone_and_native_guard(
        self,
    ) -> None:
        # 1) Mismo GID exacto (ANDR9085A): Orange + Xfera se unifican en 1 registro Orange
        #    combinando bandas, frecuencias y las 8 concesiones sin mergedGids redundante.
        andr_orange = {
            "id": "ORANGE ESPAGNE, S.A.U. - ANDR9085A",
            "gid": "ANDR9085A",
            "op": "orange",
            "opRaw": "ORANGE ESPAGNE, S.A.U.",
            "lat": 36.972167,
            "lon": -2.955278,
            "dir": "VP POLÍGONO 2 PARCELA 240, S/N",
            "mun": "ALCOLEA",
            "prov": "ALMERÍA",
            "bandas": ["800 MHz", "900 MHz", "1800 MHz", "2100 MHz"],
            "frecuencias": [
                "832.00 - 842.00",
                "925.10 - 935.10",
                "1855.10 - 1879.90",
                "2120.00 - 2140.00",
            ],
            "concesiones": [
                {"ref": "ALAL-1603890", "freq": "832.00 - 842.00"},
                {"ref": "ALAL-2400087", "freq": "925.10 - 935.10"},
                {"ref": "ALAL-2400089", "freq": "925.10 - 935.10"},
                {"ref": "ALAL-2200033", "freq": "1855.10 - 1879.90"},
                {"ref": "ALAL-2200035", "freq": "2120.00 - 2140.00"},
            ],
            "bandsScannedAt": "2026-11-17T07:53:00Z",
        }
        andr_xfera = {
            "id": "XFERA MÓVILES, S.A.U. - ANDR9085A",
            "gid": "ANDR9085A",
            "op": "masmovil",
            "opRaw": "XFERA MÓVILES, S.A.U.",
            "lat": 36.972167,
            "lon": -2.955278,
            "dir": "VP POLÍGONO 2 PARCELA 240, S/N",
            "mun": "ALCOLEA",
            "prov": "ALMERÍA",
            "bandas": ["700 MHz", "1800 MHz", "3500 MHz"],
            "frecuencias": [
                "758.00 - 768.00",
                "1855.10 - 1879.90",
                "3600.00 - 3700.00",
            ],
            "concesiones": [
                {"ref": "ALAL-2500474", "freq": "758.00 - 768.00"},
                {"ref": "ALAL-2500468", "freq": "1855.10 - 1879.90"},
                {"ref": "ALAL-2500471", "freq": "3600.00 - 3700.00"},
            ],
            "bandsScannedAt": "2026-11-17T07:52:12Z",
        }

        # 2) Co-ubicación < 30 m con GID distinto (EXTR6353A aparece incluso antes que EXTR6353E):
        #    ORANGE ESPAGNE debe ganar como registro canónico y poblar mergedGids=["EXTR6353E", "EXTR6353A"].
        extr_xfera_0m = {
            "id": "XFERA MÓVILES, S.A.U. - EXTR6353A",
            "gid": "EXTR6353A",
            "op": "masmovil",
            "opRaw": "XFERA MÓVILES, S.A.U.",
            "lat": 39.650528,
            "lon": -7.495919,
            "dir": "CL CASARES, 7",
            "mun": "CEDILLO",
            "prov": "CÁCERES",
            "bandas": ["700 MHz", "1800 MHz", "3500 MHz"],
            "frecuencias": [
                "758.00 - 768.00",
                "1855.10 - 1879.90",
                "3600.00 - 3700.00",
            ],
            "concesiones": [
                {"ref": "CCCC-2501106", "freq": "758.00 - 768.00"},
                {"ref": "CCCC-2501102", "freq": "1855.10 - 1879.90"},
                {"ref": "CCCC-2501104", "freq": "3600.00 - 3700.00"},
            ],
            "bandsScannedAt": "2026-11-17T07:45:14Z",
        }
        extr_orange_0m = {
            "id": "ORANGE ESPAGNE, S.A.U. - EXTR6353E",
            "gid": "EXTR6353E",
            "op": "orange",
            "opRaw": "ORANGE ESPAGNE, S.A.U.",
            "lat": 39.650528,
            "lon": -7.495919,
            "dir": "",
            "mun": "CEDILLO",
            "prov": "SIN PROVINCIA",
            "bandas": ["800 MHz", "900 MHz", "2100 MHz"],
            "frecuencias": [
                "832.00 - 842.00",
                "925.10 - 935.10",
                "2120.00 - 2140.00",
            ],
            "concesiones": [
                {"ref": "CCCC-2501118", "freq": "832.00 - 842.00"},
                {"ref": "CCCC-2501116", "freq": "925.10 - 935.10"},
                {"ref": "CCCC-2501117", "freq": "925.10 - 935.10"},
                {"ref": "CCCC-2501120", "freq": "2120.00 - 2140.00"},
            ],
            "bandsScannedAt": "2026-11-17T07:46:00Z",
        }

        # 3) Guardia crítica (18–30 m): dos estaciones nativas ORANGE ESPAGNE con GID distinto a ~22.2 m
        #    (>= 18 m y < 30 m) JAMÁS deben fusionarse entre sí mediante una estación Xfera en medio (~10 m y ~12.2 m).
        base_lat, base_lon = 40.420000, -3.700000
        lat_10m = 40.420090   # ~10.0 m respecto a base_lat
        lat_22m = 40.420200   # ~22.2 m respecto a base_lat (~12.2 m respecto a lat_10m)
        self.assertGreaterEqual(fa.haversine_m(base_lat, base_lon, lat_22m, base_lon), 18.0)
        self.assertLess(fa.haversine_m(base_lat, base_lon, lat_22m, base_lon), 30.0)
        ora_native_a = {
            "id": "ORANGE ESPAGNE, S.A.U. - MADR1001A",
            "gid": "MADR1001A",
            "op": "orange",
            "opRaw": "ORANGE ESPAGNE, S.A.U.",
            "lat": base_lat,
            "lon": base_lon,
            "dir": "CL ALCALÁ, 10",
            "mun": "MADRID",
            "prov": "MADRID",
            "bandas": ["800 MHz"],
            "frecuencias": ["832.00 - 842.00"],
            "concesiones": [{"ref": "M-1001", "freq": "832.00 - 842.00"}],
            "bandsScannedAt": "2026-11-17T07:00:00Z",
        }
        ora_native_b = {
            "id": "ORANGE ESPAGNE, S.A.U. - MADR1002B",
            "gid": "MADR1002B",
            "op": "orange",
            "opRaw": "ORANGE ESPAGNE, S.A.U.",
            "lat": lat_22m,
            "lon": base_lon,
            "dir": "CL ALCALÁ, 12",
            "mun": "MADRID",
            "prov": "MADRID",
            "bandas": ["2600 MHz"],
            "frecuencias": ["2620.00 - 2640.00"],
            "concesiones": [{"ref": "M-1002", "freq": "2620.00 - 2640.00"}],
            "bandsScannedAt": "2026-11-17T07:00:00Z",
        }
        xfera_between = {
            "id": "XFERA MÓVILES, S.A.U. - TRMADR99",
            "gid": "TRMADR99",
            "op": "orange",
            "opRaw": "XFERA MÓVILES, S.A.U.",
            "lat": lat_10m,
            "lon": base_lon,
            "dir": "CL ALCALÁ, 10",
            "mun": "MADRID",
            "prov": "MADRID",
            "bandas": ["3500 MHz"],
            "frecuencias": ["3600.00 - 3700.00"],
            "concesiones": [{"ref": "M-9999", "freq": "3600.00 - 3700.00"}],
            "bandsScannedAt": "2026-11-17T07:00:00Z",
        }

        # 4) Estación independiente de Xfera a >= 30 m (~150 m) conservada con op == "orange".
        lat_150m = 40.421350  # ~150.1 m respecto a base_lat
        self.assertGreater(fa.haversine_m(lat_22m, base_lon, lat_150m, base_lon), 120.0)
        xfera_standalone = {
            "id": "XFERA MÓVILES, S.A.U. - EXTR6566A",
            "gid": "EXTR6566A",
            "op": "masmovil",
            "opRaw": "XFERA MÓVILES, S.A.U.",
            "lat": lat_150m,
            "lon": base_lon,
            "dir": "CL LAS HABAZAS, 2(A)",
            "mun": "MALPARTIDA DE PLASENCIA",
            "prov": "CÁCERES",
            "bandas": ["700 MHz", "1800 MHz", "3500 MHz"],
            "frecuencias": [
                "758.00 - 768.00",
                "1855.10 - 1879.90",
                "3600.00 - 3700.00",
            ],
            "concesiones": [
                {"ref": "CCCC-2501268", "freq": "758.00 - 768.00"},
                {"ref": "CCCC-2501266", "freq": "1855.10 - 1879.90"},
                {"ref": "CCCC-2501267", "freq": "3600.00 - 3700.00"},
            ],
            "bandsScannedAt": "2026-11-17T07:45:15Z",
        }

        dataset = fa.build_dataset(
            [
                andr_xfera,
                andr_orange,
                extr_xfera_0m,
                extr_orange_0m,
                ora_native_a,
                ora_native_b,
                xfera_between,
                xfera_standalone,
            ],
            crawl_stats={"requestsCount": 1, "durationSeconds": 0.1},
        )
        self.assertNotIn("masmovil", dataset["operators"])
        self.assertEqual(
            list(dataset["operators"].keys()),
            ["movistar", "orange", "vodafone", "digi", "otros"],
        )
        # De 8 registros de entrada -> 5 estaciones únicas de Orange:
        # ANDR9085A (1), EXTR6353E+EXTR6353A (1), MADR1001A+TRMADR99 (1), MADR1002B (1), EXTR6566A (1)
        self.assertEqual(dataset["total"], 5)
        self.assertEqual(dataset["operators"]["orange"]["count"], 5)
        self.assertTrue(all(a["op"] == "orange" for a in dataset["antenas"]))

        by_id = {a["id"]: a for a in dataset["antenas"]}
        self.assertIn("ORANGE ESPAGNE, S.A.U. - ANDR9085A", by_id)
        self.assertNotIn("XFERA MÓVILES, S.A.U. - ANDR9085A", by_id)
        andr_merged = by_id["ORANGE ESPAGNE, S.A.U. - ANDR9085A"]
        self.assertNotIn("mergedGids", andr_merged)
        self.assertEqual(
            andr_merged["bandas"],
            ["700 MHz", "800 MHz", "900 MHz", "1800 MHz", "2100 MHz", "3500 MHz"],
        )
        self.assertEqual(len(andr_merged["concesiones"]), 8)
        self.assertEqual(andr_merged["bandsScannedAt"], "2026-11-17T07:52:12Z")

        extr_merged = by_id["ORANGE ESPAGNE, S.A.U. - EXTR6353E"]
        self.assertEqual(extr_merged["mergedGids"], ["EXTR6353E", "EXTR6353A"])
        self.assertEqual(extr_merged["dir"], "CL CASARES, 7")
        self.assertEqual(extr_merged["prov"], "CÁCERES")
        self.assertEqual(
            extr_merged["bandas"],
            ["700 MHz", "800 MHz", "900 MHz", "1800 MHz", "2100 MHz", "3500 MHz"],
        )
        self.assertEqual(len(extr_merged["concesiones"]), 7)

        # Ambas nativas de Madrid siguen separadas; Xfera intermedia (~4 m vs ~6 m) se une a MADR1001A
        madr_a = by_id["ORANGE ESPAGNE, S.A.U. - MADR1001A"]
        madr_b = by_id["ORANGE ESPAGNE, S.A.U. - MADR1002B"]
        self.assertEqual(madr_a["mergedGids"], ["MADR1001A", "TRMADR99"])
        self.assertEqual(madr_a["bandas"], ["800 MHz", "3500 MHz"])
        self.assertNotIn("mergedGids", madr_b)
        self.assertEqual(madr_b["bandas"], ["2600 MHz"])

        # Estación independiente Xfera a >= 30 m conservada en Orange con su espectro íntegro
        standalone_out = by_id["XFERA MÓVILES, S.A.U. - EXTR6566A"]
        self.assertEqual(standalone_out["op"], "orange")
        self.assertEqual(standalone_out["bandas"], ["700 MHz", "1800 MHz", "3500 MHz"])
        self.assertEqual(len(standalone_out["concesiones"]), 3)

        # Verificar además que parse_detalle_estacion_html + _extract_record_concessions_for_gid
        # unifican concesiones de ORANGE ESPAGNE y XFERA MÓVILES bajo la misma estación Orange.
        sample_html = """
        <h2>CARACTERISTICAS TÉCNICAS</h2>
        <table>
          <tr><th>Operador</th><th>Referencia</th><th>Banda asignada (MHz)</th></tr>
          <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>ALAL-1603890</td><td>832.00 - 842.00</td></tr>
          <tr><td>XFERA MÓVILES, S.A.U.</td><td>ALAL-2500471</td><td>3600.00 - 3700.00</td></tr>
          <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>ALAL-0000001</td><td>768.00 - 778.00</td></tr>
        </table>
        """
        entries = fa.parse_detalle_estacion_html(sample_html)
        ora_concs = fa._extract_record_concessions_for_gid(
            andr_merged, entries, [andr_merged]
        )
        self.assertEqual(
            [c["referencia"] for c in ora_concs],
            ["ALAL-1603890", "ALAL-2500471"],
        )

        # Verificar normalización de legado "masmovil" en load_novedades_dataset
        with tempfile.TemporaryDirectory() as tmpdir:
            nov_file = Path(tmpdir) / "novedades.json"
            nov_file.write_text(
                json.dumps(
                    {
                        "updatedAt": "2026-11-17T08:00:00Z",
                        "novedades": [
                            {
                                "id": "ant:XFERA MÓVILES, S.A.U. - EXTR6566A",
                                "tipo": "antena",
                                "op": "masmovil",
                                "opRaw": "XFERA MÓVILES, S.A.U.",
                                "codigo": "EXTR6566A",
                                "antennaId": "XFERA MÓVILES, S.A.U. - EXTR6566A",
                                "codigoBanda": "",
                                "frecuencia": "",
                                "ubicacion": "MALPARTIDA DE PLASENCIA",
                                "prov": "CÁCERES",
                                "scannedAt": "2026-11-17T08:00:00Z",
                                "fecha": "17/11/2026 09:00",
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )
            loaded_nov = fa.load_novedades_dataset(nov_file)
            assert loaded_nov is not None
            self.assertEqual(loaded_nov["novedades"][0]["op"], "orange")

    def test_retevision_movil_consolidated_into_orange_fusion_and_diff_migration(
        self,
    ) -> None:
        self.assertEqual(fa.classify_operator("RETEVISION MOVIL SA"), "orange")
        self.assertEqual(fa.classify_operator("RETEVISIÓN MÓVIL, S.A."), "orange")
        self.assertEqual(fa.classify_operator("RETEVISION I, S.A.U."), "otros")
        self.assertTrue(fa.is_xfera_entity("RETEVISION MOVIL SA"))
        self.assertTrue(fa.is_xfera_entity("RETEVISIÓN MÓVIL, S.A."))
        self.assertFalse(fa.is_xfera_entity("RETEVISION I, S.A.U."))

        ora_same_gid = {
            "id": "ORANGE ESPAGNE, S.A.U. - ANDR0133B",
            "gid": "ANDR0133B",
            "op": "orange",
            "opRaw": "ORANGE ESPAGNE, S.A.U.",
            "lat": 37.376525,
            "lon": -5.959969,
            "dir": "RD TAMARGUILLO, 1",
            "mun": "SEVILLA",
            "prov": "SEVILLA",
            "bandas": ["700 MHz", "800 MHz"],
            "frecuencias": ["758.00 - 768.00", "832.00 - 842.00"],
            "concesiones": [
                {"ref": "SESE-2200872", "freq": "758.00 - 768.00"},
                {"ref": "SESE-2000953", "freq": "832.00 - 842.00"},
            ],
            "bandsScannedAt": "2026-12-19T23:00:00Z",
        }
        rete_same_gid = {
            "id": "RETEVISION MOVIL SA - ANDR0133B",
            "gid": "ANDR0133B",
            "op": "otros",
            "opRaw": "RETEVISION MOVIL SA",
            "lat": 37.376525,
            "lon": -5.959969,
            "dir": "RD TAMARGUILLO, 1",
            "mun": "SEVILLA",
            "prov": "SEVILLA",
            "bandas": ["2100 MHz"],
            "frecuencias": ["2125.00 - 2140.00"],
            "concesiones": [{"ref": "SESE-0431415", "freq": "2125.00 - 2140.00"}],
            "bandsScannedAt": "2026-12-19T23:00:00Z",
        }
        ora_nearby = {
            "id": "ORANGE ESPAGNE, S.A.U. - ARAR0900A",
            "gid": "ARAR0900A",
            "op": "orange",
            "opRaw": "ORANGE ESPAGNE, S.A.U.",
            "lat": 41.650000,
            "lon": -0.880000,
            "dir": "CL MAYOR, 10",
            "mun": "ZARAGOZA",
            "prov": "ZARAGOZA",
            "bandas": ["1800 MHz"],
            "frecuencias": ["1855.10 - 1879.90"],
            "concesiones": [{"ref": "Z Z -1400100", "freq": "1855.10 - 1879.90"}],
            "bandsScannedAt": "2026-12-19T23:00:00Z",
        }
        rete_nearby = {
            "id": "RETEVISIÓN MÓVIL, S.A. - ARAR0900R",
            "gid": "ARAR0900R",
            "op": "otros",
            "opRaw": "RETEVISIÓN MÓVIL, S.A.",
            "lat": 41.650180,  # ~20 m (< 30 m)
            "lon": -0.880000,
            "dir": "CL MAYOR, 10",
            "mun": "ZARAGOZA",
            "prov": "ZARAGOZA",
            "bandas": ["2100 MHz"],
            "frecuencias": ["2125.00 - 2140.00"],
            "concesiones": [{"ref": "Z Z -0430900", "freq": "2125.00 - 2140.00"}],
            "bandsScannedAt": "2026-12-19T23:00:00Z",
        }
        rete_standalone = {
            "id": "RETEVISION MOVIL SA - ARAR0632A",
            "gid": "ARAR0632A",
            "op": "otros",
            "opRaw": "RETEVISION MOVIL SA",
            "lat": 41.125306,
            "lon": -0.920319,
            "dir": "VP POLIGONO 17 PARCELA 64, S/N",
            "mun": "MOYUELA",
            "prov": "ZARAGOZA",
            "bandas": ["1800 MHz"],
            "frecuencias": ["1859.90 - 1879.90"],
            "concesiones": [{"ref": "Z Z -0430342", "freq": "1859.90 - 1879.90"}],
            "bandsScannedAt": "2026-12-19T23:00:00Z",
        }
        cellnex_retevision_i = {
            "id": "RETEVISION I, S.A.U. - CELL001",
            "gid": "CELL001",
            "op": "otros",
            "opRaw": "RETEVISION I, S.A.U.",
            "lat": 41.650000,
            "lon": -0.880000,
            "dir": "CL MAYOR, 10",
            "mun": "ZARAGOZA",
            "prov": "ZARAGOZA",
            "bandas": ["2600 MHz"],
            "frecuencias": ["2595.00 - 2605.00"],
            "concesiones": [{"ref": "Z Z -1800001", "freq": "2595.00 - 2605.00"}],
            "bandsScannedAt": "2026-12-19T23:00:00Z",
        }

        raw_records = [
            ora_same_gid,
            rete_same_gid,
            ora_nearby,
            rete_nearby,
            rete_standalone,
            cellnex_retevision_i,
        ]
        self.assertTrue(fa._needs_xfera_fusion([rete_standalone]))
        self.assertTrue(fa._needs_xfera_fusion(raw_records))

        ds = fa.build_dataset(
            raw_records,
            crawl_stats={"requestsCount": 1, "durationSeconds": 0.1},
            updated_at="2026-12-19T23:38:40Z",
        )
        # 6 iniciales - 2 fusionadas (mismo GID + <30 m) = 4 (3 orange + 1 otros)
        self.assertEqual(ds["total"], 4)
        self.assertEqual(ds["operators"]["orange"]["count"], 3)
        self.assertEqual(ds["operators"]["otros"]["count"], 1)
        self.assertIn("RETEVISION MOVIL SA", ds["operators"]["orange"]["legalEntities"])
        self.assertEqual(ds["operators"]["otros"]["legalEntities"], ["RETEVISION I, S.A.U."])

        by_id = {a["id"]: a for a in ds["antenas"]}
        merged_same = by_id["ORANGE ESPAGNE, S.A.U. - ANDR0133B"]
        self.assertNotIn("mergedGids", merged_same)
        self.assertEqual(merged_same["opRaw"], "ORANGE ESPAGNE, S.A.U.")
        self.assertEqual(merged_same["bandas"], ["700 MHz", "800 MHz", "2100 MHz"])
        self.assertEqual(
            [c["ref"] for c in merged_same["concesiones"]],
            ["SESE-2200872", "SESE-2000953", "SESE-0431415"],
        )

        merged_near = by_id["ORANGE ESPAGNE, S.A.U. - ARAR0900A"]
        self.assertEqual(merged_near["mergedGids"], ["ARAR0900A", "ARAR0900R"])
        self.assertEqual(merged_near["bandas"], ["1800 MHz", "2100 MHz"])

        standalone_out = by_id["RETEVISION MOVIL SA - ARAR0632A"]
        self.assertEqual(standalone_out["op"], "orange")
        self.assertEqual(standalone_out["opRaw"], "RETEVISION MOVIL SA")

        cellnex_out = by_id["RETEVISION I, S.A.U. - CELL001"]
        self.assertEqual(cellnex_out["op"], "otros")

        # Migración desde prior con Retevisión Móvil en "otros": 0 novedades y 0 eliminaciones
        prior_idx = fa.build_prior_antenna_index(
            {"updatedAt": "2026-12-18T00:00:00Z", "antenas": raw_records}
        )
        ant_novs, new_ids = fa.diff_new_antennas(ds["antenas"], prior_idx)
        ant_elims, rem_ids = fa.diff_removed_antennas(ds["antenas"], prior_idx)
        self.assertEqual(ant_novs, [])
        self.assertEqual(new_ids, set())
        self.assertEqual(ant_elims, [])
        self.assertEqual(rem_ids, set())

        # HTML detalleEstacion.do combina concesiones de ORANGE ESPAGNE y RETEVISION MOVIL SA
        detail_html = """
        <h2>CARACTERISTICAS TÉCNICAS</h2>
        <table>
          <tr><th>Operador</th><th>Referencia</th><th>Banda asignada (MHz)</th></tr>
          <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>SESE-2200872</td><td>758.00 - 768.00</td></tr>
          <tr><td>RETEVISION MOVIL SA</td><td>SESE-0431415</td><td>2125.00 - 2140.00</td></tr>
          <tr><td>RETEVISION I, S.A.U.</td><td>SESE-9999999</td><td>2595.00 - 2605.00</td></tr>
        </table>
        """
        parsed_entries = fa.parse_detalle_estacion_html(detail_html)
        ora_concs = fa._extract_record_concessions_for_gid(
            merged_same, parsed_entries, [merged_same]
        )
        self.assertEqual(
            [c["referencia"] for c in ora_concs],
            ["SESE-2200872", "SESE-0431415"],
        )

    def test_keepalive_jsessionid_reuse_and_adaptive_backpressure(self) -> None:
        received_cookies: list[str | None] = []
        lock = threading.Lock()

        class _SessionHandler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, format: str, *args: object) -> None:  # noqa: A002
                return None

            def do_GET(self) -> None:  # noqa: N802
                cookie_hdr = self.headers.get("Cookie")
                with lock:
                    received_cookies.append(cookie_hdr)
                if self.path == "/server-busy":
                    body = b"Service Unavailable"
                    self.send_response(503)
                    self.send_header("Retry-After", "1.0")
                    self.send_header("Content-Length", str(len(body)))
                    self.send_header("Connection", "keep-alive")
                    self.end_headers()
                    self.wfile.write(body)
                    return

                body = b"<html>ok</html>"
                self.send_response(200)
                if not cookie_hdr:
                    self.send_header(
                        "Set-Cookie",
                        "JSESSIONID=TESTSESSION12345; Path=/VCTEL; HttpOnly",
                    )
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Connection", "keep-alive")
                self.end_headers()
                self.wfile.write(body)

        server = ThreadingHTTPServer(("127.0.0.1", 0), _SessionHandler)
        port = server.server_address[1]
        srv_thread = threading.Thread(target=server.serve_forever, daemon=True)
        srv_thread.start()
        client = fa._ThreadLocalKeepAliveClient()

        try:
            url = f"http://127.0.0.1:{port}/detalle"
            client.fetch_bytes(url, headers={"User-Agent": "Test/1.0"}, timeout=5.0)
            client.fetch_bytes(url, headers={"User-Agent": "Test/1.0"}, timeout=5.0)
            self.assertEqual(received_cookies[0], None)
            self.assertEqual(received_cookies[1], "JSESSIONID=TESTSESSION12345")
            self.assertEqual(client.get_adaptive_delay(), 0.0)

            # Congestión 503 activa enfriamiento compartido y retardo adaptativo > 0
            fake_clock = FakeClock()
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                client.fetch_bytes(
                    f"http://127.0.0.1:{port}/server-busy",
                    headers={"User-Agent": "Test/1.0"},
                    timeout=5.0,
                    clock_fn=fake_clock.time,
                )
            ctx.exception.close()
            self.assertGreater(client.get_adaptive_delay(), 0.0)

            # Simulación de latencia elevada (> ADAPTIVE_LATENCY_HIGH_S) y recuperación progresiva
            client._ewma_latency_s = 0.0
            client._adaptive_delay_s = 0.0
            client._record_success_latency(2.0)
            elevated_delay = client.get_adaptive_delay()
            self.assertGreater(elevated_delay, 0.0)
            for _ in range(120):
                client._record_success_latency(0.15)
            self.assertLess(client.get_adaptive_delay(), elevated_delay)
        finally:
            client.close_all()
            server.shutdown()
            server.server_close()
            srv_thread.join(timeout=3.0)

    def test_fast_html_parser_matches_fallback_and_handles_edge_cases(self) -> None:
        realistic_html = """
        <html><head><title>Niveles de Exposici&oacute;n</title></head><body>
        <table class="outer">
            <tr><td><h2>LOCALIZACI&Oacute;N</h2></td></tr>
            <tr><td><table><tr><td><h3>C&oacute;digo</h3></td><td><h3>Direcci&oacute;n</h3></td></tr>
            <tr><td>TELEFONICA - 2800006</td><td>CL TEST, 1</td></tr></table></td></tr>
            <tr><td><h2>CARACTERISTICAS T&Eacute;CNICAS</h2></td></tr>
            <tr><td>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr><td><h3>Operador</h3></td><td><h3>Referencia</h3></td><td><h3>Banda Asignada (MHz)</h3></td></tr>
                    <tr><td><p>TELEFONICA MOVILES ESPA&Ntilde;A, S.A.U.</p></td><td><p>M M -2200417</p></td><td><p>778.00 - 788.00</p></td></tr>
                    <tr><td><p>DS MOBILE NETWORKS, S.L.</p></td><td><p>M M -2602236</p></td><td><p>2110.00 - 2120.00</p></td></tr>
                    <tr><td><p>ORANGE ESPAGNE, S.A.U.</p></td><td><p>M M -2609999</p></td><td><p>25.70 - 26.70</p></td></tr>
                </table>
            </td></tr>
            <tr><td><h2>NIVELES MEDIDOS EN EL ENTORNO</h2></td></tr>
            <tr><td>
                <table class="tablaDetalleEstacionNivelesMedidos">
                    <tr><td>Distancia</td><td>Acimut</td><td>Valor Medido</td></tr>
                    <tr><td>100.0</td><td>200.0</td><td>700.00 - 800.00</td></tr>
                </table>
            </td></tr>
        </table></body></html>
        """
        fast_rows = fa._fast_parse_detalle_estacion_html(realistic_html)
        self.assertIsNotNone(fast_rows)
        assert fast_rows is not None
        self.assertEqual(len(fast_rows), 3)
        self.assertEqual(fast_rows[0]["operador"], "TELEFONICA MOVILES ESPAÑA, S.A.U.")
        self.assertEqual(fast_rows[0]["op"], "movistar")
        self.assertEqual(fast_rows[1]["op"], "digi")
        self.assertEqual(fast_rows[2]["banda"], "26 GHz")

        # Verificar paridad exacta con el parser HTMLParser completo
        with mock.patch.object(fa, "_fast_parse_detalle_estacion_html", return_value=None):
            fallback_rows = fa.parse_detalle_estacion_html(realistic_html)
        self.assertEqual(fast_rows, fallback_rows)

        # Tabla sin cabecera h2 -> ruta rápida devuelve None y delega en HTMLParser sin perder filas
        headerless_html = """
        <table>
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
            <tr><td>VODAFONE ESPAÑA, S.A.U.</td><td>V-1</td><td>842.00 - 852.00</td></tr>
        </table>
        """
        self.assertIsNone(fa._fast_parse_detalle_estacion_html(headerless_html))
        parsed_fallback = fa.parse_detalle_estacion_html(headerless_html)
        self.assertEqual(len(parsed_fallback), 1)
        self.assertEqual(parsed_fallback[0]["op"], "vodafone")

    def test_band_enricher_recovers_transient_failed_gids_and_reuses_prior_index(self) -> None:
        records = [
            {
                "id": f"TELEFONICA MOVILES ESPAÑA, S.A.U. - 28000{i}",
                "gid": f"28000{i}",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.40 + i * 0.01,
                "lon": -3.70,
                "dir": f"CL RECUPERACION, {i}",
                "mun": "MADRID",
                "prov": "MADRID",
            }
            for i in range(4)
        ]
        ds = fa.build_dataset(
            records,
            crawl_stats={
                "requestsCount": 1,
                "durationSeconds": 0.1,
                "gridBoxesVisited": 1,
                "subdividedBoxes": 0,
                "zoomParam": 7,
                "delaySeconds": 0.0,
            },
        )

        # El emplazamiento 280002 falla sus 3 intentos durante el barrido paralelo,
        # pero responde correctamente en la ola final de recuperación suave.
        attempts_by_gid: dict[str, int] = {}
        attempts_lock = threading.Lock()

        def flaky_fetch(gid: str) -> str:
            with attempts_lock:
                attempts_by_gid[gid] = attempts_by_gid.get(gid, 0) + 1
                n = attempts_by_gid[gid]
            if gid == "280002" and n <= 3:
                raise urllib.error.URLError("transient network blip")
            return """
            <h2>CARACTERISTICAS TÉCNICAS</h2>
            <table>
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>REF-OK</td><td>3460.00 - 3600.00</td></tr>
            </table>
            """

        clock = FakeClock()
        enricher = fa.BandEnricher(
            delay_seconds=0.0,
            workers=4,
            fetch_fn=flaky_fetch,
            sleep_fn=clock.sleep,
            clock_fn=clock.time,
        )
        enricher.enrich_dataset(ds)

        self.assertEqual(enricher.failed_gids_count, 0)
        self.assertEqual(ds["crawlStats"]["bandsPopulatedCount"], 4)
        for ant in ds["antenas"]:
            self.assertEqual(ant["bandas"], ["3500 MHz"])
        self.assertEqual(attempts_by_gid["280002"], 4)

        # Verificar que preserve_bands_in_records acepta prior_index precalculado con idéntico resultado
        prior_index = fa.build_prior_antenna_index(ds)
        fresh = [
            {k: v for k, v in a.items() if k not in ("bandas", "frecuencias", "concesiones", "bandsScannedAt")}
            for a in ds["antenas"]
        ]
        restored = fa.preserve_bands_in_records(fresh, prior_index)
        self.assertEqual(restored, 4)
        for ant in fresh:
            self.assertEqual(ant["bandas"], ["3500 MHz"])

    def test_publish_scan_status_batched_chunks_tail_cache_and_archive_restore(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            bare_origin = tmp / "origin.git"
            work_repo = tmp / "work"
            work_repo.mkdir(parents=True)

            subprocess.run(["git", "init", "--bare", str(bare_origin)], check=True, capture_output=True)
            subprocess.run(["git", "init", str(work_repo)], check=True, capture_output=True)
            subprocess.run(["git", "remote", "add", "origin", str(bare_origin)], cwd=work_repo, check=True, capture_output=True)

            live_dir = tmp / "live-batch"
            live_dir.mkdir(parents=True)
            status_path = live_dir / "scan-status.json"
            tail_path = live_dir / "live-tail.json"

            for idx in range(3):
                (live_dir / f"live-chunk-{idx}.json").write_text(
                    json.dumps(
                        {
                            "schemaVersion": 1,
                            "scanId": "scan-batch-1",
                            "seq": idx + 1,
                            "chunkIndex": idx,
                            "isTail": False,
                            "updatedAt": "2026-11-21T10:00:00Z",
                            "recordNovedades": True,
                            "previousScanAt": None,
                            "replacesNewAntennas": False,
                            "newAntennas": [],
                            "bandPatches": [{"id": f"M-{idx}", "gid": f"28000{idx}", "bandas": ["700 MHz"]}],
                            "novedades": [],
                        }
                    ),
                    encoding="utf-8",
                )

            tail_path.write_text(
                json.dumps(
                    {
                        "schemaVersion": 1,
                        "scanId": "scan-batch-1",
                        "seq": 4,
                        "chunkIndex": 3,
                        "isTail": True,
                        "updatedAt": "2026-11-21T10:01:00Z",
                        "recordNovedades": True,
                        "previousScanAt": None,
                        "replacesNewAntennas": False,
                        "newAntennas": [],
                        "bandPatches": [],
                        "novedades": [],
                    }
                ),
                encoding="utf-8",
            )
            status_path.write_text(
                json.dumps(
                    fa.build_scan_status_payload(
                        state="running",
                        scan_id="scan-batch-1",
                        trigger="workflow_dispatch",
                        record_novedades=True,
                        part="1/2",
                        phase="frecuencias",
                        started_at="2026-11-21T10:00:00Z",
                        total_antennas=100,
                        scanned_antennas=50,
                        delta_seq=4,
                        chunk_count=3,
                    )
                ),
                encoding="utf-8",
            )

            blob_cache: dict[str, str] = {}
            tail_cache: dict[str, tuple[int, int, str]] = {}
            ok1 = pss.push_status_to_branch(
                status_path,
                live_dir=live_dir,
                branch="scan-status",
                blob_sha_cache=blob_cache,
                cwd=work_repo,
                tail_sha_cache=tail_cache,
            )
            self.assertTrue(ok1)
            self.assertEqual(len(blob_cache), 3)
            self.assertIn("live-tail.json", tail_cache)
            first_tail_sha = tail_cache["live-tail.json"][2]

            # Segundo push con live-tail sin cambios reutiliza exactamente el SHA en caché
            ok2 = pss.push_status_to_branch(
                status_path,
                live_dir=live_dir,
                branch="scan-status",
                blob_sha_cache=blob_cache,
                cwd=work_repo,
                tail_sha_cache=tail_cache,
            )
            self.assertTrue(ok2)
            self.assertEqual(tail_cache["live-tail.json"][2], first_tail_sha)

            # Restaurar por lote mediante git archive y comprobar los 5 archivos
            restore_dir = tmp / "restored-batch"
            restored_ok = pss.restore_from_branch(
                restore_dir / "scan-status.json",
                live_dir=restore_dir,
                branch="scan-status",
                expected_scan_id="scan-batch-1",
                cwd=work_repo,
            )
            self.assertTrue(restored_ok)
            restored_files = sorted(p.name for p in restore_dir.iterdir())
            self.assertEqual(
                restored_files,
                [
                    "live-chunk-0.json",
                    "live-chunk-1.json",
                    "live-chunk-2.json",
                    "live-tail.json",
                    "scan-status.json",
                ],
            )

    def test_inspect_detalle_estacion_html_detects_degraded_and_valid_pages(self) -> None:
        valid_nested_html = """
        <html><head><title>Niveles</title></head><body>
          <table><tr><td><html><body>cabecera</body></html></td></tr></table>
          <h2>LOCALIZACI&Oacute;N</h2>
          <h2>CARACTERISTICAS T&Eacute;CNICAS</h2>
          <table>
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
            <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>M M -2301174</td><td>758.00 - 768.00</td></tr>
          </table>
        </body></html>
        """
        rows, status = fa.inspect_detalle_estacion_html(valid_nested_html)
        self.assertEqual(status, "ok")
        self.assertEqual(len(rows), 1)

        # HTML truncado (2 <html abiertos y solo 1 </html> cerrado, incluso con fila parcial)
        truncated_html = valid_nested_html.rsplit("</html>", 1)[0]
        rows_trunc, status_trunc = fa.inspect_detalle_estacion_html(truncated_html)
        self.assertEqual(rows_trunc, [])
        self.assertEqual(status_trunc, "truncated_html")

        # Página HTTP 200 de error de Tomcat / Oracle / WAF
        tomcat_err_html = "<html><body><h1>HTTP Status 500 - Internal Server Error</h1><p>ORA-01017</p></body></html>"
        self.assertEqual(
            fa.inspect_detalle_estacion_html(tomcat_err_html),
            ([], "error_page"),
        )

        # Página HTTP 200 de MINETUR cuando el backend devuelve estación nula bajo sobrecarga
        invalid_emp_html = """
        <html><body>
          <h2>LOCALIZACI&Oacute;N</h2>
          <b>C&oacute;digo de emplazamiento no v&aacute;lido</b>
        </body></html>
        """
        self.assertEqual(
            fa.inspect_detalle_estacion_html(invalid_emp_html),
            ([], "invalid_emplazamiento"),
        )

        # Estación válida con rango no estándar (ej. separado por punto y coma, como los 428 legítimos)
        nonstandard_html = """
        <html><body>
          <h2>CARACTERISTICAS T&Eacute;CNICAS</h2>
          <table>
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
            <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>C C -1400096</td><td>1910.00 - 1915.00; 2155.00 - 2170.00</td></tr>
          </table>
        </body></html>
        """
        self.assertEqual(
            fa.inspect_detalle_estacion_html(nonstandard_html),
            ([], "valid_table_no_standard_ranges"),
        )

        # Tabla técnica con cabecera pero 0 filas de datos
        empty_table_html = """
        <html><body>
          <h2>CARACTERISTICAS T&Eacute;CNICAS</h2>
          <table>
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
          </table>
        </body></html>
        """
        self.assertEqual(
            fa.inspect_detalle_estacion_html(empty_table_html),
            ([], "valid_table_empty_rows"),
        )

        # HTML genérico inesperado (WAF / proxy / login)
        unexpected_html = "<html><body><div>Acceso temporalmente limitado</div></body></html>"
        self.assertEqual(
            fa.inspect_detalle_estacion_html(unexpected_html),
            ([], "unexpected_html"),
        )

    def test_band_enricher_preserves_existing_bands_on_soft_200_anomalies_and_recovers(
        self,
    ) -> None:
        old_ts = "2026-11-21T09:55:16Z"
        ds = {
            "updatedAt": old_ts,
            "sourceUrl": fa.PORTAL_SOURCE_URL,
            "total": 4,
            "crawlStats": {
                "requestsCount": 1,
                "durationSeconds": 0.1,
                "gridBoxesVisited": 1,
                "subdividedBoxes": 0,
                "zoomParam": 7,
                "delaySeconds": 0.0,
            },
            "operators": {},
            "provinces": [],
            "antenas": [
                {
                    "id": "ORANGE ESPAGNE, S.A.U. - RECOVER1",
                    "gid": "RECOVER1",
                    "op": "orange",
                    "opRaw": "ORANGE ESPAGNE, S.A.U.",
                    "lat": 40.40,
                    "lon": -3.70,
                    "dir": "CL A",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "bandas": ["700 MHz"],
                    "frecuencias": ["758.00 - 768.00"],
                    "concesiones": [{"ref": "M M -1", "freq": "758.00 - 768.00"}],
                    "bandsScannedAt": old_ts,
                },
                {
                    "id": "VODAFONE ESPAÑA, S.A. - PERSIST_EMPTY",
                    "gid": "PERSIST_EMPTY",
                    "op": "vodafone",
                    "opRaw": "VODAFONE ESPAÑA, S.A.",
                    "lat": 40.41,
                    "lon": -3.70,
                    "dir": "CL B",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "bandas": ["800 MHz"],
                    "frecuencias": ["842.00 - 852.00"],
                    "concesiones": [{"ref": "ABAB-1", "freq": "842.00 - 852.00"}],
                    "bandsScannedAt": old_ts,
                },
                {
                    "id": "VODAFONE ESPAÑA, S.A.U. - 65660",
                    "gid": "65660",
                    "mergedGids": ["65660", "065660"],
                    "op": "vodafone",
                    "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                    "lat": 40.42,
                    "lon": -3.70,
                    "dir": "CL C",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "bandas": ["700 MHz", "800 MHz"],
                    "frecuencias": ["768.00 - 778.00", "842.00 - 852.00"],
                    "concesiones": [
                        {"ref": "V-1", "freq": "768.00 - 778.00"},
                        {"ref": "V-2", "freq": "842.00 - 852.00"},
                    ],
                    "bandsScannedAt": old_ts,
                },
                {
                    "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 1502140",
                    "gid": "1502140",
                    "op": "movistar",
                    "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                    "lat": 42.80,
                    "lon": -8.40,
                    "dir": "LG TUNEL",
                    "mun": "BOQUEIXÓN",
                    "prov": "A CORUÑA",
                    "bandas": [],
                    "frecuencias": [],
                    "concesiones": [],
                    "bandsScannedAt": old_ts,
                },
            ],
        }

        invalid_emp = "<html><body><h2>LOCALIZACI&Oacute;N</h2><b>C&oacute;digo de emplazamiento no v&aacute;lido</b></body></html>"
        tomcat_err = "<html><body><h1>Apache Tomcat - HTTP Status 500</h1></body></html>"
        valid_recover1 = """
        <html><body>
          <h2>CARACTERISTICAS T&Eacute;CNICAS</h2>
          <table>
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
            <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>M M -1</td><td>758.00 - 768.00</td></tr>
          </table>
        </body></html>
        """
        valid_065660 = """
        <html><body>
          <h2>CARACTERISTICAS T&Eacute;CNICAS</h2>
          <table>
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
            <tr><td>VODAFONE ESPAÑA, S.A.U.</td><td>V-2</td><td>842.00 - 852.00</td></tr>
          </table>
        </body></html>
        """
        valid_nonstd = """
        <html><body>
          <h2>CARACTERISTICAS T&Eacute;CNICAS</h2>
          <table>
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
            <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>C C -1400096</td><td>1910.00 - 1915.00; 2155.00 - 2170.00</td></tr>
          </table>
        </body></html>
        """

        calls: dict[str, int] = {}
        lock = threading.Lock()

        def degraded_fetch(gid: str) -> str:
            with lock:
                calls[gid] = calls.get(gid, 0) + 1
                n = calls[gid]
            if gid == "RECOVER1":
                return invalid_emp if n <= 2 else valid_recover1
            if gid == "PERSIST_EMPTY":
                return invalid_emp
            if gid == "65660":
                return tomcat_err
            if gid == "065660":
                return valid_065660
            if gid == "1502140":
                return valid_nonstd
            raise AssertionError(f"GID inesperado: {gid}")

        clock = FakeClock()
        enricher = fa.BandEnricher(
            delay_seconds=0.0,
            workers=4,
            rescan_since="2026-11-22T23:00:00Z",
            record_novedades=True,
            fetch_fn=degraded_fetch,
            sleep_fn=clock.sleep,
            clock_fn=clock.time,
            now_utc_fn=lambda: datetime(2026, 11, 22, 23, 5, 0, tzinfo=timezone.utc),
        )
        enricher.enrich_dataset(ds)

        by_gid = {a["gid"]: a for a in ds["antenas"]}
        # RECOVER1 se recuperó en el 3er intento sin perder bandas ni emitir falsas novedades
        self.assertEqual(calls["RECOVER1"], 3)
        self.assertEqual(by_gid["RECOVER1"]["bandas"], ["700 MHz"])
        self.assertEqual(by_gid["RECOVER1"]["bandsScannedAt"], "2026-11-22T23:05:00Z")

        # PERSIST_EMPTY falló repetidamente con HTTP 200 degradado -> preserva intactas sus bandas previas
        self.assertEqual(by_gid["PERSIST_EMPTY"]["bandas"], ["800 MHz"])
        self.assertEqual(
            by_gid["PERSIST_EMPTY"]["concesiones"],
            [{"ref": "ABAB-1", "freq": "842.00 - 852.00"}],
        )
        self.assertEqual(by_gid["PERSIST_EMPTY"]["bandsScannedAt"], old_ts)

        # 65660/065660 (mergedGids): al fallar 65660, NO sobrescribe parcialmente con solo 065660
        self.assertEqual(by_gid["65660"]["bandas"], ["700 MHz", "800 MHz"])
        self.assertEqual(len(by_gid["65660"]["concesiones"]), 2)
        self.assertEqual(by_gid["65660"]["bandsScannedAt"], old_ts)

        # 1502140 (rango no estándar legítimo) se acepta en 1 sola petición sin reintentos
        self.assertEqual(calls["1502140"], 1)
        self.assertEqual(by_gid["1502140"]["bandas"], [])
        self.assertEqual(by_gid["1502140"]["bandsScannedAt"], "2026-11-22T23:05:00Z")

        # Ninguna novedad falsa emitida y anomalías contabilizadas
        self.assertEqual(enricher.discovered_novedades, [])
        self.assertEqual(enricher.failed_gids_count, 2)
        self.assertGreater(enricher.anomalous_responses_count, 0)

    def test_keepalive_global_rps_cap_session_reset_and_soft_anomaly_burst_cooldown(
        self,
    ) -> None:
        # 1) Valores por defecto seguros en CLI
        default_args = fa.parse_args([])
        self.assertEqual(default_args.workers, 24)
        self.assertEqual(default_args.delay, 0.0)
        self.assertEqual(default_args.max_band_rps, 90.0)
        self.assertEqual(default_args.max_census_rps, 25.0)
        self.assertEqual(default_args.aimd_start_rps, 60.0)
        self.assertEqual(default_args.aimd_min_rps, 20.0)
        self.assertFalse(default_args.disable_aimd)

        # 2) Límite global de RPS (pace_global_rate)
        clock = FakeClock()
        t0 = clock.time()
        client = fa._ThreadLocalKeepAliveClient()
        for _ in range(5):
            client.pace_global_rate(10.0, clock_fn=clock.time, sleep_fn=clock.sleep)
        self.assertAlmostEqual(clock.time() - t0, 0.4, places=4)

        # 3) Ráfaga de anomalías blandas HTTP 200 (>= 3 en 15s) dispara cooldown global
        c1, b1 = client.record_soft_anomaly(clock_fn=clock.time)
        self.assertEqual((c1, b1), (1, False))
        self.assertFalse(client.has_recent_soft_anomaly_burst(clock_fn=clock.time))
        c2, b2 = client.record_soft_anomaly(clock_fn=clock.time)
        self.assertEqual((c2, b2), (2, False))
        c3, b3 = client.record_soft_anomaly(clock_fn=clock.time)
        self.assertEqual((c3, b3), (3, True))
        self.assertTrue(client.has_recent_soft_anomaly_burst(clock_fn=clock.time))
        self.assertGreater(client._cooldown_until, clock.time())

        # 4) discard_tls_session limpia cookie JSESSIONID y conexión para la siguiente petición
        seen_cookies: list[str | None] = []
        session_counter = 0

        class _CookieResetHandler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, format: str, *args: object) -> None:  # noqa: A002
                return None

            def do_GET(self) -> None:  # noqa: N802
                nonlocal session_counter
                cookie_hdr = self.headers.get("Cookie")
                seen_cookies.append(cookie_hdr)
                body = b"<html>ok</html>"
                self.send_response(200)
                if not cookie_hdr:
                    session_counter += 1
                    self.send_header(
                        "Set-Cookie",
                        f"JSESSIONID=SESS_{session_counter}; Path=/VCTEL; HttpOnly",
                    )
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Connection", "keep-alive")
                self.end_headers()
                self.wfile.write(body)

        server = ThreadingHTTPServer(("127.0.0.1", 0), _CookieResetHandler)
        port = server.server_address[1]
        srv_thread = threading.Thread(target=server.serve_forever, daemon=True)
        srv_thread.start()
        live_client = fa._ThreadLocalKeepAliveClient()
        try:
            url = f"http://127.0.0.1:{port}/detalle"
            live_client.fetch_bytes(url, headers={"User-Agent": "Test/1.0"}, timeout=5.0)
            live_client.fetch_bytes(url, headers={"User-Agent": "Test/1.0"}, timeout=5.0)
            live_client.discard_tls_session()
            live_client.fetch_bytes(url, headers={"User-Agent": "Test/1.0"}, timeout=5.0)
            live_client.fetch_bytes(url, headers={"User-Agent": "Test/1.0"}, timeout=5.0)
            self.assertEqual(
                seen_cookies,
                [None, "JSESSIONID=SESS_1", None, "JSESSIONID=SESS_2"],
            )
        finally:
            live_client.close_all()
            server.shutdown()
            server.server_close()
            srv_thread.join(timeout=3.0)

    def test_inspect_detalle_estacion_html_rejects_errors_even_with_empty_tech_table(
        self,
    ) -> None:
        ora_inside_empty = """
        <html><body>
          <h2>CARACTERISTICAS T&Eacute;CNICAS</h2>
          <table>
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
          </table>
          <p>ORA-12519: TNS:no appropriate service handler found</p>
        </body></html>
        """
        self.assertEqual(
            fa.inspect_detalle_estacion_html(ora_inside_empty),
            ([], "error_page"),
        )

        tomcat_inside_empty = """
        <html><body>
          <h2>CARACTERISTICAS T&Eacute;CNICAS</h2>
          <table>
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
          </table>
          <div>Apache Tomcat - HTTP Status 500 Internal Server Error</div>
        </body></html>
        """
        self.assertEqual(
            fa.inspect_detalle_estacion_html(tomcat_inside_empty),
            ([], "error_page"),
        )

        invalid_emp_inside_empty = """
        <html><body>
          <h2>CARACTERISTICAS T&Eacute;CNICAS</h2>
          <table>
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
          </table>
          <b>C&oacute;digo de emplazamiento no v&aacute;lido</b>
        </body></html>
        """
        self.assertEqual(
            fa.inspect_detalle_estacion_html(invalid_emp_inside_empty),
            ([], "invalid_emplazamiento"),
        )

    def test_genuine_band_removals_empty_verification_partial_and_protection(
        self,
    ) -> None:
        old_ts = "2026-11-21T09:55:16Z"
        new_ts = "2026-11-22T23:10:00Z"

        empty_table_html = """
        <html><body>
          <h2>LOCALIZACI&Oacute;N</h2>
          <h2>CARACTERISTICAS T&Eacute;CNICAS</h2>
          <table>
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
          </table>
        </body></html>
        """
        partial_remaining_html = """
        <html><body>
          <h2>CARACTERISTICAS T&Eacute;CNICAS</h2>
          <table>
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
            <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>OR-700</td><td>758.00 - 768.00</td></tr>
            <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>OR-1800</td><td>1830.00 - 1850.00</td></tr>
          </table>
        </body></html>
        """
        transient_recovered_html = """
        <html><body>
          <h2>CARACTERISTICAS T&Eacute;CNICAS</h2>
          <table>
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
            <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>TF-800</td><td>811.00 - 821.00</td></tr>
          </table>
        </body></html>
        """
        merged_065660_html = """
        <html><body>
          <h2>CARACTERISTICAS T&Eacute;CNICAS</h2>
          <table>
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
            <tr><td>VODAFONE ESPAÑA, S.A.U.</td><td>V-2</td><td>842.00 - 852.00</td></tr>
          </table>
        </body></html>
        """
        tomcat_err_html = (
            "<html><body><h1>Apache Tomcat - HTTP Status 500</h1></body></html>"
        )

        def make_dataset() -> dict[str, object]:
            return {
                "updatedAt": old_ts,
                "sourceUrl": fa.PORTAL_SOURCE_URL,
                "total": 5,
                "crawlStats": {
                    "requestsCount": 1,
                    "durationSeconds": 0.1,
                    "gridBoxesVisited": 1,
                    "subdividedBoxes": 0,
                    "zoomParam": 7,
                    "delaySeconds": 0.0,
                },
                "operators": {},
                "provinces": [],
                "antenas": [
                    {
                        "id": "ORANGE ESPAGNE, S.A.U. - REMOVED_ALL",
                        "gid": "REMOVED_ALL",
                        "op": "orange",
                        "opRaw": "ORANGE ESPAGNE, S.A.U.",
                        "lat": 40.41,
                        "lon": -3.70,
                        "dir": "CL A",
                        "mun": "MADRID",
                        "prov": "MADRID",
                        "bandas": ["700 MHz", "800 MHz"],
                        "frecuencias": ["758.00 - 768.00", "811.00 - 821.00"],
                        "concesiones": [
                            {"ref": "RA-1", "freq": "758.00 - 768.00"},
                            {"ref": "RA-2", "freq": "811.00 - 821.00"},
                        ],
                        "bandsScannedAt": old_ts,
                    },
                    {
                        "id": "ORANGE ESPAGNE, S.A.U. - PARTIAL_DEL",
                        "gid": "PARTIAL_DEL",
                        "op": "orange",
                        "opRaw": "ORANGE ESPAGNE, S.A.U.",
                        "lat": 40.42,
                        "lon": -3.71,
                        "dir": "CL B",
                        "mun": "MADRID",
                        "prov": "MADRID",
                        "bandas": ["700 MHz", "800 MHz", "1800 MHz"],
                        "frecuencias": [
                            "758.00 - 768.00",
                            "811.00 - 821.00",
                            "1830.00 - 1850.00",
                        ],
                        "concesiones": [
                            {"ref": "OR-700", "freq": "758.00 - 768.00"},
                            {"ref": "OR-800", "freq": "811.00 - 821.00"},
                            {"ref": "OR-1800", "freq": "1830.00 - 1850.00"},
                        ],
                        "bandsScannedAt": old_ts,
                    },
                    {
                        "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - TRANSIENT_EMPTY",
                        "gid": "TRANSIENT_EMPTY",
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "lat": 41.38,
                        "lon": 2.17,
                        "dir": "CL C",
                        "mun": "BARCELONA",
                        "prov": "BARCELONA",
                        "bandas": ["800 MHz"],
                        "frecuencias": ["811.00 - 821.00"],
                        "concesiones": [{"ref": "TF-800", "freq": "811.00 - 821.00"}],
                        "bandsScannedAt": old_ts,
                    },
                    {
                        "id": "VODAFONE ESPAÑA, S.A. - ERR_VERIFY",
                        "gid": "ERR_VERIFY",
                        "op": "vodafone",
                        "opRaw": "VODAFONE ESPAÑA, S.A.",
                        "lat": 37.39,
                        "lon": -5.99,
                        "dir": "CL D",
                        "mun": "SEVILLA",
                        "prov": "SEVILLA",
                        "bandas": ["900 MHz"],
                        "frecuencias": ["945.00 - 955.00"],
                        "concesiones": [{"ref": "VF-900", "freq": "945.00 - 955.00"}],
                        "bandsScannedAt": old_ts,
                    },
                    {
                        "id": "VODAFONE ESPAÑA, S.A.U. - 65660",
                        "gid": "65660",
                        "mergedGids": ["65660", "065660"],
                        "op": "vodafone",
                        "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                        "lat": 40.43,
                        "lon": -3.72,
                        "dir": "CL E",
                        "mun": "MADRID",
                        "prov": "MADRID",
                        "bandas": ["700 MHz", "800 MHz"],
                        "frecuencias": ["768.00 - 778.00", "842.00 - 852.00"],
                        "concesiones": [
                            {"ref": "V-1", "freq": "768.00 - 778.00"},
                            {"ref": "V-2", "freq": "842.00 - 852.00"},
                        ],
                        "bandsScannedAt": old_ts,
                    },
                ],
            }

        for workers in (4, 1):
            with tempfile.TemporaryDirectory() as tmpdir:
                tmp = Path(tmpdir)
                elim_path = tmp / "eliminaciones.json"
                live_dir = tmp / "live"
                ds = make_dataset()
                calls: dict[str, int] = {}
                lock = threading.Lock()

                # En workers=4: attempt 0 + attempt 1 -> pending_empty_verify -> 2 comprobaciones.
                # En workers=1: attempt 0 -> _verify_genuine_empty_detalle -> 2 comprobaciones.
                transient_recover_on_call = 3 if workers > 1 else 2

                def fetch_sim(gid: str) -> str:
                    with lock:
                        calls[gid] = calls.get(gid, 0) + 1
                        n = calls[gid]
                    if gid == "REMOVED_ALL":
                        return empty_table_html
                    if gid == "PARTIAL_DEL":
                        return partial_remaining_html
                    if gid == "TRANSIENT_EMPTY":
                        return (
                            empty_table_html
                            if n < transient_recover_on_call
                            else transient_recovered_html
                        )
                    if gid == "ERR_VERIFY":
                        return (
                            empty_table_html
                            if n < transient_recover_on_call
                            else tomcat_err_html
                        )
                    if gid == "65660":
                        return empty_table_html
                    if gid == "065660":
                        return merged_065660_html
                    raise AssertionError(f"GID inesperado: {gid}")

                elim_writer = fa._prepare_eliminaciones_writer(
                    eliminaciones_output=elim_path,
                    eliminaciones_mode="replace",
                    skip_novedades=False,
                    scan_id=f"scan-w{workers}",
                    previous_scan_at=old_ts,
                )
                live_stream = fa.LiveDeltaStreamWriter(
                    live_dir=live_dir,
                    scan_id=f"scan-w{workers}",
                    previous_scan_at=old_ts,
                    record_novedades=True,
                    mode="reset",
                )
                clock = FakeClock()
                enricher = fa.BandEnricher(
                    delay_seconds=0.0,
                    workers=workers,
                    rescan_since="2026-11-22T23:00:00Z",
                    record_novedades=True,
                    eliminaciones_checkpoint_fn=elim_writer,
                    live_stream=live_stream,
                    fetch_fn=fetch_sim,
                    sleep_fn=clock.sleep,
                    clock_fn=clock.time,
                    now_utc_fn=lambda: datetime(2026, 11, 22, 23, 10, 0, tzinfo=timezone.utc),
                )
                enricher.enrich_dataset(ds)
                if elim_writer is not None and not enricher.saved_final_checkpoint:
                    elim_writer(enricher.discovered_eliminaciones)
                live_stream.flush_final()

                by_gid = {a["gid"]: a for a in ds["antenas"]}

                # 1) REMOVED_ALL: vaciado real verificado 2x -> borrado en antenas.json
                self.assertEqual(by_gid["REMOVED_ALL"]["bandas"], [])
                self.assertEqual(by_gid["REMOVED_ALL"]["frecuencias"], [])
                self.assertEqual(by_gid["REMOVED_ALL"]["concesiones"], [])
                self.assertEqual(by_gid["REMOVED_ALL"]["bandsScannedAt"], new_ts)

                # 2) PARTIAL_DEL: borrada solo la banda de 800 MHz desaparecida tras confirmación en calma (+1)
                self.assertEqual(by_gid["PARTIAL_DEL"]["bandas"], ["700 MHz", "1800 MHz"])
                self.assertEqual(
                    [c["ref"] for c in by_gid["PARTIAL_DEL"]["concesiones"]],
                    ["OR-700", "OR-1800"],
                )
                self.assertEqual(calls["PARTIAL_DEL"], 2)

                # 3) TRANSIENT_EMPTY: recuperó sus bandas durante verificación -> 0 bajas
                self.assertEqual(by_gid["TRANSIENT_EMPTY"]["bandas"], ["800 MHz"])
                self.assertEqual(by_gid["TRANSIENT_EMPTY"]["bandsScannedAt"], new_ts)

                # 4) ERR_VERIFY: dio error Tomcat durante verificación -> preserva bandas intactas
                self.assertEqual(by_gid["ERR_VERIFY"]["bandas"], ["900 MHz"])
                self.assertEqual(
                    by_gid["ERR_VERIFY"]["concesiones"],
                    [{"ref": "VF-900", "freq": "945.00 - 955.00"}],
                )
                self.assertEqual(by_gid["ERR_VERIFY"]["bandsScannedAt"], old_ts)
                # En paralelo no se re-consulta en la ola de recuperación transitoria
                if workers > 1:
                    self.assertEqual(calls["ERR_VERIFY"], 3)

                # 5) 65660/065660 (mergedGids): confirmado en calma (+1) tras 65660 vacío + 065660 activo -> quita V-1, conserva V-2
                self.assertEqual(by_gid["65660"]["bandas"], ["800 MHz"])
                self.assertEqual(
                    by_gid["65660"]["concesiones"],
                    [{"ref": "V-2", "freq": "842.00 - 852.00"}],
                )

                # Contadores y eliminaciones exactas: 2 de REMOVED_ALL + 1 de PARTIAL_DEL + 1 de 65660 = 4
                # Solo REMOVED_ALL (GID único) pasa por _verify_genuine_empty_detalle; 65660/065660 va por calma (+1)
                self.assertEqual(enricher.verified_empty_removals_count, 1)
                self.assertEqual(enricher.discovered_novedades, [])
                self.assertEqual(enricher.failed_gids_count, 1)

                elim_ids = sorted(e["id"] for e in enricher.discovered_eliminaciones)
                self.assertEqual(
                    elim_ids,
                    sorted(
                        [
                            "del-freq:ORANGE ESPAGNE, S.A.U. - REMOVED_ALL:RA-1:758.00 - 768.00",
                            "del-freq:ORANGE ESPAGNE, S.A.U. - REMOVED_ALL:RA-2:811.00 - 821.00",
                            "del-freq:ORANGE ESPAGNE, S.A.U. - PARTIAL_DEL:OR-800:811.00 - 821.00",
                            "del-freq:VODAFONE ESPAÑA, S.A.U. - 65660:V-1:768.00 - 778.00",
                        ]
                    ),
                )

                persisted = json.loads(elim_path.read_text(encoding="utf-8"))
                self.assertEqual(persisted["total"], 4)
                self.assertEqual(persisted["antenasEliminadas"], 0)
                self.assertEqual(persisted["frecuenciasEliminadas"], 4)
                self.assertEqual(live_stream.total_eliminaciones, 4)

    def test_empty_verification_blocked_during_soft_anomaly_burst(self) -> None:
        old_ts = "2026-11-21T09:55:16Z"
        ds = {
            "updatedAt": old_ts,
            "sourceUrl": fa.PORTAL_SOURCE_URL,
            "total": 1,
            "crawlStats": {
                "requestsCount": 1,
                "durationSeconds": 0.1,
                "gridBoxesVisited": 1,
                "subdividedBoxes": 0,
                "zoomParam": 7,
                "delaySeconds": 0.0,
            },
            "operators": {},
            "provinces": [],
            "antenas": [
                {
                    "id": "ORANGE ESPAGNE, S.A.U. - BURST_GUARD",
                    "gid": "BURST_GUARD",
                    "op": "orange",
                    "opRaw": "ORANGE ESPAGNE, S.A.U.",
                    "lat": 40.40,
                    "lon": -3.70,
                    "dir": "CL Z",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "bandas": ["700 MHz"],
                    "frecuencias": ["758.00 - 768.00"],
                    "concesiones": [{"ref": "BG-1", "freq": "758.00 - 768.00"}],
                    "bandsScannedAt": old_ts,
                }
            ],
        }
        empty_table_html = """
        <html><body>
          <h2>CARACTERISTICAS T&Eacute;CNICAS</h2>
          <table>
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
          </table>
        </body></html>
        """
        clock = FakeClock()
        enricher = fa.BandEnricher(
            delay_seconds=0.0,
            workers=1,
            rescan_since="2026-11-22T23:00:00Z",
            record_novedades=True,
            fetch_fn=lambda _gid: empty_table_html,
            sleep_fn=clock.sleep,
            clock_fn=clock.time,
        )
        # Simula ráfaga activa reciente de anomalías HTTP 200 (>= 3 en 15s)
        for _ in range(3):
            enricher._http_client.record_soft_anomaly(clock_fn=clock.time)
        self.assertTrue(
            enricher._http_client.has_recent_soft_anomaly_burst(clock_fn=clock.time)
        )

        enricher.enrich_dataset(ds)

        rec = ds["antenas"][0]
        self.assertEqual(rec["bandas"], ["700 MHz"])
        self.assertEqual(rec["concesiones"], [{"ref": "BG-1", "freq": "758.00 - 768.00"}])
        self.assertEqual(rec["bandsScannedAt"], old_ts)
        self.assertEqual(enricher.discovered_eliminaciones, [])
        self.assertEqual(enricher.verified_empty_removals_count, 0)
        self.assertEqual(enricher.failed_gids_count, 1)

    def test_diff_removed_antennas_handles_real_removals_fusions_and_drop_guard(
        self,
    ) -> None:
        prior_records = [
            {
                "id": "ORANGE ESPAGNE, S.A.U. - ANT_GONE",
                "gid": "ANT_GONE",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.416775,
                "lon": -3.703790,
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["700 MHz", "1800 MHz"],
                "frecuencias": ["758.00 - 768.00", "1830.00 - 1850.00"],
                "concesiones": [
                    {"ref": "G-1800", "freq": "1830.00 - 1850.00"},
                    {"ref": "G-700", "freq": "758.00 - 768.00"},
                ],
            },
            {
                "id": "VODAFONE ESPAÑA, S.A. - 100",
                "gid": "100",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.",
                "lat": 40.42,
                "lon": -3.70,
                "mun": "MADRID",
                "prov": "MADRID",
                "concesiones": [{"ref": "VF-1", "freq": "842.00 - 852.00"}],
            },
            {
                "id": "VODAFONE ESPAÑA, S.A.U. - 0100",
                "gid": "0100",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "lat": 40.42001,
                "lon": -3.70001,
                "mun": "MADRID",
                "prov": "MADRID",
                "concesiones": [{"ref": "VF-2", "freq": "768.00 - 778.00"}],
            },
            {
                "id": "XFERA MOVILES, S.A.U. - 555",
                "gid": "555",
                "op": "orange",
                "opRaw": "XFERA MOVILES, S.A.U.",
                "lat": 41.38,
                "lon": 2.17,
                "mun": "BARCELONA",
                "prov": "BARCELONA",
                "concesiones": [{"ref": "XF-1", "freq": "2150.00 - 2165.00"}],
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - SURVIVED",
                "gid": "SURVIVED",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 43.36,
                "lon": -8.40,
                "mun": "A CORUÑA",
                "prov": "A CORUÑA",
                "concesiones": [{"ref": "MV-1", "freq": "811.00 - 821.00"}],
            },
        ]
        current_records = [
            # Vodafone fusionado con mergedGids: ["100", "0100"]
            {
                "id": "VODAFONE ESPAÑA, S.A.U. - 100",
                "gid": "100",
                "mergedGids": ["100", "0100"],
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "lat": 40.42,
                "lon": -3.70,
                "mun": "MADRID",
                "prov": "MADRID",
            },
            # Xfera fusionado dentro de Orange con mergedGids: ["556", "555"]
            {
                "id": "ORANGE ESPAGNE, S.A.U. - 556",
                "gid": "556",
                "mergedGids": ["556", "555"],
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 41.38,
                "lon": 2.17,
                "mun": "BARCELONA",
                "prov": "BARCELONA",
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - SURVIVED",
                "gid": "SURVIVED",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 43.36,
                "lon": -8.40,
                "mun": "A CORUÑA",
                "prov": "A CORUÑA",
            },
        ]

        elims, removed_ids = fa.diff_removed_antennas(
            current_records,
            {"antenas": prior_records},
            scanned_at_iso="2026-11-22T23:15:00Z",
        )
        self.assertEqual(removed_ids, {"ORANGE ESPAGNE, S.A.U. - ANT_GONE"})
        self.assertEqual(len(elims), 3)
        self.assertEqual(elims[0]["id"], "del-ant:ORANGE ESPAGNE, S.A.U. - ANT_GONE")
        self.assertEqual(elims[0]["tipo"], "antena")
        self.assertEqual(elims[0]["lat"], 40.416775)
        self.assertEqual(elims[0]["lon"], -3.70379)
        # Frecuencias asociadas ordenadas por MHz ascendente (700 antes de 1800)
        self.assertEqual(elims[1]["codigoBanda"], "G-700")
        self.assertEqual(elims[2]["codigoBanda"], "G-1800")
        self.assertEqual(elims[1]["lat"], 40.416775)
        self.assertEqual(elims[1]["lon"], -3.70379)

        # Guardia anti-caída catastrófica en main(): si el censo cae > 25% (1200 -> 500), aborta sin sobrescribir
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            out_path = tmp / "antenas.json"
            elim_path = tmp / "eliminaciones.json"
            prior_1200 = {
                "updatedAt": "2026-11-21T09:55:16Z",
                "sourceUrl": fa.PORTAL_SOURCE_URL,
                "total": 1200,
                "crawlStats": {"requestsCount": 1},
                "operators": {},
                "provinces": [],
                "antenas": [
                    {
                        "id": f"ORANGE ESPAGNE, S.A.U. - {i}",
                        "gid": str(i),
                        "op": "orange",
                        "opRaw": "ORANGE ESPAGNE, S.A.U.",
                        "lat": round(40.0 + (i // 40) * 0.01, 6),
                        "lon": round(-3.7 + (i % 40) * 0.01, 6),
                        "dir": "CL X",
                        "mun": "MADRID",
                        "prov": "MADRID",
                    }
                    for i in range(1200)
                ],
            }
            out_path.write_text(json.dumps(prior_1200), encoding="utf-8")
            initial_antenas_bytes = out_path.read_bytes()

            shrunk_500 = {
                "updatedAt": "2026-11-22T23:20:00Z",
                "sourceUrl": fa.PORTAL_SOURCE_URL,
                "total": 500,
                "crawlStats": {"requestsCount": 10, "isPartialSeed": False},
                "operators": {},
                "provinces": [],
                "antenas": prior_1200["antenas"][:500],
            }

            class _FakeShrunkCrawler:
                def __init__(self, **_kwargs: object) -> None:
                    pass

                def crawl(self, region: str = "all") -> dict[str, object]:
                    self.region = region
                    return shrunk_500

            with mock.patch.object(fa, "InfoantenasCrawler", _FakeShrunkCrawler):
                rc = fa.main(
                    [
                        "--output",
                        str(out_path),
                        "--preserve-from",
                        str(out_path),
                        "--eliminaciones-output",
                        str(elim_path),
                        "--eliminaciones-mode",
                        "append",
                    ]
                )
            self.assertEqual(rc, 1)
            self.assertEqual(out_path.read_bytes(), initial_antenas_bytes)
            self.assertFalse(elim_path.exists())

    def test_eliminaciones_persistence_merge_cli_and_live_delta_stream(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            target_path = tmp / "eliminaciones.json"
            incoming_path = tmp / "incoming_eliminaciones.json"
            live_dir = tmp / "live"

            # Escaneo 1 histórico
            scan1_rows = [
                {
                    "id": "del-ant:ORANGE ESPAGNE, S.A.U. - 1001",
                    "tipo": "antena",
                    "op": "orange",
                    "opRaw": "ORANGE ESPAGNE, S.A.U.",
                    "codigo": "1001",
                    "antennaId": "ORANGE ESPAGNE, S.A.U. - 1001",
                    "codigoBanda": "",
                    "frecuencia": "",
                    "ubicacion": "MADRID",
                    "prov": "MADRID",
                    "lat": 40.41,
                    "lon": -3.70,
                    "scannedAt": "2026-11-20T10:00:00Z",
                    "fecha": "20/11/2026 11:00:00",
                },
                {
                    "id": "del-freq:ORANGE ESPAGNE, S.A.U. - 1001:REF-1:758.00 - 768.00",
                    "tipo": "frecuencia",
                    "op": "orange",
                    "opRaw": "ORANGE ESPAGNE, S.A.U.",
                    "codigo": "1001",
                    "antennaId": "ORANGE ESPAGNE, S.A.U. - 1001",
                    "codigoBanda": "REF-1",
                    "frecuencia": "758.00 - 768.00",
                    "ubicacion": "MADRID",
                    "prov": "MADRID",
                    "lat": 40.41,
                    "lon": -3.70,
                    "scannedAt": "2026-11-20T10:00:00Z",
                    "fecha": "20/11/2026 11:00:00",
                },
            ]
            w1 = fa._prepare_eliminaciones_writer(
                eliminaciones_output=target_path,
                eliminaciones_mode="replace",
                skip_novedades=False,
                scan_id="scan-1",
                previous_scan_at="2026-11-19T10:00:00Z",
                initial_eliminaciones=scan1_rows,
            )
            assert w1 is not None
            w1([])

            # Escaneo 2 entrante (en archivo separado, simulando merge atómico en CI)
            scan2_rows = [
                {
                    "id": "del-freq:VODAFONE ESPAÑA, S.A.U. - 2002:VF-700:768.00 - 778.00",
                    "tipo": "frecuencia",
                    "op": "vodafone",
                    "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                    "codigo": "2002",
                    "antennaId": "VODAFONE ESPAÑA, S.A.U. - 2002",
                    "codigoBanda": "VF-700",
                    "frecuencia": "768.00 - 778.00",
                    "ubicacion": "VALENCIA",
                    "prov": "VALENCIA",
                    "scannedAt": "2026-11-22T12:00:00Z",
                    "fecha": "22/11/2026 13:00:00",
                }
            ]
            w2 = fa._prepare_eliminaciones_writer(
                eliminaciones_output=incoming_path,
                eliminaciones_mode="replace",
                skip_novedades=False,
                scan_id="scan-2",
                previous_scan_at="2026-11-20T10:00:00Z",
                initial_eliminaciones=scan2_rows,
            )
            assert w2 is not None
            w2([])

            # Merge vía CLI --merge-eliminaciones-from conserva ambos lotes ordenados (scan-2 primero)
            rc = fa.main(
                [
                    "--merge-eliminaciones-from",
                    str(incoming_path),
                    "--eliminaciones-output",
                    str(target_path),
                ]
            )
            self.assertEqual(rc, 0)
            merged = json.loads(target_path.read_text(encoding="utf-8"))
            self.assertEqual(merged["scanId"], "scan-2")
            self.assertEqual(merged["total"], 3)
            self.assertEqual(merged["antenasEliminadas"], 1)
            self.assertEqual(merged["frecuenciasEliminadas"], 2)
            self.assertFalse(merged["isBaselineScan"])
            self.assertEqual(
                [r["id"] for r in merged["eliminaciones"]],
                [
                    "del-freq:VODAFONE ESPAÑA, S.A.U. - 2002:VF-700:768.00 - 778.00",
                    "del-ant:ORANGE ESPAGNE, S.A.U. - 1001",
                    "del-freq:ORANGE ESPAGNE, S.A.U. - 1001:REF-1:758.00 - 768.00",
                ],
            )
            self.assertEqual(merged["eliminaciones"][0]["scanId"], "scan-2")
            self.assertEqual(merged["eliminaciones"][1]["scanId"], "scan-1")

            # LiveDeltaStreamWriter + build_scan_status_payload con bajas en vivo
            stream = fa.LiveDeltaStreamWriter(
                live_dir=live_dir,
                scan_id="scan-live-elim",
                previous_scan_at="2026-11-22T12:00:00Z",
                record_novedades=True,
                mode="reset",
            )
            self.assertTrue(
                stream.record_removed_antennas(
                    {"ORANGE ESPAGNE, S.A.U. - 1001"},
                    scan1_rows,
                )
            )
            stream.record_band_updates([], [], scan2_rows, force_flush=True)
            self.assertEqual(stream.total_eliminaciones, 3)

            tail_doc = json.loads((live_dir / "live-tail.json").read_text(encoding="utf-8"))
            self.assertEqual(
                tail_doc["removedAntennaIds"], ["ORANGE ESPAGNE, S.A.U. - 1001"]
            )
            self.assertEqual(len(tail_doc["eliminaciones"]), 3)

            status_doc = fa.build_scan_status_payload(
                state="running",
                scan_id="scan-live-elim",
                trigger="workflow_dispatch",
                record_novedades=True,
                part="1/2",
                phase="frecuencias",
                started_at="2026-11-22T12:00:00Z",
                census_boxes_visited=239,
                discovered_antennas=10,
                scanned_antennas=5,
                total_antennas=10,
                live_eliminaciones_count=stream.total_eliminaciones,
            )
            self.assertEqual(status_doc["liveEliminacionesCount"], 3)

    def test_verify_missing_antennas_confirms_real_removals_and_restores_glitches_or_errors(
        self,
    ) -> None:
        # 1) Decodificador estricto rechaza vacíos/HTML/errores y acepta FeatureCollection o {}
        with self.assertRaises(ValueError):
            fa.decode_infoantenas_payload_strict(b"")
        with self.assertRaises(ValueError):
            fa.decode_infoantenas_payload_strict(b"   ")
        with self.assertRaises(ValueError):
            fa.decode_infoantenas_payload_strict(b"<html>Error 500</html>")
        with self.assertRaises(ValueError):
            fa.decode_infoantenas_payload_strict(b'{"error":"overloaded"}')
        self.assertEqual(fa.decode_infoantenas_payload_strict(b"{}"), [])
        self.assertEqual(
            fa.decode_infoantenas_payload_strict(
                b'{"type":"FeatureCollection","features":[]}'
            ),
            [],
        )

        # 2) Verificación de 4 escenarios: baja real urbana (1 req), baja real rural (2 req),
        #    reaparición tras fallo transitorio (restaurada), y error de red (preservada)
        def make_feat(op_raw: str, gid: str, lat: float, lon: float, mun: str, prov: str) -> dict[str, object]:
            return {
                "type": "Feature",
                "id": f"{op_raw} - {gid}",
                "geometry": {"type": "Point", "coordinates": [lon, lat]},
                "properties": {
                    "Operador": op_raw,
                    "Gis_ID": gid,
                    "Direccion": f"CL {gid}",
                    "Municipio": mun,
                    "Provincia": prov,
                },
            }

        missing = [
            {
                "id": "ORANGE ESPAGNE, S.A.U. - GONE_URBAN",
                "gid": "GONE_URBAN",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.40,
                "lon": -3.70,
                "dir": "CL U",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["700 MHz"],
                "frecuencias": ["758.00 - 768.00"],
                "concesiones": [{"ref": "GU-1", "freq": "758.00 - 768.00"}],
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - GONE_RURAL",
                "gid": "GONE_RURAL",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 41.90,
                "lon": -1.50,
                "dir": "CL R",
                "mun": "TUDELA",
                "prov": "NAVARRA",
                "bandas": ["800 MHz"],
                "frecuencias": ["832.00 - 842.00"],
                "concesiones": [{"ref": "GR-1", "freq": "832.00 - 842.00"}],
            },
            {
                "id": "VODAFONE ESPAÑA, S.A.U. - GLITCH_BACK",
                "gid": "GLITCH_BACK",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "lat": 37.38,
                "lon": -5.99,
                "dir": "CL G",
                "mun": "SEVILLA",
                "prov": "SEVILLA",
                "bandas": ["900 MHz"],
                "frecuencias": ["945.00 - 955.00"],
                "concesiones": [{"ref": "GB-1", "freq": "945.00 - 955.00"}],
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - ERR_KEEP",
                "gid": "ERR_KEEP",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 43.36,
                "lon": -8.40,
                "dir": "CL E",
                "mun": "A CORUÑA",
                "prov": "A CORUÑA",
                "bandas": ["1800 MHz"],
                "frecuencias": ["1805.10 - 1825.10"],
                "concesiones": [{"ref": "EK-1", "freq": "1805.10 - 1825.10"}],
            },
        ]

        bbox_calls: dict[str, int] = {}

        def fake_verify_fetch(bbox: tuple[float, float, float, float], _zoom: int) -> list[dict[str, object]]:
            mid_lat = (bbox[1] + bbox[3]) / 2.0
            if abs(mid_lat - 40.40) < 0.05:
                bbox_calls["urban"] = bbox_calls.get("urban", 0) + 1
                # Vecina activa presente -> confirma GeoJSON sano y ausencia real de GONE_URBAN en 1 sola consulta
                return [
                    make_feat(
                        "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "NEIGHBOR_1",
                        40.401,
                        -3.701,
                        "MADRID",
                        "MADRID",
                    )
                ]
            if abs(mid_lat - 41.90) < 0.05:
                bbox_calls["rural"] = bbox_calls.get("rural", 0) + 1
                # Zona vacía -> exige 2 confirmaciones limpias consecutivas
                return []
            if abs(mid_lat - 37.38) < 0.05:
                bbox_calls["glitch"] = bbox_calls.get("glitch", 0) + 1
                return [
                    make_feat(
                        "VODAFONE ESPAÑA, S.A.U.",
                        "GLITCH_BACK",
                        37.38,
                        -5.99,
                        "SEVILLA",
                        "SEVILLA",
                    )
                ]
            if abs(mid_lat - 43.36) < 0.05:
                bbox_calls["err"] = bbox_calls.get("err", 0) + 1
                raise TimeoutError("MINETUR timeout durante verificación")
            raise AssertionError(f"Bbox inesperada: {bbox}")

        clock = FakeClock()
        crawler = fa.InfoantenasCrawler(
            delay_seconds=0.0,
            fetch_fn=fake_verify_fetch,
            sleep_fn=clock.sleep,
            clock_fn=clock.time,
        )
        restored, confirmed = crawler.verify_missing_antennas(missing)
        self.assertEqual(
            confirmed,
            {
                "ORANGE ESPAGNE, S.A.U. - GONE_URBAN",
                "ORANGE ESPAGNE, S.A.U. - GONE_RURAL",
            },
        )
        self.assertEqual(
            sorted(r["id"] for r in restored),
            [
                "TELEFONICA MOVILES ESPAÑA, S.A.U. - ERR_KEEP",
                "VODAFONE ESPAÑA, S.A.U. - GLITCH_BACK",
            ],
        )
        self.assertEqual(bbox_calls["urban"], 1)
        self.assertEqual(bbox_calls["rural"], 2)
        self.assertEqual(bbox_calls["glitch"], 1)
        self.assertEqual(bbox_calls["err"], 2)

        # Límite de seguridad max_verify: si supera el umbral preserva todas sin hacer llamadas
        restored_cap, confirmed_cap = crawler.verify_missing_antennas(
            missing, max_verify=2
        )
        self.assertEqual(len(restored_cap), 4)
        self.assertEqual(confirmed_cap, set())

        # 3) Integración en main() (censo nacional): la baja confirmada se quita de antenas.json
        #    (total, operators, provinces, antenas) + live removedAntennaIds + eliminaciones.json,
        #    mientras que la antena reaparecida se conserva intacta con sus bandas previas
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            ant_path = tmp / "antenas.json"
            elim_path = tmp / "eliminaciones.json"
            live_dir = tmp / "live"

            prior_records = [
                {
                    "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - STAY_1",
                    "gid": "STAY_1",
                    "op": "movistar",
                    "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                    "lat": 40.42,
                    "lon": -3.71,
                    "dir": "CL S",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "bandas": ["700 MHz"],
                    "frecuencias": ["778.00 - 788.00"],
                    "concesiones": [{"ref": "S-1", "freq": "778.00 - 788.00"}],
                    "bandsScannedAt": "2026-11-22T10:00:00Z",
                },
                missing[0],  # GONE_URBAN -> baja real confirmada
                missing[2],  # GLITCH_BACK -> reaparece en verificación -> restaurada
            ]
            prior_ds = fa.build_dataset(
                prior_records,
                crawl_stats={"requestsCount": 5, "isPartialSeed": False},
                updated_at="2026-11-22T10:00:00Z",
            )
            fa.write_compact_dataset(prior_ds, ant_path)

            class _FakeNationalVerifyCrawler(fa.InfoantenasCrawler):
                def __init__(self, **kwargs: object) -> None:
                    super().__init__(
                        delay_seconds=0.0,
                        fetch_fn=fake_verify_fetch,
                        sleep_fn=clock.sleep,
                        clock_fn=clock.time,
                    )

                def crawl(self, region: str = "all") -> dict[str, object]:
                    self.requests_count = 10
                    return fa.build_dataset(
                        [
                            {
                                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - STAY_1",
                                "gid": "STAY_1",
                                "op": "movistar",
                                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                                "lat": 40.42,
                                "lon": -3.71,
                                "dir": "CL S",
                                "mun": "MADRID",
                                "prov": "MADRID",
                            }
                        ],
                        crawl_stats={
                            "requestsCount": 10,
                            "durationSeconds": 1.0,
                            "gridBoxesVisited": 1,
                            "isPartialSeed": region != "all",
                        },
                        updated_at="2026-11-23T10:00:00Z",
                    )

            with mock.patch.object(fa, "InfoantenasCrawler", _FakeNationalVerifyCrawler):
                rc = fa.main(
                    [
                        "--region",
                        "all",
                        "--output",
                        str(ant_path),
                        "--preserve-from",
                        str(ant_path),
                        "--eliminaciones-output",
                        str(elim_path),
                        "--eliminaciones-mode",
                        "reset",
                        "--live-dir",
                        str(live_dir),
                        "--live-mode",
                        "reset",
                        "--scan-id",
                        "scan-verify-1",
                    ]
                )
            self.assertEqual(rc, 0)
            final_ds = json.loads(ant_path.read_text(encoding="utf-8"))
            self.assertEqual(final_ds["total"], 2)
            self.assertEqual(
                sorted(a["id"] for a in final_ds["antenas"]),
                [
                    "TELEFONICA MOVILES ESPAÑA, S.A.U. - STAY_1",
                    "VODAFONE ESPAÑA, S.A.U. - GLITCH_BACK",
                ],
            )
            self.assertEqual(final_ds["operators"]["orange"]["count"], 0)
            self.assertEqual(final_ds["operators"]["vodafone"]["count"], 1)
            self.assertEqual(final_ds["operators"]["movistar"]["count"], 1)
            by_id_final = {a["id"]: a for a in final_ds["antenas"]}
            glitch_rec = by_id_final["VODAFONE ESPAÑA, S.A.U. - GLITCH_BACK"]
            self.assertNotIn("bandas", glitch_rec)
            self.assertEqual(
                fa.hydrate_record_rf_fields(glitch_rec)["bandas"],
                ["900 MHz"],
            )

            elim_doc = json.loads(elim_path.read_text(encoding="utf-8"))
            self.assertEqual(elim_doc["antenasEliminadas"], 1)
            self.assertEqual(elim_doc["frecuenciasEliminadas"], 1)
            self.assertEqual(
                [r["id"] for r in elim_doc["eliminaciones"]],
                [
                    "del-ant:ORANGE ESPAGNE, S.A.U. - GONE_URBAN",
                    "del-freq:ORANGE ESPAGNE, S.A.U. - GONE_URBAN:GU-1:758.00 - 768.00",
                ],
            )

            tail_doc = json.loads((live_dir / "live-tail.json").read_text(encoding="utf-8"))
            self.assertEqual(
                tail_doc["removedAntennaIds"],
                ["ORANGE ESPAGNE, S.A.U. - GONE_URBAN"],
            )

    def test_parallel_empty_verification_waits_for_soft_anomaly_window_and_lost_merged_gid_rescans(
        self,
    ) -> None:
        # 1) Si desaparece un sub-GID fusionado, preserve_bands_in_records omite bandsScannedAt
        #    para forzar el re-escaneo y purgar las concesiones del sub-emplazamiento desaparecido
        prior = {
            "antenas": [
                {
                    "id": "VODAFONE ESPAÑA, S.A.U. - 65660",
                    "gid": "65660",
                    "mergedGids": ["65660", "065660"],
                    "op": "vodafone",
                    "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                    "bandas": ["700 MHz", "800 MHz"],
                    "frecuencias": ["768.00 - 778.00", "842.00 - 852.00"],
                    "concesiones": [
                        {"ref": "V-1", "freq": "768.00 - 778.00"},
                        {"ref": "V-2", "freq": "842.00 - 852.00"},
                    ],
                    "bandsScannedAt": "2026-11-22T10:00:00Z",
                }
            ]
        }
        shrunk_record = [
            {
                "id": "VODAFONE ESPAÑA, S.A.U. - 65660",
                "gid": "65660",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
            }
        ]
        fa.preserve_bands_in_records(shrunk_record, prior)
        self.assertEqual(shrunk_record[0]["bandas"], ["700 MHz", "800 MHz"])
        self.assertNotIn("bandsScannedAt", shrunk_record[0])
        self.assertTrue(shrunk_record[0].get("_forceBandRescan"))

        # 2) En modo paralelo, si hubo una ráfaga de anomalías reciente justo antes de la ola
        #    de verificación calmada, espera a que expire la ventana y confirma la baja real
        empty_table_html = """
        <html><body>
          <h2>CARACTERISTICAS T&Eacute;CNICAS</h2>
          <table>
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
          </table>
        </body></html>
        """
        old_ts = "2026-11-21T09:55:16Z"
        ds = {
            "updatedAt": old_ts,
            "sourceUrl": fa.PORTAL_SOURCE_URL,
            "total": 1,
            "crawlStats": {"requestsCount": 1},
            "operators": {},
            "provinces": [],
            "antenas": [
                {
                    "id": "ORANGE ESPAGNE, S.A.U. - WAIT_VERIFY",
                    "gid": "WAIT_VERIFY",
                    "op": "orange",
                    "opRaw": "ORANGE ESPAGNE, S.A.U.",
                    "lat": 40.40,
                    "lon": -3.70,
                    "dir": "CL W",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "bandas": ["700 MHz"],
                    "frecuencias": ["758.00 - 768.00"],
                    "concesiones": [{"ref": "WV-1", "freq": "758.00 - 768.00"}],
                    "bandsScannedAt": old_ts,
                }
            ],
        }
        clock = FakeClock()
        enricher = fa.BandEnricher(
            delay_seconds=0.0,
            workers=2,
            rescan_since="2026-11-22T23:00:00Z",
            record_novedades=True,
            fetch_fn=lambda _gid: empty_table_html,
            sleep_fn=clock.sleep,
            clock_fn=clock.time,
        )
        for _ in range(3):
            enricher._http_client.record_soft_anomaly(clock_fn=clock.time)
        enricher.enrich_dataset(ds)

        self.assertEqual(ds["antenas"][0]["bandas"], [])
        self.assertEqual(ds["antenas"][0]["frecuencias"], [])
        self.assertEqual(ds["antenas"][0]["concesiones"], [])
        self.assertEqual(enricher.verified_empty_removals_count, 1)
        self.assertEqual(len(enricher.discovered_eliminaciones), 1)

    def test_fuse_same_operator_exact_coords_all_operators_and_pipeline(self) -> None:
        # 1) Misma coordenada exacta para Telefónica (movistar), Orange (orange nativo + nativo),
        #    DIGI (digi) y Otros (misma razón social fusiona; distinta razón social NO fusiona).
        # 2) Coordenadas distintas cercanas (~0.5 m / ~5 m / ~10 m) de Orange o Telefónica NO fusionan.
        records = [
            # Telefónica par exacto (0600001 debe ganar sobre 600001)
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 600001",
                "gid": "600001",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 38.873417,
                "lon": -6.973722,
                "dir": "CL ENRIQUE SEGURA OTAÑO, 7",
                "mun": "BADAJOZ",
                "prov": "BADAJOZ",
                "bandas": ["3500 MHz"],
                "frecuencias": ["3460.00 - 3600.00"],
                "concesiones": [{"ref": "MV-3500", "freq": "3460.00 - 3600.00"}],
                "bandsScannedAt": "2026-11-23T23:51:38Z",
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 0600001",
                "gid": "0600001",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 38.873417,
                "lon": -6.973722,
                "dir": "CL Enrique Segura Otaño, 7",
                "mun": "BADAJOZ",
                "prov": "BADAJOZ",
                "bandas": ["700 MHz", "800 MHz"],
                "frecuencias": ["778.00 - 788.00", "852.00 - 862.00"],
                "concesiones": [
                    {"ref": "MV-700", "freq": "778.00 - 788.00"},
                    {"ref": "MV-800", "freq": "852.00 - 862.00"},
                ],
                "bandsScannedAt": "2026-11-23T23:59:28Z",
            },
            # Telefónica distinta coordenada (~0.55 m): JAMÁS se fusiona
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 0600099",
                "gid": "0600099",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 38.873422,
                "lon": -6.973722,
                "dir": "CL Enrique Segura Otaño, 9",
                "mun": "BADAJOZ",
                "prov": "BADAJOZ",
                "bandas": ["900 MHz"],
                "frecuencias": ["935.10 - 949.90"],
                "concesiones": [{"ref": "MV-900", "freq": "935.10 - 949.90"}],
                "bandsScannedAt": "2026-11-23T23:59:28Z",
            },
            # Orange nativo trío exacto (GALR0044A + GALR0044C + GALR0044D)
            {
                "id": "ORANGE ESPAGNE, S.A.U. - GALR0044C",
                "gid": "GALR0044C",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 43.353278,
                "lon": -8.423861,
                "dir": "CL COPÉRNICO, 6",
                "mun": "A CORUÑA",
                "prov": "A CORUÑA",
                "bandas": ["800 MHz", "900 MHz"],
                "frecuencias": ["832.00 - 842.00", "925.10 - 935.10"],
                "concesiones": [
                    {"ref": "OR-800", "freq": "832.00 - 842.00"},
                    {"ref": "OR-900", "freq": "925.10 - 935.10"},
                ],
                "bandsScannedAt": "2026-11-23T23:48:03Z",
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - GALR0044A",
                "gid": "GALR0044A",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 43.353278,
                "lon": -8.423861,
                "dir": "CL COPERNICO, 6",
                "mun": "A CORUÑA",
                "prov": "A CORUÑA",
                "bandas": ["700 MHz", "900 MHz"],
                "frecuencias": ["758.00 - 768.00", "925.10 - 935.10"],
                "concesiones": [
                    {"ref": "OR-700", "freq": "758.00 - 768.00"},
                    {"ref": "OR-900", "freq": "925.10 - 935.10"},
                ],
                "bandsScannedAt": "2026-11-23T23:48:05Z",
            },
            # Orange nativo distinta coordenada (~20.2 m, >= 18 m): NO se fusiona
            {
                "id": "ORANGE ESPAGNE, S.A.U. - GALR0044Z",
                "gid": "GALR0044Z",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 43.353460,
                "lon": -8.423861,
                "dir": "CL COPERNICO, 8",
                "mun": "A CORUÑA",
                "prov": "A CORUÑA",
                "bandas": ["1800 MHz"],
                "frecuencias": ["1859.90 - 1879.90"],
                "concesiones": [{"ref": "OR-1800", "freq": "1859.90 - 1879.90"}],
                "bandsScannedAt": "2026-11-23T23:48:05Z",
            },
            # DIGI par exacto
            {
                "id": "DS MOBILE NETWORKS, S.L. - 2807001",
                "gid": "2807001",
                "op": "digi",
                "opRaw": "DS MOBILE NETWORKS, S.L.",
                "lat": 40.420000,
                "lon": -3.700000,
                "dir": "CL ALCALA 100",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["1800 MHz"],
                "frecuencias": ["1840.00 - 1850.00"],
                "concesiones": [{"ref": "DG-1800", "freq": "1840.00 - 1850.00"}],
                "bandsScannedAt": "2026-11-23T23:40:00Z",
            },
            {
                "id": "DS MOBILE NETWORKS, S.L. - 2807002",
                "gid": "2807002",
                "op": "digi",
                "opRaw": "DS MOBILE NETWORKS, S.L.",
                "lat": 40.420000,
                "lon": -3.700000,
                "dir": "CL ALCALA 100",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["3500 MHz"],
                "frecuencias": ["3500.00 - 3520.00"],
                "concesiones": [{"ref": "DG-3500", "freq": "3500.00 - 3520.00"}],
                "bandsScannedAt": "2026-11-23T23:45:00Z",
            },
            # Otros: misma razón social en misma coord exacta -> SÍ fusiona; distinta razón social -> NO fusiona
            {
                "id": "TELE CARAVACA, S.L - OTR001",
                "gid": "OTR001",
                "op": "otros",
                "opRaw": "TELE CARAVACA, S.L",
                "lat": 41.390000,
                "lon": 2.160000,
                "dir": "TORRE COLLSEROLA",
                "mun": "BARCELONA",
                "prov": "BARCELONA",
                "bandas": ["900 MHz"],
                "frecuencias": ["920.00 - 925.00"],
                "concesiones": [{"ref": "RT-1", "freq": "920.00 - 925.00"}],
                "bandsScannedAt": "2026-11-23T23:40:00Z",
            },
            {
                "id": "TELE CARAVACA, S.L - OTR002",
                "gid": "OTR002",
                "op": "otros",
                "opRaw": "TELE CARÁVACA, S.L",
                "lat": 41.390000,
                "lon": 2.160000,
                "dir": "TORRE COLLSEROLA",
                "mun": "BARCELONA",
                "prov": "BARCELONA",
                "bandas": ["1800 MHz"],
                "frecuencias": ["1800.00 - 1805.00"],
                "concesiones": [{"ref": "RT-2", "freq": "1800.00 - 1805.00"}],
                "bandsScannedAt": "2026-11-23T23:42:00Z",
            },
            {
                "id": "TELEAST DIGITAL, SL - OTR003",
                "gid": "OTR003",
                "op": "otros",
                "opRaw": "TELEAST DIGITAL, SL",
                "lat": 41.390000,
                "lon": 2.160000,
                "dir": "TORRE COLLSEROLA",
                "mun": "BARCELONA",
                "prov": "BARCELONA",
                "bandas": ["2600 MHz"],
                "frecuencias": ["2600.00 - 2610.00"],
                "concesiones": [{"ref": "TA-1", "freq": "2600.00 - 2610.00"}],
                "bandsScannedAt": "2026-11-23T23:43:00Z",
            },
        ]

        ds = fa.build_dataset(
            records,
            crawl_stats={"requestsCount": 1, "durationSeconds": 0.1, "gridBoxesVisited": 1, "subdividedBoxes": 0, "zoomParam": 7, "delaySeconds": 0.0},
            updated_at="2026-11-24T00:00:00Z",
        )
        # 11 iniciales - 4 duplicados exactos (1 Movistar + 1 Orange + 1 DIGI + 1 Tele Caravaca) = 7
        self.assertEqual(ds["total"], 7)
        self.assertEqual(ds["crawlStats"]["exactCoordFusedDuplicates"], 4)
        self.assertEqual(ds["operators"]["movistar"]["count"], 2)
        self.assertEqual(ds["operators"]["orange"]["count"], 2)
        self.assertEqual(ds["operators"]["digi"]["count"], 1)
        self.assertEqual(ds["operators"]["otros"]["count"], 2)

        by_gid = {a["gid"]: a for a in ds["antenas"]}
        mov = by_gid["0600001"]
        self.assertEqual(mov["mergedGids"], ["0600001", "600001"])
        self.assertEqual(mov["bandas"], ["700 MHz", "800 MHz", "3500 MHz"])
        self.assertEqual(len(mov["concesiones"]), 3)
        self.assertEqual(mov["bandsScannedAt"], "2026-11-23T23:51:38Z")
        self.assertNotIn("mergedGids", by_gid["0600099"])

        ora = by_gid["GALR0044A"]
        self.assertEqual(ora["mergedGids"], ["GALR0044A", "GALR0044C"])
        self.assertEqual(ora["bandas"], ["700 MHz", "800 MHz", "900 MHz"])
        self.assertEqual(len(ora["concesiones"]), 3)
        self.assertNotIn("mergedGids", by_gid["GALR0044Z"])

        digi = by_gid["2807001"]
        self.assertEqual(digi["mergedGids"], ["2807001", "2807002"])
        self.assertEqual(digi["bandas"], ["1800 MHz", "3500 MHz"])

        self.assertEqual(by_gid["OTR001"]["mergedGids"], ["OTR001", "OTR002"])
        self.assertEqual(by_gid["OTR001"]["bandas"], ["900 MHz", "1800 MHz"])
        self.assertNotIn("mergedGids", by_gid["OTR003"])

        # Idempotencia completa
        ds2 = fa.build_dataset(
            ds["antenas"],
            crawl_stats=ds["crawlStats"],
            updated_at=ds["updatedAt"],
        )
        self.assertEqual(ds2["total"], ds["total"])
        self.assertEqual(ds2["crawlStats"]["exactCoordFusedDuplicates"], 4)

        # Compatibilidad con prior sin fusionar: cero bajas falsas, cero novedades falsas y preservación de bandas
        unfused_prior = {"updatedAt": "2026-11-23T00:00:00Z", "antenas": records}
        prior_idx = fa.build_prior_antenna_index(unfused_prior)
        ant_novs, new_ids = fa.diff_new_antennas(ds["antenas"], prior_idx)
        ant_elims, rem_ids = fa.diff_removed_antennas(ds["antenas"], prior_idx)
        self.assertEqual(ant_novs, [])
        self.assertEqual(new_ids, set())
        self.assertEqual(ant_elims, [])
        self.assertEqual(rem_ids, set())

        # Preservación de bandas desde prior sin fusionar sobre censo recién rastreado sin bandas
        stripped = [
            {k: v for k, v in a.items() if k not in ("bandas", "frecuencias", "concesiones", "bandsScannedAt")}
            for a in ds["antenas"]
        ]
        restored = fa.preserve_bands_in_records(stripped, prior_idx)
        self.assertEqual(restored, 7)
        stripped_by_gid = {a["gid"]: a for a in stripped}
        self.assertEqual(stripped_by_gid["0600001"]["bandas"], ["700 MHz", "800 MHz", "3500 MHz"])
        self.assertEqual(stripped_by_gid["GALR0044A"]["bandas"], ["700 MHz", "800 MHz", "900 MHz"])

        # Si uno de los miembros fusionados aún no tiene bandas, se omiten para forzar BandEnricher sobre todos los mergedGids
        partial_fused, partial_cnt = fa.fuse_same_operator_exact_coords([
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2801",
                "gid": "2801",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.41,
                "lon": -3.70,
                "dir": "CL A",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["800 MHz"],
                "frecuencias": ["852.00 - 862.00"],
                "concesiones": [{"ref": "M1", "freq": "852.00 - 862.00"}],
                "bandsScannedAt": "2026-11-23T12:00:00Z",
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2802",
                "gid": "2802",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.41,
                "lon": -3.70,
                "dir": "CL A",
                "mun": "MADRID",
                "prov": "MADRID",
            },
        ])
        self.assertEqual(partial_cnt, 1)
        self.assertEqual(len(partial_fused), 1)
        self.assertEqual(partial_fused[0]["mergedGids"], ["2801", "2802"])
        self.assertNotIn("bandas", partial_fused[0])
        self.assertNotIn("bandsScannedAt", partial_fused[0])

        # BandEnricher consulta ambos GIDs de una estación Telefónica fusionada y une sus bandas
        html_by_gid = {
            "2801": """<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M1</td><td>852.00 - 862.00</td></tr>
            </table></body></html>""",
            "2802": """<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M2</td><td>3460.00 - 3600.00</td></tr>
            </table></body></html>""",
        }
        partial_ds = {"updatedAt": "2026-11-24T00:00:00Z", "crawlStats": {}, "antenas": partial_fused}
        fa.enrich_dataset_bands(
            partial_ds,
            delay_seconds=0.0,
            workers=1,
            fetch_fn=lambda g: html_by_gid[g],
            sleep_fn=lambda _: None,
        )
        self.assertEqual(partial_ds["antenas"][0]["bandas"], ["800 MHz", "3500 MHz"])
        self.assertEqual(len(partial_ds["antenas"][0]["concesiones"]), 2)

        # En flujo en vivo durante censo, duplicados de misma operadora y misma coordenada exacta
        # contra prior o intra-lote NO emiten altas provisionales fantasma
        captured_prov: list[dict[str, Any]] = []

        class _CaptureStream:
            def record_provisional_new_antennas(
                self, ants: list[dict[str, Any]], novs: list[dict[str, Any]]
            ) -> bool:
                captured_prov.extend(ants)
                return True

        crawler = fa.InfoantenasCrawler(
            delay_seconds=0.0,
            prior_index=prior_idx,
            record_novedades=True,
            live_stream=_CaptureStream(),  # type: ignore[arg-type]
        )
        crawler._ingest_features(
            [
                # Misma coord exacta que Telefónica 0600001 en prior -> suprimida
                {
                    "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 0600001_EXTRA",
                    "geometry": {"type": "Point", "coordinates": [-6.973722, 38.873417]},
                    "properties": {
                        "Gis_ID": "0600001_EXTRA",
                        "Gis_Codigo": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 0600001_EXTRA",
                        "Gis_Latitud": "38.873417",
                        "Gis_Longitud": "-6.973722",
                        "Dirección": "CL Enrique Segura Otaño, 7. BADAJOZ, BADAJOZ",
                    },
                },
                # Dos nuevas Orange en una coord exacta nueva -> solo emite la 1.ª provisional
                {
                    "id": "ORANGE ESPAGNE, S.A.U. - NEWORA1",
                    "geometry": {"type": "Point", "coordinates": [-3.650000, 40.500000]},
                    "properties": {
                        "Gis_ID": "NEWORA1",
                        "Gis_Codigo": "ORANGE ESPAGNE, S.A.U. - NEWORA1",
                        "Gis_Latitud": "40.500000",
                        "Gis_Longitud": "-3.650000",
                        "Dirección": "CL NUEVA 1. MADRID, MADRID",
                    },
                },
                {
                    "id": "ORANGE ESPAGNE, S.A.U. - NEWORA2",
                    "geometry": {"type": "Point", "coordinates": [-3.650000, 40.500000]},
                    "properties": {
                        "Gis_ID": "NEWORA2",
                        "Gis_Codigo": "ORANGE ESPAGNE, S.A.U. - NEWORA2",
                        "Gis_Latitud": "40.500000",
                        "Gis_Longitud": "-3.650000",
                        "Dirección": "CL NUEVA 1. MADRID, MADRID",
                    },
                },
            ]
        )
        self.assertEqual([a["gid"] for a in captured_prov], ["NEWORA1"])

    def test_telefonica_n78_exact_coords_not_fused_and_dynamic_split(self) -> None:
        # 1) Dos Telefónica en la misma coordenada exacta donde AMBAS tienen N78 (3500 MHz) -> NO se fusionan
        # 2) Tres Telefónica en la misma coordenada exacta donde 2 tienen N78 y 1 no -> NO se fusionan
        # 3) Dos Telefónica en la misma coordenada exacta donde solo 1 tiene N78 -> SÍ se fusionan
        # 4) Dos Orange en la misma coordenada exacta donde AMBAS tienen N78 -> SÍ se fusionan (regla exclusiva de Telefónica)
        records = [
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2811896",
                "gid": "2811896",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.419803,
                "lon": -3.706108,
                "dir": "PZ Callao, 00001",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["2600 MHz", "3500 MHz"],
                "frecuencias": ["2620.00 - 2640.00", "3460.00 - 3600.00"],
                "concesiones": [
                    {"ref": "M M -2503308", "freq": "2620.00 - 2640.00"},
                    {"ref": "M M -2503307", "freq": "3460.00 - 3600.00"},
                ],
                "bandsScannedAt": "2026-11-25T12:00:00Z",
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2811897",
                "gid": "2811897",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.419803,
                "lon": -3.706108,
                "dir": "CL Preciados, 00032",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["2600 MHz", "3500 MHz"],
                "frecuencias": ["2620.00 - 2640.00", "3460.00 - 3600.00"],
                "concesiones": [
                    {"ref": "M M -2600525", "freq": "2620.00 - 2640.00"},
                    {"ref": "M M -2600524", "freq": "3460.00 - 3600.00"},
                ],
                "bandsScannedAt": "2026-11-25T12:00:00Z",
            },
            # Trío Telefónica con 2 N78 + 1 sin N78 -> NO se fusionan
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2890001",
                "gid": "2890001",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.450000,
                "lon": -3.690000,
                "dir": "PASEO CASTELLANA 10",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["800 MHz", "3500 MHz"],
                "frecuencias": ["852.00 - 862.00", "3460.00 - 3600.00"],
                "concesiones": [{"ref": "M1", "freq": "3460.00 - 3600.00"}],
                "bandsScannedAt": "2026-11-25T12:00:00Z",
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2890002",
                "gid": "2890002",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.450000,
                "lon": -3.690000,
                "dir": "PASEO CASTELLANA 10",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["3500 MHz"],
                "frecuencias": ["3500.00 - 3600.00"],
                "concesiones": [{"ref": "M2", "freq": "3500.00 - 3600.00"}],
                "bandsScannedAt": "2026-11-25T12:00:00Z",
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2890003",
                "gid": "2890003",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.450000,
                "lon": -3.690000,
                "dir": "PASEO CASTELLANA 10",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["1800 MHz"],
                "frecuencias": ["1805.10 - 1825.10"],
                "concesiones": [{"ref": "M3", "freq": "1805.10 - 1825.10"}],
                "bandsScannedAt": "2026-11-25T12:00:00Z",
            },
            # Pareja Telefónica donde solo 1 tiene N78 -> SÍ se fusiona
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2891001",
                "gid": "2891001",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.460000,
                "lon": -3.680000,
                "dir": "CL SERRANO 50",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["700 MHz", "800 MHz"],
                "frecuencias": ["778.00 - 788.00", "852.00 - 862.00"],
                "concesiones": [{"ref": "M4", "freq": "778.00 - 788.00"}],
                "bandsScannedAt": "2026-11-25T12:00:00Z",
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2891002",
                "gid": "2891002",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.460000,
                "lon": -3.680000,
                "dir": "CL SERRANO 50",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["3500 MHz"],
                "frecuencias": ["3460.00 - 3600.00"],
                "concesiones": [{"ref": "M5", "freq": "3460.00 - 3600.00"}],
                "bandsScannedAt": "2026-11-25T12:00:00Z",
            },
            # Pareja Orange donde AMBAS tienen N78 -> SÍ se fusiona (la excepción aplica solo a Telefónica)
            {
                "id": "ORANGE ESPAGNE, S.A.U. - MADR9001A",
                "gid": "MADR9001A",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.470000,
                "lon": -3.670000,
                "dir": "CL VELAZQUEZ 10",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["3500 MHz"],
                "frecuencias": ["3600.00 - 3700.00"],
                "concesiones": [{"ref": "OR1", "freq": "3600.00 - 3700.00"}],
                "bandsScannedAt": "2026-11-25T12:00:00Z",
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - MADR9001B",
                "gid": "MADR9001B",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.470000,
                "lon": -3.670000,
                "dir": "CL VELAZQUEZ 10",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["3500 MHz"],
                "frecuencias": ["3600.00 - 3700.00"],
                "concesiones": [{"ref": "OR2", "freq": "3600.00 - 3700.00"}],
                "bandsScannedAt": "2026-11-25T12:00:00Z",
            },
        ]

        ds = fa.build_dataset(
            records,
            crawl_stats={
                "requestsCount": 1,
                "durationSeconds": 0.1,
                "gridBoxesVisited": 1,
                "subdividedBoxes": 0,
                "zoomParam": 7,
                "delaySeconds": 0.0,
            },
            updated_at="2026-11-25T12:15:00Z",
        )
        # 9 iniciales - 2 fusiones (1 pareja Movistar complementaria + 1 pareja Orange N78) = 7
        self.assertEqual(ds["total"], 7)
        self.assertEqual(ds["crawlStats"]["exactCoordFusedDuplicates"], 2)
        self.assertEqual(ds["operators"]["movistar"]["count"], 6)
        self.assertEqual(ds["operators"]["orange"]["count"], 1)
        self.assertFalse(fa._needs_exact_coord_fusion(ds["antenas"]))

        by_gid = {a["gid"]: a for a in ds["antenas"]}
        self.assertIn("2811896", by_gid)
        self.assertIn("2811897", by_gid)
        self.assertNotIn("mergedGids", by_gid["2811896"])
        self.assertNotIn("mergedGids", by_gid["2811897"])
        self.assertIn("2890001", by_gid)
        self.assertIn("2890002", by_gid)
        self.assertIn("2890003", by_gid)
        self.assertEqual(by_gid["2891001"]["mergedGids"], ["2891001", "2891002"])
        self.assertEqual(by_gid["MADR9001A"]["mergedGids"], ["MADR9001A", "MADR9001B"])

        # Escaneo posterior de censo sin bandas contra prior ya separado:
        # mantiene separadas las 2 Telefónica N78 gracias a `prior_index`
        prior_idx = fa.build_prior_antenna_index(ds)
        raw_census_only = [
            {
                k: v
                for k, v in r.items()
                if k not in ("bandas", "frecuencias", "concesiones", "bandsScannedAt")
            }
            for r in records
        ]
        ds_recrawl = fa.build_dataset(
            raw_census_only,
            crawl_stats={
                "requestsCount": 1,
                "durationSeconds": 0.1,
                "gridBoxesVisited": 1,
                "subdividedBoxes": 0,
                "zoomParam": 7,
                "delaySeconds": 0.0,
            },
            updated_at="2026-11-26T00:00:00Z",
            prior_index=prior_idx,
        )
        self.assertEqual(ds_recrawl["total"], 7)
        self.assertEqual(ds_recrawl["crawlStats"]["exactCoordFusedDuplicates"], 2)
        recrawl_gids = {a["gid"] for a in ds_recrawl["antenas"]}
        self.assertIn("2811896", recrawl_gids)
        self.assertIn("2811897", recrawl_gids)

        # BandEnricher divide automáticamente una Telefónica fusionada si descubre que ambos GIDs tienen N78,
        # sin emitir bajas falsas de frecuencia y restaurando metadatos originales
        fused_mov_ds = {
            "updatedAt": "2026-11-25T12:00:00Z",
            "total": 1,
            "crawlStats": {"exactCoordFusedDuplicates": 1, "bandsPopulatedCount": 1},
            "operators": {},
            "provinces": [],
            "antenas": [
                {
                    "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2891001",
                    "gid": "2891001",
                    "op": "movistar",
                    "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                    "lat": 40.460000,
                    "lon": -3.680000,
                    "dir": "CL SERRANO 50",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "mergedGids": ["2891001", "2891002"],
                    "bandas": ["700 MHz", "3500 MHz"],
                    "frecuencias": ["778.00 - 788.00", "3460.00 - 3600.00"],
                    "concesiones": [
                        {"ref": "M4", "freq": "778.00 - 788.00"},
                        {"ref": "M5", "freq": "3460.00 - 3600.00"},
                    ],
                    "bandsScannedAt": "2026-11-25T10:00:00Z",
                }
            ],
        }
        raw_lookup = {
            ("movistar", "2891001"): {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2891001",
                "gid": "2891001",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.460000,
                "lon": -3.680000,
                "dir": "CL SERRANO 50",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            ("movistar", "2891002"): {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2891002",
                "gid": "2891002",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.460000,
                "lon": -3.680000,
                "dir": "CL SERRANO 52 (SMALL CELL)",
                "mun": "MADRID",
                "prov": "MADRID",
            },
        }
        split_html = {
            "2891001": """<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M4</td><td>778.00 - 788.00</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M6</td><td>3460.00 - 3600.00</td></tr>
            </table></body></html>""",
            "2891002": """<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M5</td><td>3460.00 - 3600.00</td></tr>
            </table></body></html>""",
        }
        split_enricher = fa.BandEnricher(
            delay_seconds=0.0,
            workers=1,
            rescan_since="2026-11-25T11:00:00Z",
            raw_records_by_op_gid=raw_lookup,
            record_novedades=True,
            fetch_fn=lambda g: split_html[g],
            sleep_fn=lambda _: None,
        )
        split_enricher.enrich_dataset(fused_mov_ds)
        self.assertEqual(fused_mov_ds["total"], 2)
        self.assertEqual(fused_mov_ds["crawlStats"]["exactCoordFusedDuplicates"], 0)
        self.assertEqual(fused_mov_ds["operators"]["movistar"]["count"], 2)
        self.assertEqual(split_enricher.discovered_eliminaciones, [])
        self.assertEqual(len(split_enricher.discovered_novedades), 1)
        self.assertEqual(split_enricher.discovered_novedades[0]["codigoBanda"], "M6")
        split_by_gid = {a["gid"]: a for a in fused_mov_ds["antenas"]}
        self.assertEqual(split_by_gid["2891001"]["bandas"], ["700 MHz", "3500 MHz"])
        self.assertEqual(split_by_gid["2891002"]["bandas"], ["3500 MHz"])
        self.assertEqual(split_by_gid["2891002"]["dir"], "CL SERRANO 52 (SMALL CELL)")
        self.assertNotIn("mergedGids", split_by_gid["2891001"])
        self.assertNotIn("mergedGids", split_by_gid["2891002"])

        # Si en un re-escaneo posterior una de las dos pierde N78, vuelven a fusionarse automáticamente
        refuse_html = {
            "2891001": """<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M4</td><td>778.00 - 788.00</td></tr>
            </table></body></html>""",
            "2891002": split_html["2891002"],
        }
        refuse_enricher = fa.BandEnricher(
            delay_seconds=0.0,
            workers=1,
            rescan_since="2099-01-01T00:00:00Z",
            record_novedades=False,
            fetch_fn=lambda g: refuse_html[g],
            sleep_fn=lambda _: None,
        )
        refuse_enricher.enrich_dataset(fused_mov_ds)
        self.assertEqual(fused_mov_ds["total"], 1)
        self.assertEqual(fused_mov_ds["crawlStats"]["exactCoordFusedDuplicates"], 1)
        self.assertEqual(fused_mov_ds["antenas"][0]["mergedGids"], ["2891001", "2891002"])

        # Desfusión frente a un prior previamente fusionado: preserve_bands_in_records no contamina
        # y _diff_record_removed_frequencies no genera bajas falsas
        fused_prior_idx = fa.build_prior_antenna_index(
            {
                "updatedAt": "2026-11-24T00:00:00Z",
                "antenas": [
                    {
                        "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2811896",
                        "gid": "2811896",
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "lat": 40.419803,
                        "lon": -3.706108,
                        "dir": "PZ Callao, 00001",
                        "mun": "MADRID",
                        "prov": "MADRID",
                        "mergedGids": ["2811896", "2811897"],
                        "bandas": ["2600 MHz", "3500 MHz"],
                        "frecuencias": ["2620.00 - 2640.00", "3460.00 - 3600.00"],
                        "concesiones": [
                            {"ref": "M M -2503308", "freq": "2620.00 - 2640.00"},
                            {"ref": "M M -2503307", "freq": "3460.00 - 3600.00"},
                            {"ref": "M M -2600525", "freq": "2620.00 - 2640.00"},
                            {"ref": "M M -2600524", "freq": "3460.00 - 3600.00"},
                        ],
                        "bandsScannedAt": "2026-11-24T00:00:00Z",
                    }
                ],
            }
        )
        split_blank = [
            {k: v for k, v in records[0].items() if k not in ("bandas", "frecuencias", "concesiones", "bandsScannedAt")},
            {k: v for k, v in records[1].items() if k not in ("bandas", "frecuencias", "concesiones", "bandsScannedAt")},
        ]
        self.assertEqual(fa.preserve_bands_in_records(split_blank, fused_prior_idx), 0)
        elims_piece_a = fa._diff_record_removed_frequencies(
            split_blank[0],
            [
                {"referencia": "M M -2503308", "frecuencia": "2620.00 - 2640.00", "frecuenciaDeclarada": "2620.00 - 2640.00"},
                {"referencia": "M M -2503307", "frecuencia": "3460.00 - 3600.00", "frecuenciaDeclarada": "3460.00 - 3600.00"},
            ],
            fetched_iso="2026-11-25T12:00:00Z",
            prior_index=fused_prior_idx,
            current_op_gids={("movistar", "2811896"), ("movistar", "2811897")},
        )
        self.assertEqual(elims_piece_a, [])

        # Verificación directa sobre public/data/antenas.json real en disco
        real_path = Path(__file__).resolve().parent.parent / "public" / "data" / "antenas.json"
        if real_path.exists():
            real_ds = json.loads(real_path.read_text(encoding="utf-8"))
            self.assertFalse(fa._needs_exact_coord_fusion(real_ds["antenas"]))
            real_mov_by_gid = {
                a["gid"]: a for a in real_ds["antenas"] if a["op"] == "movistar"
            }
            for g1, g2 in [
                ("0600001", "600001"),
                ("0800220", "800220"),
                ("3900821", "3900906"),
                ("0701562", "0701969"),
                ("2804649", "2811597"),
                ("2806035", "2812180"),
                ("2806353", "2811923"),
                ("2811896", "2811897"),
                ("2800039", "2812329"),
                ("2903405", "2903406"),
            ]:
                self.assertIn(g1, real_mov_by_gid)
                self.assertIn(g2, real_mov_by_gid)
                self.assertNotIn("mergedGids", real_mov_by_gid[g1])
                self.assertNotIn("mergedGids", real_mov_by_gid[g2])
                self.assertTrue(fa._record_has_n78_band(real_mov_by_gid[g1]))
                self.assertTrue(fa._record_has_n78_band(real_mov_by_gid[g2]))

    def test_same_band_code_frequency_range_change_does_not_emit_novedad_or_eliminacion(
        self,
    ) -> None:
        # 1) Caso real exacto: M M -2301061 (3600.00 - 3710.00 -> 3600.00 - 3700.00) y
        #    M M -1400056 (1859.90 - 1879.90 -> 1855.10 - 1879.90) en antena ya escaneada
        rec = {
            "id": "ORANGE ESPAGNE, S.A.U. - MADR3851Ñ",
            "gid": "MADR3851Ñ",
            "op": "orange",
            "opRaw": "ORANGE ESPAGNE, S.A.U.",
            "lat": 40.429833,
            "lon": -3.555469,
            "dir": "AV INDUSTRIA, 10",
            "mun": "COSLADA",
            "prov": "MADRID",
            "bandas": ["900 MHz", "1800 MHz", "2100 MHz", "3500 MHz"],
            "frecuencias": [
                "925.10 - 935.10",
                "1859.90 - 1879.90",
                "2125.00 - 2140.00",
                "3600.00 - 3710.00",
            ],
            "concesiones": [
                {"ref": "M M -1300375", "freq": "925.10 - 935.10"},
                {"ref": "M M -1400056", "freq": "1859.90 - 1879.90"},
                {"ref": "M M -0700688", "freq": "2125.00 - 2140.00"},
                {"ref": "M M -2301061", "freq": "3600.00 - 3710.00"},
            ],
            "bandsScannedAt": "2026-11-24T10:00:00Z",
        }
        matched_same_codes_changed_ranges = [
            {
                "operador": "ORANGE ESPAGNE, S.A.U.",
                "op": "orange",
                "referencia": "M M -1300375",
                "frecuenciaDeclarada": "925.10 - 935.10",
                "frecuencia": "925.10 - 935.10",
                "minMhz": 925.1,
                "maxMhz": 935.1,
                "banda": "900 MHz",
            },
            {
                "operador": "ORANGE ESPAGNE, S.A.U.",
                "op": "orange",
                "referencia": "M M -1400056",
                "frecuenciaDeclarada": "1855.10 - 1879.90",
                "frecuencia": "1855.10 - 1879.90",
                "minMhz": 1855.1,
                "maxMhz": 1879.9,
                "banda": "1800 MHz",
            },
            {
                "operador": "ORANGE ESPAGNE, S.A.U.",
                "op": "orange",
                "referencia": "M M -0700688",
                "frecuenciaDeclarada": "2125.00 - 2140.00",
                "frecuencia": "2125.00 - 2140.00",
                "minMhz": 2125.0,
                "maxMhz": 2140.0,
                "banda": "2100 MHz",
            },
            {
                "operador": "ORANGE ESPAGNE, S.A.U.",
                "op": "orange",
                "referencia": "  m   m  -2301061 ",
                "frecuenciaDeclarada": "3600.00 - 3700.00",
                "frecuencia": "3600.00 - 3700.00",
                "minMhz": 3600.0,
                "maxMhz": 3700.0,
                "banda": "3500 MHz",
            },
        ]
        self.assertEqual(
            fa._diff_record_new_frequencies(
                rec,
                matched_same_codes_changed_ranges,
                fetched_iso="2026-11-25T12:00:00Z",
            ),
            [],
        )
        self.assertEqual(
            fa._diff_record_removed_frequencies(
                rec,
                matched_same_codes_changed_ranges,
                fetched_iso="2026-11-25T12:00:00Z",
            ),
            [],
        )

        # 2) Cambios mixtos en la misma antena:
        #    - M M -2301061 cambia de rango -> NO novedad ni eliminación
        #    - M M -0700688 desaparece -> SÍ eliminación
        #    - M M -2609999 es nuevo código -> SÍ novedad
        matched_mixed = [
            matched_same_codes_changed_ranges[0],
            matched_same_codes_changed_ranges[1],
            {
                "operador": "ORANGE ESPAGNE, S.A.U.",
                "op": "orange",
                "referencia": "M M -2301061",
                "frecuenciaDeclarada": "3600.00 - 3700.00",
                "frecuencia": "3600.00 - 3700.00",
                "minMhz": 3600.0,
                "maxMhz": 3700.0,
                "banda": "3500 MHz",
            },
            {
                "operador": "ORANGE ESPAGNE, S.A.U.",
                "op": "orange",
                "referencia": "M M -2609999",
                "frecuenciaDeclarada": "758.00 - 768.00",
                "frecuencia": "758.00 - 768.00",
                "minMhz": 758.0,
                "maxMhz": 768.0,
                "banda": "700 MHz",
            },
        ]
        novs_mixed = fa._diff_record_new_frequencies(
            rec, matched_mixed, fetched_iso="2026-11-25T12:00:00Z"
        )
        elims_mixed = fa._diff_record_removed_frequencies(
            rec, matched_mixed, fetched_iso="2026-11-25T12:00:00Z"
        )
        self.assertEqual([n["codigoBanda"] for n in novs_mixed], ["M M -2609999"])
        self.assertEqual([e["codigoBanda"] for e in elims_mixed], ["M M -0700688"])

        # 3) Sustitución por otro código de banda distinto (incluso con igual rango): SÍ emite alta y baja
        replaced_entries = [
            {
                "operador": "ORANGE ESPAGNE, S.A.U.",
                "op": "orange",
                "referencia": "M M -1300375",
                "frecuenciaDeclarada": "925.10 - 935.10",
                "frecuencia": "925.10 - 935.10",
                "minMhz": 925.1,
                "maxMhz": 935.1,
                "banda": "900 MHz",
            },
            {
                "operador": "ORANGE ESPAGNE, S.A.U.",
                "op": "orange",
                "referencia": "M M -1400056",
                "frecuenciaDeclarada": "1859.90 - 1879.90",
                "frecuencia": "1859.90 - 1879.90",
                "minMhz": 1859.9,
                "maxMhz": 1879.9,
                "banda": "1800 MHz",
            },
            {
                "operador": "ORANGE ESPAGNE, S.A.U.",
                "op": "orange",
                "referencia": "M M -0700688",
                "frecuenciaDeclarada": "2125.00 - 2140.00",
                "frecuencia": "2125.00 - 2140.00",
                "minMhz": 2125.0,
                "maxMhz": 2140.0,
                "banda": "2100 MHz",
            },
            {
                "operador": "ORANGE ESPAGNE, S.A.U.",
                "op": "orange",
                "referencia": "M M -2608888",
                "frecuenciaDeclarada": "3600.00 - 3710.00",
                "frecuencia": "3600.00 - 3710.00",
                "minMhz": 3600.0,
                "maxMhz": 3710.0,
                "banda": "3500 MHz",
            },
        ]
        self.assertEqual(
            [
                n["codigoBanda"]
                for n in fa._diff_record_new_frequencies(
                    rec, replaced_entries, fetched_iso="2026-11-25T12:00:00Z"
                )
            ],
            ["M M -2608888"],
        )
        self.assertEqual(
            [
                e["codigoBanda"]
                for e in fa._diff_record_removed_frequencies(
                    rec, replaced_entries, fetched_iso="2026-11-25T12:00:00Z"
                )
            ],
            ["M M -2301061"],
        )

        # 4) Código de banda vacío ("") nunca debe suprimir cambios reales de frecuencia
        blank_ref_rec = {
            **rec,
            "concesiones": [{"ref": "", "freq": "3600.00 - 3710.00"}],
            "frecuencias": ["3600.00 - 3710.00"],
            "bandas": ["3500 MHz"],
        }
        blank_ref_entries = [
            {
                "operador": "ORANGE ESPAGNE, S.A.U.",
                "op": "orange",
                "referencia": "",
                "frecuenciaDeclarada": "3600.00 - 3700.00",
                "frecuencia": "3600.00 - 3700.00",
                "minMhz": 3600.0,
                "maxMhz": 3700.0,
                "banda": "3500 MHz",
            }
        ]
        self.assertEqual(
            len(
                fa._diff_record_new_frequencies(
                    blank_ref_rec,
                    blank_ref_entries,
                    fetched_iso="2026-11-25T12:00:00Z",
                )
            ),
            1,
        )
        self.assertEqual(
            len(
                fa._diff_record_removed_frequencies(
                    blank_ref_rec,
                    blank_ref_entries,
                    fetched_iso="2026-11-25T12:00:00Z",
                )
            ),
            1,
        )

        # 5) Resolución mediante prior_index (antena recién fusionada sin concesiones copiadas aún)
        prior_idx = fa.build_prior_antenna_index(
            {"updatedAt": "2026-11-24T10:00:00Z", "antenas": [rec]}
        )
        merged_without_copied_bands = {
            k: v
            for k, v in rec.items()
            if k not in ("bandas", "frecuencias", "concesiones", "bandsScannedAt")
        }
        merged_without_copied_bands["mergedGids"] = ["MADR3851Ñ", "MADR3851X"]
        self.assertEqual(
            fa._diff_record_new_frequencies(
                merged_without_copied_bands,
                matched_same_codes_changed_ranges,
                fetched_iso="2026-11-25T12:00:00Z",
                prior_index=prior_idx,
            ),
            [],
        )
        self.assertEqual(
            fa._diff_record_removed_frequencies(
                merged_without_copied_bands,
                matched_same_codes_changed_ranges,
                fetched_iso="2026-11-25T12:00:00Z",
                prior_index=prior_idx,
            ),
            [],
        )

        # 6) Integración completa BandEnricher + LiveDeltaStreamWriter + novedades/eliminaciones:
        #    solo cambia el rango de M M -2301061 -> 0 novedades, 0 eliminaciones, pero el dataset
        #    y live-tail.json sí actualizan el rango a 3600.00 - 3700.00
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            ant_path = tmp / "antenas.json"
            nov_path = tmp / "novedades.json"
            elim_path = tmp / "eliminaciones.json"
            live_dir = tmp / "live"

            ds = fa.build_dataset(
                [dict(rec)],
                crawl_stats={
                    "requestsCount": 1,
                    "durationSeconds": 1.0,
                    "gridBoxesVisited": 1,
                    "subdividedBoxes": 0,
                    "zoomParam": 7,
                    "delaySeconds": 0.0,
                },
                updated_at="2026-11-24T10:00:00Z",
            )
            html_updated = {
                "MADR3851Ñ": """<html><body><h2>CARACTERISTICAS TÉCNICAS</h2><table>
                    <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                    <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>M M -1300375</td><td>925.10 - 935.10</td></tr>
                    <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>M M -1400056</td><td>1855.10 - 1879.90</td></tr>
                    <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>M M -0700688</td><td>2125.00 - 2140.00</td></tr>
                    <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>M M -2301061</td><td>3600.00 - 3700.00</td></tr>
                </table></body></html>"""
            }
            nov_writer, _ = fa._prepare_novedades_writer(
                novedades_output=nov_path,
                novedades_mode="replace",
                skip_novedades=False,
                scan_id="scan-refarm-1",
                previous_scan_at="2026-11-24T10:00:00Z",
            )
            elim_writer = fa._prepare_eliminaciones_writer(
                eliminaciones_output=elim_path,
                eliminaciones_mode="replace",
                skip_novedades=False,
                scan_id="scan-refarm-1",
                previous_scan_at="2026-11-24T10:00:00Z",
            )
            live_stream = fa.LiveDeltaStreamWriter(
                live_dir=live_dir,
                scan_id="scan-refarm-1",
                previous_scan_at="2026-11-24T10:00:00Z",
                record_novedades=True,
                mode="reset",
            )
            enricher = fa.BandEnricher(
                delay_seconds=0.0,
                workers=1,
                checkpoint_path=ant_path,
                rescan_since="2026-11-25T00:00:00Z",
                record_novedades=True,
                novedades_checkpoint_fn=nov_writer,
                eliminaciones_checkpoint_fn=elim_writer,
                live_stream=live_stream,
                fetch_fn=lambda g: html_updated[g],
                sleep_fn=lambda _: None,
                now_utc_fn=lambda: datetime(2026, 11, 25, 12, 0, 0, tzinfo=timezone.utc),
            )
            enricher.enrich_dataset(ds)
            live_stream.flush_final()

            self.assertEqual(enricher.discovered_novedades, [])
            self.assertEqual(enricher.discovered_eliminaciones, [])

            updated_ant = ds["antenas"][0]
            self.assertIn(
                {"ref": "M M -2301061", "freq": "3600.00 - 3700.00"},
                updated_ant["concesiones"],
            )
            self.assertIn(
                {"ref": "M M -1400056", "freq": "1855.10 - 1879.90"},
                updated_ant["concesiones"],
            )
            self.assertIn("3600.00 - 3700.00", updated_ant["frecuencias"])
            self.assertNotIn("3600.00 - 3710.00", updated_ant["frecuencias"])

            nov_doc = json.loads(nov_path.read_text(encoding="utf-8"))
            elim_doc = json.loads(elim_path.read_text(encoding="utf-8"))
            tail_doc = json.loads((live_dir / "live-tail.json").read_text(encoding="utf-8"))

            self.assertEqual(nov_doc["novedades"], [])
            self.assertEqual(elim_doc["eliminaciones"], [])
            self.assertEqual(tail_doc["novedades"], [])
            self.assertEqual(tail_doc.get("eliminaciones", []), [])
            self.assertEqual(len(tail_doc["bandPatches"]), 1)
            self.assertIn("3600.00 - 3700.00", tail_doc["bandPatches"][0]["frecuencias"])

    def test_fuse_same_operator_nearby_under_18m_non_telefonica_and_real_dataset(
        self,
    ) -> None:
        # 1) Orange trío a < 18 m (CLMR8321A/B/C) + cadena anti-transitiva (0 m -- 11 m -- 22 m)
        # 2) DIGI pareja a < 18 m -> 1 sola entidad
        # 3) Otros misma razón social a < 18 m -> 1 sola entidad; distinta razón social -> separadas
        # 4) Telefónica a ~5 m (> 0 m) -> JAMÁS fusiona; Telefónica misma coord exacta (no doble N78) -> 1 sola entidad
        records = [
            {
                "id": "ORANGE ESPAGNE, S.A.U. - CLMR8321B",
                "gid": "CLMR8321B",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 39.609725,
                "lon": -2.282294,
                "dir": "POLIGONO 1",
                "mun": "CUENCA",
                "prov": "CUENCA",
                "bandas": ["1800 MHz"],
                "frecuencias": ["1855.10 - 1879.90"],
                "concesiones": [{"ref": "CL-1800", "freq": "1855.10 - 1879.90"}],
                "bandsScannedAt": "2026-11-28T10:00:00Z",
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - CLMR8321C",
                "gid": "CLMR8321C",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 39.609750,
                "lon": -2.282306,
                "dir": "POLIGONO 1",
                "mun": "CUENCA",
                "prov": "CUENCA",
                "bandas": ["800 MHz"],
                "frecuencias": ["832.00 - 842.00"],
                "concesiones": [{"ref": "CL-800", "freq": "832.00 - 842.00"}],
                "bandsScannedAt": "2026-11-28T10:05:00Z",
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - CLMR8321A",
                "gid": "CLMR8321A",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 39.609678,
                "lon": -2.282336,
                "dir": "POLIGONO 1",
                "mun": "CUENCA",
                "prov": "CUENCA",
                "bandas": ["900 MHz"],
                "frecuencias": ["925.10 - 935.10"],
                "concesiones": [{"ref": "CL-900", "freq": "925.10 - 935.10"}],
                "bandsScannedAt": "2026-11-28T09:50:00Z",
            },
            # Cadena Orange: A (0 m) -- B (~10 m) -- C (~21.1 m de A, ~11.1 m de B): enlace completo une solo A+B y deja C aparte
            {
                "id": "ORANGE ESPAGNE, S.A.U. - CHAIN_A",
                "gid": "CHAIN_A",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.500000,
                "lon": -3.700000,
                "dir": "CL A",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["800 MHz"],
                "frecuencias": ["832.00 - 842.00"],
                "concesiones": [{"ref": "CH-A", "freq": "832.00 - 842.00"}],
                "bandsScannedAt": "2026-11-28T10:00:00Z",
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - CHAIN_B",
                "gid": "CHAIN_B",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.500090,  # ~10.0 m de A
                "lon": -3.700000,
                "dir": "CL A",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["1800 MHz"],
                "frecuencias": ["1855.10 - 1879.90"],
                "concesiones": [{"ref": "CH-B", "freq": "1855.10 - 1879.90"}],
                "bandsScannedAt": "2026-11-28T10:00:00Z",
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - CHAIN_C",
                "gid": "CHAIN_C",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.500190,  # ~21.1 m de A (>= 18 m), ~11.1 m de B
                "lon": -3.700000,
                "dir": "CL C",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["3500 MHz"],
                "frecuencias": ["3600.00 - 3700.00"],
                "concesiones": [{"ref": "CH-C", "freq": "3600.00 - 3700.00"}],
                "bandsScannedAt": "2026-11-28T10:00:00Z",
            },
            # DIGI pareja a ~8 m (< 18 m)
            {
                "id": "DS MOBILE NETWORKS, S.L. - DG1",
                "gid": "DG1",
                "op": "digi",
                "opRaw": "DS MOBILE NETWORKS, S.L.",
                "lat": 40.420000,
                "lon": -3.700000,
                "dir": "CL DIGI",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["1800 MHz"],
                "frecuencias": ["1840.00 - 1850.00"],
                "concesiones": [{"ref": "D1", "freq": "1840.00 - 1850.00"}],
                "bandsScannedAt": "2026-11-28T10:00:00Z",
            },
            {
                "id": "DS MOBILE NETWORKS, S.L. - DG2",
                "gid": "DG2",
                "op": "digi",
                "opRaw": "DS MOBILE NETWORKS, S.L.",
                "lat": 40.420072,
                "lon": -3.700000,
                "dir": "CL DIGI",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["3500 MHz"],
                "frecuencias": ["3500.00 - 3520.00"],
                "concesiones": [{"ref": "D2", "freq": "3500.00 - 3520.00"}],
                "bandsScannedAt": "2026-11-28T10:00:00Z",
            },
            # Otros: misma razón social a ~6 m fusiona; distinta razón social a ~6 m NO fusiona
            {
                "id": "TELE CARAVACA, S.L - RT1",
                "gid": "RT1",
                "op": "otros",
                "opRaw": "TELE CARAVACA, S.L",
                "lat": 41.390000,
                "lon": 2.160000,
                "dir": "TORRE",
                "mun": "BARCELONA",
                "prov": "BARCELONA",
                "bandas": ["900 MHz"],
                "frecuencias": ["920.00 - 925.00"],
                "concesiones": [{"ref": "RT-1", "freq": "920.00 - 925.00"}],
                "bandsScannedAt": "2026-11-28T10:00:00Z",
            },
            {
                "id": "TELE CARAVACA, S.L - RT2",
                "gid": "RT2",
                "op": "otros",
                "opRaw": "TELE CARÁVACA, S.L",
                "lat": 41.390054,
                "lon": 2.160000,
                "dir": "TORRE",
                "mun": "BARCELONA",
                "prov": "BARCELONA",
                "bandas": ["1800 MHz"],
                "frecuencias": ["1800.00 - 1805.00"],
                "concesiones": [{"ref": "RT-2", "freq": "1800.00 - 1805.00"}],
                "bandsScannedAt": "2026-11-28T10:00:00Z",
            },
            {
                "id": "TELEAST DIGITAL, SL - TA1",
                "gid": "TA1",
                "op": "otros",
                "opRaw": "TELEAST DIGITAL, SL",
                "lat": 41.390020,
                "lon": 2.160000,
                "dir": "TORRE",
                "mun": "BARCELONA",
                "prov": "BARCELONA",
                "bandas": ["2600 MHz"],
                "frecuencias": ["2600.00 - 2610.00"],
                "concesiones": [{"ref": "TA-1", "freq": "2600.00 - 2610.00"}],
                "bandsScannedAt": "2026-11-28T10:00:00Z",
            },
            # Telefónica: 2 exactas (1 sola con N78) -> fusionan; 3.ª a ~5 m -> NO fusiona
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - MV1",
                "gid": "MV1",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.300000,
                "lon": -3.800000,
                "dir": "CL MV",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["800 MHz"],
                "frecuencias": ["852.00 - 862.00"],
                "concesiones": [{"ref": "MV-800", "freq": "852.00 - 862.00"}],
                "bandsScannedAt": "2026-11-28T10:00:00Z",
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - MV2",
                "gid": "MV2",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.300000,
                "lon": -3.800000,
                "dir": "CL MV",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["3500 MHz"],
                "frecuencias": ["3460.00 - 3600.00"],
                "concesiones": [{"ref": "MV-3500", "freq": "3460.00 - 3600.00"}],
                "bandsScannedAt": "2026-11-28T10:00:00Z",
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - MV3",
                "gid": "MV3",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.300045,  # ~5.0 m -> Telefónica nunca fusiona a > 0 m
                "lon": -3.800000,
                "dir": "CL MV 2",
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": ["900 MHz"],
                "frecuencias": ["935.10 - 949.90"],
                "concesiones": [{"ref": "MV-900", "freq": "935.10 - 949.90"}],
                "bandsScannedAt": "2026-11-28T10:00:00Z",
            },
        ]

        self.assertTrue(fa._needs_same_operator_nearby_fusion(records))
        ds = fa.build_dataset(
            records,
            crawl_stats={"requestsCount": 1, "durationSeconds": 0.1},
            updated_at="2026-11-28T12:00:00Z",
        )
        self.assertFalse(fa._needs_same_operator_nearby_fusion(ds["antenas"]))
        # 14 iniciales - 1 exacta (MV1+MV2) - 5 cercanas (2 en CLMR + 1 en CHAIN + 1 en DG + 1 en RT) = 8
        self.assertEqual(ds["total"], 8)
        self.assertEqual(ds["crawlStats"]["exactCoordFusedDuplicates"], 1)
        self.assertEqual(ds["crawlStats"]["sameOperatorNearbyFusedDuplicates"], 5)
        self.assertEqual(ds["operators"]["orange"]["count"], 3)
        self.assertEqual(ds["operators"]["digi"]["count"], 1)
        self.assertEqual(ds["operators"]["otros"]["count"], 2)
        self.assertEqual(ds["operators"]["movistar"]["count"], 2)

        by_gid = {a["gid"]: a for a in ds["antenas"]}
        self.assertEqual(
            by_gid["CLMR8321A"]["mergedGids"],
            ["CLMR8321A", "CLMR8321B", "CLMR8321C"],
        )
        self.assertEqual(
            by_gid["CLMR8321A"]["bandas"],
            ["800 MHz", "900 MHz", "1800 MHz"],
        )
        self.assertEqual(by_gid["CLMR8321A"]["bandsScannedAt"], "2026-11-28T09:50:00Z")

        self.assertEqual(by_gid["CHAIN_A"]["mergedGids"], ["CHAIN_A", "CHAIN_B"])
        self.assertEqual(by_gid["CHAIN_A"]["bandas"], ["800 MHz", "1800 MHz"])
        self.assertNotIn("mergedGids", by_gid["CHAIN_C"])

        self.assertEqual(by_gid["DG1"]["mergedGids"], ["DG1", "DG2"])
        self.assertEqual(by_gid["DG1"]["bandas"], ["1800 MHz", "3500 MHz"])

        self.assertEqual(by_gid["RT1"]["mergedGids"], ["RT1", "RT2"])
        self.assertNotIn("mergedGids", by_gid["TA1"])

        self.assertEqual(by_gid["MV1"]["mergedGids"], ["MV1", "MV2"])
        self.assertEqual(by_gid["MV1"]["bandas"], ["800 MHz", "3500 MHz"])
        self.assertNotIn("mergedGids", by_gid["MV3"])

        # Compatibilidad con prior sin fusionar: 0 novedades falsas y 0 bajas falsas
        prior_idx = fa.build_prior_antenna_index(
            {"updatedAt": "2026-11-27T00:00:00Z", "antenas": records}
        )
        ant_novs, new_ids = fa.diff_new_antennas(ds["antenas"], prior_idx)
        ant_elims, rem_ids = fa.diff_removed_antennas(ds["antenas"], prior_idx)
        self.assertEqual(ant_novs, [])
        self.assertEqual(new_ids, set())
        self.assertEqual(ant_elims, [])
        self.assertEqual(rem_ids, set())

        # Verificación directa sobre public/data/antenas.json real
        real_path = Path(__file__).resolve().parent.parent / "public" / "data" / "antenas.json"
        if real_path.exists():
            real_doc = json.loads(real_path.read_text(encoding="utf-8"))
            self.assertFalse(fa._needs_exact_coord_fusion(real_doc["antenas"]))
            self.assertFalse(fa._needs_same_operator_nearby_fusion(real_doc["antenas"]))
            self.assertGreater(
                real_doc["crawlStats"].get("sameOperatorNearbyFusedDuplicates", 0), 0
            )

    def test_package_a1_dead_symbols_removed_from_fetch_antenas(self) -> None:
        self.assertFalse(hasattr(fa, "VODAFONE_DEDUP_DISTANCE_M"))
        self.assertFalse(hasattr(fa, "_extract_record_ranges_for_gid"))
        self.assertFalse(hasattr(fa, "_novedad_sort_key"))

    def test_still_exists_in_census_by_id_gid_merged_gids_and_merge_refresh(self) -> None:
        census_antenas = [
            {
                "id": "ORANGE ESPAGNE, S.A.U. - 1001",
                "gid": "1001",
                "mergedGids": ["1001", "1001_MERGED"],
            },
            {
                "id": "VODAFONE ESPAÑA, S.A.U. - 2002",
                "gid": "2002",
            },
        ]
        by_id, by_gid = fa._build_census_id_and_gid_sets(census_antenas)
        self.assertEqual(
            by_id,
            {"ORANGE ESPAGNE, S.A.U. - 1001", "VODAFONE ESPAÑA, S.A.U. - 2002"},
        )
        self.assertEqual(by_gid, {"1001", "1001_MERGED", "2002"})
        # Acepta también el dict completo de AntenasDataset
        self.assertEqual(
            fa._build_census_id_and_gid_sets({"antenas": census_antenas}),
            (by_id, by_gid),
        )

        rows = [
            {
                "id": "del-1-by-id",
                "tipo": "frecuencia",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "codigo": "NO_MATCH_GID",
                "antennaId": "ORANGE ESPAGNE, S.A.U. - 1001",
                "scannedAt": "2026-11-29T10:00:00Z",
                "fecha": "29/11/2026 11:00:00",
                "scanId": "scan-2",
            },
            {
                "id": "del-2-by-gid",
                "tipo": "frecuencia",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "codigo": "2002",
                "antennaId": "OLD_ID_CHANGED",
                "scannedAt": "2026-11-29T10:00:00Z",
                "fecha": "29/11/2026 11:00:00",
                "scanId": "scan-2",
            },
            {
                "id": "del-3-by-merged-gid",
                "tipo": "frecuencia",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "codigo": "1001_MERGED",
                "antennaId": "OLD_PRE_FUSION_ID",
                "scannedAt": "2026-11-29T10:00:00Z",
                "fecha": "29/11/2026 11:00:00",
                "scanId": "scan-2",
            },
            {
                "id": "del-4-absent",
                "tipo": "antena",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "codigo": "9999",
                "antennaId": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 9999",
                "scannedAt": "2026-11-29T10:00:00Z",
                "fecha": "29/11/2026 11:00:00",
                "scanId": "scan-2",
            },
        ]

        # Retrocompatibilidad: sin census_antenas no añade stillExistsInCensus
        legacy_doc = fa.build_eliminaciones_dataset(rows, scan_id="scan-2")
        for row in legacy_doc["eliminaciones"]:
            self.assertNotIn("stillExistsInCensus", row)

        # Con census_antenas calcula exacto id / gid / mergedGids / ausente
        annotated_doc = fa.build_eliminaciones_dataset(
            rows, scan_id="scan-2", census_antenas=census_antenas
        )
        flags = {
            r["id"]: r["stillExistsInCensus"] for r in annotated_doc["eliminaciones"]
        }
        self.assertEqual(
            flags,
            {
                "del-1-by-id": True,
                "del-2-by-gid": True,
                "del-3-by-merged-gid": True,
                "del-4-absent": False,
            },
        )
        # No muta los dicts de entrada
        self.assertTrue(all("stillExistsInCensus" not in r for r in rows))

        # annotate_eliminaciones_census_presence actualiza si cambia el censo
        shrunk_census = [census_antenas[0]]  # desaparece 2002
        refreshed = fa.annotate_eliminaciones_census_presence(annotated_doc, shrunk_census)
        refreshed_flags = {
            r["id"]: r["stillExistsInCensus"] for r in refreshed["eliminaciones"]
        }
        self.assertEqual(
            refreshed_flags,
            {
                "del-1-by-id": True,
                "del-2-by-gid": False,
                "del-3-by-merged-gid": True,
                "del-4-absent": False,
            },
        )

        # merge_eliminaciones_files refresca stillExistsInCensus incluso con archivos idénticos
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            target_path = tmp / "eliminaciones.json"
            incoming_path = tmp / "incoming_eliminaciones.json"
            antenas_path = tmp / "antenas.json"
            fa.write_eliminaciones_dataset(legacy_doc, target_path)
            fa.write_eliminaciones_dataset(legacy_doc, incoming_path)
            self.assertEqual(target_path.read_bytes(), incoming_path.read_bytes())
            antenas_path.write_text(
                json.dumps({"updatedAt": "2026-11-29T12:00:00Z", "total": 1, "antenas": shrunk_census}),
                encoding="utf-8",
            )

            # Vía CLI --merge-eliminaciones-from + --output explícito
            rc = fa.main(
                [
                    "--merge-eliminaciones-from",
                    str(incoming_path),
                    "--eliminaciones-output",
                    str(target_path),
                    "--output",
                    str(antenas_path),
                ]
            )
            self.assertEqual(rc, 0)
            merged_reloaded = json.loads(target_path.read_text(encoding="utf-8"))
            self.assertEqual(
                {r["id"]: r["stillExistsInCensus"] for r in merged_reloaded["eliminaciones"]},
                {
                    "del-1-by-id": True,
                    "del-2-by-gid": False,
                    "del-3-by-merged-gid": True,
                    "del-4-absent": False,
                },
            )

    def test_compute_latest_scan_count_ts_parity_edge_cases(self) -> None:
        # 1) None / baseline siempre devuelve 0
        self.assertEqual(fa._compute_latest_scan_count(None, "novedades"), 0)
        self.assertEqual(
            fa._compute_latest_scan_count(
                {
                    "isBaselineScan": True,
                    "total": 12,
                    "scanId": "scan-1",
                    "novedades": [
                        {"id": "n1", "tipo": "antena", "scanId": "scan-1"},
                    ],
                },
                "novedades",
            ),
            0,
        )

        # 2) Filas vacías con isBaselineScan=False recurren a max(0, total)
        self.assertEqual(
            fa._compute_latest_scan_count(
                {"isBaselineScan": False, "total": 7, "novedades": []},
                "novedades",
            ),
            7,
        )
        self.assertEqual(
            fa._compute_latest_scan_count(
                {"isBaselineScan": False, "total": -3, "eliminaciones": []},
                "eliminaciones",
            ),
            0,
        )

        # 3) scanId coincidente (latestScanCount > 0 vs == 0)
        doc_with_latest = {
            "isBaselineScan": False,
            "scanId": "scan-2",
            "previousScanAt": "2026-11-28T23:50:19Z",
            "total": 4,
            "novedades": [
                {"id": "a", "tipo": "antena", "scanId": "scan-2", "scannedAt": "2026-11-29T23:49:28Z"},
                {"id": "b", "tipo": "frecuencia", "scanId": "scan-2", "scannedAt": "2026-11-29T23:49:28Z"},
                {"id": "c", "tipo": "antena", "scanId": "scan-1", "scannedAt": "2026-11-29T23:49:28Z"},
                {"id": "d", "tipo": "otro_invalido", "scanId": "scan-2", "scannedAt": "2026-11-29T23:49:28Z"},
            ],
        }
        self.assertEqual(fa._compute_latest_scan_count(doc_with_latest, "novedades"), 2)

        doc_zero_latest = {
            "isBaselineScan": False,
            "scanId": "scan-3",
            "previousScanAt": "2026-11-28T23:50:19Z",
            "total": 2,
            "eliminaciones": [
                {"id": "e1", "tipo": "antena", "scanId": "scan-1", "scannedAt": "2026-11-27T10:00:00Z"},
                {"id": "e2", "tipo": "frecuencia", "scanId": "scan-2", "scannedAt": "2026-11-28T10:00:00Z"},
            ],
        }
        self.assertEqual(fa._compute_latest_scan_count(doc_zero_latest, "eliminaciones"), 0)

        # 4) Fallback por scannedAt vs previousScanAt cuando la fila no trae scanId
        doc_ts_fallback = {
            "isBaselineScan": False,
            "scanId": "scan-2",
            "previousScanAt": "2026-11-28T12:00:00Z",
            "total": 3,
            "eliminaciones": [
                {"id": "e1", "tipo": "antena", "scannedAt": "2026-11-28T12:00:01Z"},
                {"id": "e2", "tipo": "frecuencia", "scannedAt": "2026-11-28T12:00:00Z"},
                {"id": "e3", "tipo": "frecuencia", "scannedAt": "2026-11-28T11:59:59Z"},
            ],
        }
        self.assertEqual(fa._compute_latest_scan_count(doc_ts_fallback, "eliminaciones"), 1)

        # 5) Sin scanId ni marcas temporales válidas -> True (paridad TS)
        doc_no_markers = {
            "isBaselineScan": False,
            "scanId": "",
            "previousScanAt": None,
            "total": 2,
            "novedades": [
                {"id": "x1", "tipo": "antena"},
                {"id": "x2", "tipo": "frecuencia"},
            ],
        }
        self.assertEqual(fa._compute_latest_scan_count(doc_no_markers, "novedades"), 2)

    def test_build_and_write_dataset_meta_and_cli_build_meta(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            antenas_path = tmp / "antenas.json"
            novedades_path = tmp / "novedades.json"
            eliminaciones_path = tmp / "eliminaciones.json"
            unico_path = tmp / "unico-5g.json"
            meta_path = tmp / "meta.json"

            antenas_doc = {
                "updatedAt": "2026-11-29T23:49:28Z",
                "total": 2,
                "antenas": [
                    {"id": "OP - 101", "gid": "101", "mergedGids": ["101", "101B"]},
                    {"id": "OP - 102", "gid": "102"},
                ],
            }
            novedades_doc = {
                "updatedAt": "2026-11-29T23:49:28Z",
                "scanId": "scan-99",
                "previousScanAt": "2026-11-28T23:00:00Z",
                "isBaselineScan": False,
                "total": 3,
                "novedades": [
                    {"id": "n1", "tipo": "antena", "scanId": "scan-99"},
                    {"id": "n2", "tipo": "frecuencia", "scanId": "scan-99"},
                    {"id": "n3", "tipo": "antena", "scanId": "scan-98"},
                ],
            }
            eliminaciones_doc = {
                "updatedAt": "2026-11-29T23:49:28Z",
                "scanId": "scan-99",
                "previousScanAt": "2026-11-28T23:00:00Z",
                "isBaselineScan": False,
                "total": 2,
                "antenasEliminadas": 1,
                "frecuenciasEliminadas": 1,
                "eliminaciones": [
                    {
                        "id": "e1",
                        "tipo": "frecuencia",
                        "op": "orange",
                        "opRaw": "ORANGE",
                        "codigo": "101B",
                        "antennaId": "OLD",
                        "scanId": "scan-99",
                    },
                    {
                        "id": "e2",
                        "tipo": "antena",
                        "op": "vodafone",
                        "opRaw": "VODAFONE",
                        "codigo": "999",
                        "antennaId": "VF - 999",
                        "scanId": "scan-98",
                    },
                ],
            }
            unico_doc = {
                "total": 9291,
                "declaredUpdatedAt": "2026-11-29T23:49:28Z",
                "antenas": [],
            }

            antenas_path.write_text(json.dumps(antenas_doc), encoding="utf-8")
            novedades_path.write_text(json.dumps(novedades_doc), encoding="utf-8")
            eliminaciones_path.write_text(json.dumps(eliminaciones_doc), encoding="utf-8")
            unico_path.write_text(json.dumps(unico_doc), encoding="utf-8")

            # 1) Llamada directa a build_and_write_dataset_meta
            written = fa.build_and_write_dataset_meta(
                meta_path,
                antenas_path=antenas_path,
                novedades_path=novedades_path,
                eliminaciones_path=eliminaciones_path,
                unico_path=unico_path,
                generated_at="2026-11-30T10:00:00Z",
            )
            self.assertFalse(meta_path.with_name(meta_path.name + ".tmp").exists())
            raw_text = meta_path.read_text(encoding="utf-8")
            self.assertNotIn("\n", raw_text)
            self.assertEqual(
                written,
                {
                    "schemaVersion": 1,
                    "generatedAt": "2026-11-30T10:00:00Z",
                    "antenas": {"total": 2, "updatedAt": "2026-11-29T23:49:28Z"},
                    "novedades": {"latestScanCount": 2, "updatedAt": "2026-11-29T23:49:28Z"},
                    "eliminaciones": {"latestScanCount": 1, "updatedAt": "2026-11-29T23:49:28Z"},
                    "unico5g": {"total": 9291, "declaredUpdatedAt": "2026-11-29T23:49:28Z"},
                },
            )
            self.assertEqual(json.loads(raw_text), written)

            # 1b) Idempotencia: re-ejecutar sin cambios preserva generatedAt y bytes exactos
            idempotent = fa.build_and_write_dataset_meta(
                meta_path,
                antenas_path=antenas_path,
                novedades_path=novedades_path,
                eliminaciones_path=eliminaciones_path,
                unico_path=unico_path,
            )
            self.assertEqual(idempotent, written)
            self.assertEqual(meta_path.read_text(encoding="utf-8"), raw_text)

            # 2) Preservación de bloques existentes al actualizar parcialmente
            partial = fa.build_and_write_dataset_meta(
                meta_path,
                unico_doc={"total": 50, "declaredUpdatedAt": None},
                generated_at="2026-11-30T11:00:00Z",
            )
            self.assertEqual(partial["antenas"], written["antenas"])
            self.assertEqual(partial["novedades"], written["novedades"])
            self.assertEqual(partial["eliminaciones"], written["eliminaciones"])
            self.assertEqual(partial["unico5g"], {"total": 50, "declaredUpdatedAt": None})

            # 3) Modo CLI --build-meta + --refresh-eliminaciones-census
            rc = fa.main(
                [
                    "--build-meta",
                    "--refresh-eliminaciones-census",
                    "--output",
                    str(antenas_path),
                    "--novedades-output",
                    str(novedades_path),
                    "--eliminaciones-output",
                    str(eliminaciones_path),
                    "--unico-output",
                    str(unico_path),
                    "--meta-output",
                    str(meta_path),
                ]
            )
            self.assertEqual(rc, 0)
            reloaded_meta = json.loads(meta_path.read_text(encoding="utf-8"))
            self.assertEqual(reloaded_meta["schemaVersion"], 1)
            self.assertEqual(reloaded_meta["antenas"]["total"], 2)
            self.assertEqual(reloaded_meta["novedades"]["latestScanCount"], 2)
            self.assertEqual(reloaded_meta["eliminaciones"]["latestScanCount"], 1)
            self.assertEqual(reloaded_meta["unico5g"]["total"], 9291)
            self.assertEqual(
                reloaded_meta["unico5g"]["declaredUpdatedAt"],
                "2026-11-29T23:49:28Z",
            )

            reloaded_elim = json.loads(eliminaciones_path.read_text(encoding="utf-8"))
            self.assertEqual(
                {r["id"]: r["stillExistsInCensus"] for r in reloaded_elim["eliminaciones"]},
                {"e1": True, "e2": False},
            )

            # 4) --meta-output durante ejecución de escaneo completo (sample mockeado)
            meta_crawl_path = tmp / "meta_crawl.json"
            sample_crawl_doc = {
                "updatedAt": "2026-11-30T12:00:00Z",
                "sourceUrl": fa.PORTAL_SOURCE_URL,
                "total": 2,
                "crawlStats": {
                    "requestsCount": 1,
                    "durationSeconds": 0.1,
                    "gridBoxesVisited": 1,
                    "subdividedBoxes": 0,
                    "zoomParam": 7,
                    "delaySeconds": 0.0,
                    "isPartialSeed": True,
                    "bandsPopulatedCount": 0,
                },
                "operators": {},
                "provinces": {},
                "antenas": antenas_doc["antenas"],
            }
            with mock.patch.object(
                fa.InfoantenasCrawler, "crawl", return_value=sample_crawl_doc
            ):
                rc_crawl = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(antenas_path),
                        "--novedades-output",
                        str(novedades_path),
                        "--eliminaciones-output",
                        str(eliminaciones_path),
                        "--unico-output",
                        str(unico_path),
                        "--skip-unico-sync",
                        "--meta-output",
                        str(meta_crawl_path),
                        "--delay",
                        "0",
                    ]
                )
            self.assertEqual(rc_crawl, 0)
            self.assertTrue(meta_crawl_path.exists())
            crawl_meta = json.loads(meta_crawl_path.read_text(encoding="utf-8"))
            self.assertEqual(crawl_meta["antenas"]["total"], 2)
            self.assertEqual(crawl_meta["antenas"]["updatedAt"], "2026-11-30T12:00:00Z")

            # 5) --enrich-bands-only con --meta-output escribe meta.json y anota stillExistsInCensus
            meta_enrich_path = tmp / "meta_enrich.json"
            with mock.patch.object(fa.BandEnricher, "enrich_dataset", return_value=None):
                rc_enrich = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(antenas_path),
                        "--output",
                        str(antenas_path),
                        "--novedades-output",
                        str(novedades_path),
                        "--eliminaciones-output",
                        str(eliminaciones_path),
                        "--unico-output",
                        str(unico_path),
                        "--skip-unico-sync",
                        "--meta-output",
                        str(meta_enrich_path),
                        "--delay",
                        "0",
                    ]
                )
            self.assertEqual(rc_enrich, 0)
            self.assertTrue(meta_enrich_path.exists())
            enrich_meta = json.loads(meta_enrich_path.read_text(encoding="utf-8"))
            self.assertEqual(enrich_meta["schemaVersion"], 1)
            self.assertEqual(enrich_meta["antenas"]["total"], 2)
            reloaded_after_enrich = json.loads(eliminaciones_path.read_text(encoding="utf-8"))
            self.assertEqual(
                {r["id"]: r["stillExistsInCensus"] for r in reloaded_after_enrich["eliminaciones"]},
                {"e1": True, "e2": False},
            )

    def test_ci_workflow_updates_meta_and_eliminaciones_census_in_both_parts(self) -> None:
        workflow_path = (
            Path(__file__).resolve().parent.parent
            / ".github"
            / "workflows"
            / "update-and-deploy.yml"
        )
        if not workflow_path.exists():
            self.skipTest("Workflow CI no disponible")
        src = workflow_path.read_text(encoding="utf-8")
        p1_start = src.index("  scan-part-1:")
        p2_start = src.index("  scan-part-2:")
        deploy_start = src.index("  build-and-deploy:")
        for block_name, block in (
            ("scan-part-1", src[p1_start:p2_start]),
            ("scan-part-2", src[p2_start:deploy_start]),
        ):
            with self.subTest(job=block_name):
                self.assertIn("--meta-output public/data/meta.json", block)
                self.assertIn('--scan-mode "$SCAN_MODE"', block)
                self.assertIn(
                    "--bands-checkpoint-file /tmp/scan-live/bands-checkpoint.json.gz",
                    block,
                )
                self.assertIn("--summary-output /tmp/scan-live/scan-summary.json", block)
                self.assertIn(
                    "if: steps.scan_summary.outputs.has_data_changes == 'true'",
                    block,
                )
                self.assertIn(
                    "--data-dir public/data --expect-schema-version 2",
                    block,
                )
                self.assertIn("--allow-partial", block)
                self.assertIn("scripts/validate_dataset.py", block)
                self.assertIn('"$REMOTE_SHA" = "$BASE_SHA"', block)
                self.assertNotIn("check_remaining", block)
                self.assertNotIn("bandsScannedAt", block)
                self.assertRegex(
                    block,
                    r"--merge-eliminaciones-from(?:[^\n]|\\\n)*--output public/data/antenas\.json",
                )
                self.assertRegex(
                    block,
                    r"scripts/build_unico_5g\.py(?:[^\n]|\\\n)*--sync-antenas",
                )
                self.assertIn(
                    "--redes-muy-rurales-output public/data/redes-muy-rurales-5g.json",
                    block,
                )
                self.assertRegex(
                    block,
                    r"scripts/build_redes_muy_rurales_5g\.py(?:[^\n]|\\\n)*--sync-antenas",
                )
                self.assertRegex(
                    block,
                    r"scripts/fetch_antenas\.py(?:[^\n]|\\\n)*--build-meta(?:[^\n]|\\\n)*--meta-output public/data/meta\.json",
                )
                self.assertIn("--refresh-eliminaciones-census", block)
                self.assertRegex(
                    block,
                    r"git\s+checkout\s+--(?:[^\n]|\\\n)*public/data/redes-muy-rurales-5g\.json",
                )
                self.assertRegex(
                    block,
                    r"git\s+checkout\s+--(?:[^\n]|\\\n)*public/data/meta\.json",
                )
                self.assertRegex(
                    block,
                    r"git\s+add\b(?:[^\n]|\\\n)*public/data/unico-5g\.json",
                )
                self.assertRegex(
                    block,
                    r"git\s+add\b(?:[^\n]|\\\n)*public/data/redes-muy-rurales-5g\.json",
                )
                self.assertRegex(
                    block,
                    r"git\s+add\b(?:[^\n]|\\\n)*public/data/meta\.json",
                )

    def test_public_meta_and_eliminaciones_census_consistency(self) -> None:
        data_dir = Path(__file__).resolve().parent.parent / "public" / "data"
        meta_path = data_dir / "meta.json"
        antenas_path = data_dir / "antenas.json"
        novedades_path = data_dir / "novedades.json"
        eliminaciones_path = data_dir / "eliminaciones.json"
        unico_path = data_dir / "unico-5g.json"
        rmr_path = data_dir / "redes-muy-rurales-5g.json"
        if not all(
            p.exists()
            for p in (meta_path, antenas_path, novedades_path, eliminaciones_path, unico_path)
        ):
            self.skipTest("Datasets públicos no disponibles en disco")

        meta_raw = meta_path.read_bytes()
        self.assertLess(len(meta_raw), 1024)
        meta = json.loads(meta_raw.decode("utf-8"))
        antenas = json.loads(antenas_path.read_text(encoding="utf-8"))
        novedades = json.loads(novedades_path.read_text(encoding="utf-8"))
        eliminaciones = json.loads(eliminaciones_path.read_text(encoding="utf-8"))
        unico = json.loads(unico_path.read_text(encoding="utf-8"))

        self.assertEqual(meta.get("schemaVersion"), 1)
        self.assertTrue(isinstance(meta.get("generatedAt"), str) and meta["generatedAt"])
        self.assertEqual(
            meta.get("antenas"),
            {"total": antenas["total"], "updatedAt": antenas["updatedAt"]},
        )
        self.assertEqual(
            meta.get("novedades"),
            {
                "latestScanCount": fa._compute_latest_scan_count(novedades, "novedades"),
                "updatedAt": novedades["updatedAt"],
            },
        )
        self.assertEqual(
            meta.get("eliminaciones"),
            {
                "latestScanCount": fa._compute_latest_scan_count(
                    eliminaciones, "eliminaciones"
                ),
                "updatedAt": eliminaciones["updatedAt"],
            },
        )
        self.assertEqual(
            meta.get("unico5g"),
            {
                "total": unico["total"],
                "declaredUpdatedAt": unico.get("declaredUpdatedAt"),
            },
        )
        if rmr_path.exists():
            rmr = json.loads(rmr_path.read_text(encoding="utf-8"))
            self.assertEqual(
                meta.get("redesMuyRurales5g"),
                {
                    "total": rmr["total"],
                    "declaredUpdatedAt": rmr.get("declaredUpdatedAt"),
                },
            )

        # Verificar que cada fila de eliminaciones.json tiene stillExistsInCensus exacto
        by_id, by_gid = fa._build_census_id_and_gid_sets(antenas)
        for row in eliminaciones["eliminaciones"]:
            self.assertIn("stillExistsInCensus", row)
            self.assertIsInstance(row["stillExistsInCensus"], bool)
            expected_exists = bool(
                (str(row.get("antennaId") or "").strip() in by_id)
                or (str(row.get("codigo") or "").strip() in by_gid)
            )
            self.assertEqual(
                row["stillExistsInCensus"],
                expected_exists,
                msg=f"Discrepancia stillExistsInCensus en {row.get('id')}",
            )

    def test_prepare_eliminaciones_writer_and_main_reflect_band_enricher_topology_mutations(
        self,
    ) -> None:
        # 1) Prueba unitaria directa de _prepare_eliminaciones_writer(..., census_antenas=dataset):
        #    comprueba que el closure lee dataset["antenas"] dinámicamente tras:
        #    (a) split Movistar N78 (rec.pop("mergedGids", None) in-place + reasignación de dataset["antenas"])
        #    (b) re-fusión que absorbe una estación y elimina su antennaId del censo final
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            elim_path = tmp / "eliminaciones.json"

            split_rec_before = {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2891001",
                "gid": "2891001",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "mergedGids": ["2891001", "2891002"],
            }
            refuse_primary = {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2892001",
                "gid": "2892001",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
            }
            refuse_absorbed = {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2892002",
                "gid": "2892002",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
            }
            dataset: dict[str, object] = {
                "updatedAt": "2026-11-30T10:00:00Z",
                "total": 3,
                "antenas": [split_rec_before, refuse_primary, refuse_absorbed],
            }

            initial_elim_doc = fa.build_eliminaciones_dataset(
                [
                    {
                        "id": "e-split-sibling",
                        "tipo": "frecuencia",
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "codigo": "2891002",
                        "antennaId": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2891002",
                        "scannedAt": "2026-11-29T10:00:00Z",
                        "fecha": "29/11/2026 11:00:00",
                        "scanId": "scan-prev",
                    },
                    {
                        "id": "e-absorbed-id-only",
                        "tipo": "frecuencia",
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "codigo": "NO-MATCH-GID",
                        "antennaId": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2892002",
                        "scannedAt": "2026-11-29T10:00:00Z",
                        "fecha": "29/11/2026 11:00:00",
                        "scanId": "scan-prev",
                    },
                    {
                        "id": "e-absorbed-by-gid",
                        "tipo": "frecuencia",
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "codigo": "2892002",
                        "antennaId": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2892002",
                        "scannedAt": "2026-11-29T10:00:00Z",
                        "fecha": "29/11/2026 11:00:00",
                        "scanId": "scan-prev",
                    },
                ],
                scan_id="scan-prev",
                updated_at="2026-11-29T10:05:00Z",
            )
            fa.write_eliminaciones_dataset(initial_elim_doc, elim_path)

            elim_writer = fa._prepare_eliminaciones_writer(
                eliminaciones_output=elim_path,
                eliminaciones_mode="append",
                skip_novedades=False,
                scan_id="scan-topo",
                previous_scan_at="2026-11-29T10:05:00Z",
                census_antenas=dataset,
            )
            self.assertIsNotNone(elim_writer)
            assert elim_writer is not None

            # Antes de la mutación, los 3 existen (2891002 en mergedGids; 2892002 por id y gid)
            pre_flags = {
                r["id"]: r["stillExistsInCensus"]
                for r in json.loads(elim_path.read_text(encoding="utf-8"))["eliminaciones"]
            }
            self.assertEqual(
                pre_flags,
                {
                    "e-split-sibling": True,
                    "e-absorbed-id-only": True,
                    "e-absorbed-by-gid": True,
                },
            )

            # Simular mutación exacta de BandEnricher:
            # 1) rec.pop("mergedGids", None) in-place sobre el registro de la lista antigua
            # 2) reasignación de dataset["antenas"] con hermano dividido + estación absorbida
            split_rec_before.pop("mergedGids", None)
            rebuilt_antenas = [
                dict(split_rec_before),
                {
                    "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2891002",
                    "gid": "2891002",
                    "op": "movistar",
                    "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                },
                {
                    **refuse_primary,
                    "mergedGids": ["2892001", "2892002"],
                },
            ]
            dataset["antenas"] = rebuilt_antenas

            elim_writer([])
            post_flags = {
                r["id"]: r["stillExistsInCensus"]
                for r in json.loads(elim_path.read_text(encoding="utf-8"))["eliminaciones"]
            }
            self.assertEqual(
                post_flags,
                {
                    "e-split-sibling": True,
                    "e-absorbed-id-only": False,
                    "e-absorbed-by-gid": True,
                },
            )

        # 2) Integración real end-to-end vía main() en AMBOS caminos (--enrich-bands-only y crawl --fetch-bands)
        #    con BandEnricher ejecutando split Movistar N78 real y re-fusión post-enriquecimiento real.
        class _FakeResp:
            def __init__(self, body: bytes) -> None:
                self._body = body

            def read(self) -> bytes:
                return self._body

            def __enter__(self):
                return self

            def __exit__(self, *_: object) -> None:
                return None

        html_by_gid = {
            "2891001": (
                "<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>"
                "<tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>"
                "<tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M1</td><td>778.00 - 788.00</td></tr>"
                "<tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M2</td><td>3460.00 - 3600.00</td></tr>"
                "</table></body></html>"
            ),
            "2891002": (
                "<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>"
                "<tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>"
                "<tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M3</td><td>3460.00 - 3600.00</td></tr>"
                "</table></body></html>"
            ),
            "2892001": (
                "<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>"
                "<tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>"
                "<tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M4</td><td>3460.00 - 3600.00</td></tr>"
                "</table></body></html>"
            ),
            "2892002": (
                "<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>"
                "<tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>"
                "<tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M5</td><td>935.10 - 949.90</td></tr>"
                "</table></body></html>"
            ),
        }

        def _fake_urlopen(req: object, timeout: float = 30.0) -> _FakeResp:
            url = getattr(req, "full_url", str(req))
            for gid, html in html_by_gid.items():
                if f"emplazamiento={gid}" in url:
                    return _FakeResp(html.encode("iso-8859-1"))
            raise AssertionError(f"URL inesperada en prueba de topología: {url}")

        def _make_topology_dataset() -> dict[str, object]:
            return {
                "updatedAt": "2026-11-30T10:00:00Z",
                "sourceUrl": fa.PORTAL_SOURCE_URL,
                "total": 3,
                "crawlStats": {
                    "requestsCount": 1,
                    "durationSeconds": 0.1,
                    "gridBoxesVisited": 1,
                    "subdividedBoxes": 0,
                    "zoomParam": 7,
                    "delaySeconds": 0.0,
                    "isPartialSeed": True,
                    "exactCoordFusedDuplicates": 1,
                    "bandsPopulatedCount": 3,
                },
                "operators": {},
                "provinces": {},
                "antenas": [
                    {
                        "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2891001",
                        "gid": "2891001",
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "lat": 40.460000,
                        "lon": -3.680000,
                        "dir": "CL SERRANO 50",
                        "mun": "MADRID",
                        "prov": "MADRID",
                        "mergedGids": ["2891001", "2891002"],
                        "bandas": ["700 MHz", "3500 MHz"],
                        "frecuencias": ["778.00 - 788.00", "3460.00 - 3600.00"],
                        "concesiones": [
                            {"ref": "M1", "freq": "778.00 - 788.00"},
                            {"ref": "M3", "freq": "3460.00 - 3600.00"},
                        ],
                        "bandsScannedAt": "2026-11-29T08:00:00Z",
                    },
                    {
                        "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2892001",
                        "gid": "2892001",
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "lat": 40.470000,
                        "lon": -3.690000,
                        "dir": "CL VELAZQUEZ 10",
                        "mun": "MADRID",
                        "prov": "MADRID",
                        "bandas": ["3500 MHz"],
                        "frecuencias": ["3460.00 - 3600.00"],
                        "concesiones": [{"ref": "M4", "freq": "3460.00 - 3600.00"}],
                        "bandsScannedAt": "2026-11-29T08:00:00Z",
                    },
                    {
                        "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2892002",
                        "gid": "2892002",
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "lat": 40.470000,
                        "lon": -3.690000,
                        "dir": "CL VELAZQUEZ 10",
                        "mun": "MADRID",
                        "prov": "MADRID",
                        "bandas": ["900 MHz", "3500 MHz"],
                        "frecuencias": ["935.10 - 949.90", "3460.00 - 3600.00"],
                        "concesiones": [
                            {"ref": "M5", "freq": "935.10 - 949.90"},
                            {"ref": "M6", "freq": "3460.00 - 3600.00"},
                        ],
                        "bandsScannedAt": "2026-11-29T08:00:00Z",
                    },
                ],
            }

        for mode_name in ("enrich_bands_only", "full_crawl_fetch_bands"):
            with self.subTest(mode=mode_name), tempfile.TemporaryDirectory() as tmpdir:
                tmp = Path(tmpdir)
                ant_path = tmp / "antenas.json"
                nov_path = tmp / "novedades.json"
                elim_path = tmp / "eliminaciones.json"

                initial_ds = _make_topology_dataset()
                ant_path.write_text(
                    json.dumps(initial_ds, ensure_ascii=False), encoding="utf-8"
                )
                fa.write_eliminaciones_dataset(initial_elim_doc, elim_path)

                with (
                    mock.patch("urllib.request.urlopen", side_effect=_fake_urlopen),
                    mock.patch("time.sleep", return_value=None),
                ):
                    if mode_name == "enrich_bands_only":
                        rc = fa.main(
                            [
                                "--enrich-bands-only",
                                "--input",
                                str(ant_path),
                                "--output",
                                str(ant_path),
                                "--novedades-output",
                                str(nov_path),
                                "--eliminaciones-output",
                                str(elim_path),
                                "--skip-unico-sync",
                                "--rescan-since",
                                "2099-01-01T00:00:00Z",
                                "--workers",
                                "1",
                                "--delay",
                                "0",
                                "--scan-id",
                                "scan-e2e-topo",
                            ]
                        )
                    else:
                        with mock.patch.object(
                            fa.InfoantenasCrawler,
                            "crawl",
                            return_value=_make_topology_dataset(),
                        ):
                            rc = fa.main(
                                [
                                    "--region",
                                    "sample",
                                    "--output",
                                    str(ant_path),
                                    "--preserve-from",
                                    str(ant_path),
                                    "--fetch-bands",
                                    "--novedades-output",
                                    str(nov_path),
                                    "--eliminaciones-output",
                                    str(elim_path),
                                    "--skip-unico-sync",
                                    "--rescan-since",
                                    "2099-01-01T00:00:00Z",
                                    "--workers",
                                    "1",
                                    "--census-workers",
                                    "1",
                                    "--delay",
                                    "0",
                                    "--scan-id",
                                    "scan-e2e-topo",
                                ]
                            )

                self.assertEqual(rc, 0)
                final_antenas = json.loads(ant_path.read_text(encoding="utf-8"))["antenas"]
                final_ids = {a["id"] for a in final_antenas}
                self.assertIn("TELEFONICA MOVILES ESPAÑA, S.A.U. - 2891001", final_ids)
                self.assertIn("TELEFONICA MOVILES ESPAÑA, S.A.U. - 2891002", final_ids)
                self.assertIn("TELEFONICA MOVILES ESPAÑA, S.A.U. - 2892001", final_ids)
                self.assertNotIn("TELEFONICA MOVILES ESPAÑA, S.A.U. - 2892002", final_ids)

                final_elim = json.loads(elim_path.read_text(encoding="utf-8"))
                flags_by_id = {
                    r["id"]: r["stillExistsInCensus"] for r in final_elim["eliminaciones"]
                }
                self.assertTrue(flags_by_id["e-split-sibling"])
                self.assertFalse(flags_by_id["e-absorbed-id-only"])
                self.assertTrue(flags_by_id["e-absorbed-by-gid"])
                # También la baja de frecuencia recién emitida en 2892002 sigue existiendo vía mergedGids
                freq_elims = [
                    r
                    for r in final_elim["eliminaciones"]
                    if r.get("scanId") == "scan-e2e-topo" and r.get("codigo") == "2892002"
                ]
                self.assertEqual(len(freq_elims), 1)
                self.assertTrue(freq_elims[0]["stillExistsInCensus"])

    def test_safe_meta_nonneg_int_and_corrupt_meta_sanitization(self) -> None:
        # 1) Guardas estrictas en _safe_meta_nonneg_int (bool, +/-inf, nan, negativos, cadenas)
        for invalid in (True, False, float("inf"), float("-inf"), float("nan"), None, "abc", {}):
            res_default = fa._safe_meta_nonneg_int(invalid)
            self.assertEqual(res_default, 0, msg=f"Falló default para {invalid!r}")
            self.assertIs(type(res_default), int)
            res_custom = fa._safe_meta_nonneg_int(invalid, fallback=7)
            self.assertEqual(res_custom, 7, msg=f"Falló fallback para {invalid!r}")
            self.assertIs(type(res_custom), int)

        self.assertEqual(fa._safe_meta_nonneg_int(0, fallback=7), 0)
        self.assertEqual(fa._safe_meta_nonneg_int(42, fallback=7), 42)
        self.assertEqual(fa._safe_meta_nonneg_int(-5, fallback=7), 0)
        self.assertEqual(fa._safe_meta_nonneg_int("12", fallback=7), 12)
        self.assertEqual(fa._safe_meta_nonneg_int("-3", fallback=7), 0)

        # _compute_latest_scan_count con filas vacías hereda la sanitización frente a bool/inf/nan
        for bad_total in (True, False, float("inf"), float("-inf"), float("nan")):
            count = fa._compute_latest_scan_count(
                {"isBaselineScan": False, "total": bad_total, "novedades": []},
                "novedades",
            )
            self.assertEqual(count, 0)
            self.assertIs(type(count), int)

        # 2) existing_meta corrupto en disco con JSON Infinity / -Infinity / NaN, conteos booleanos,
        #    updatedAt numérico y schemaVersion booleano (True == 1 en Python no debe preservar generatedAt)
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            meta_path = tmp / "meta.json"
            corrupt_json = (
                '{"schemaVersion":true,"generatedAt":"2020-01-01T00:00:00Z",'
                '"antenas":{"total":Infinity,"updatedAt":123},'
                '"novedades":{"latestScanCount":true,"updatedAt":456},'
                '"eliminaciones":{"latestScanCount":-Infinity,"updatedAt":true},'
                '"unico5g":{"total":NaN,"declaredUpdatedAt":789}}'
            )
            meta_path.write_text(corrupt_json, encoding="utf-8")

            repaired = fa.build_and_write_dataset_meta(meta_path)
            self.assertIs(type(repaired["schemaVersion"]), int)
            self.assertEqual(repaired["schemaVersion"], 1)
            self.assertNotEqual(repaired["generatedAt"], "2020-01-01T00:00:00Z")
            self.assertEqual(repaired["antenas"], {"total": 0, "updatedAt": ""})
            self.assertEqual(repaired["novedades"], {"latestScanCount": 0, "updatedAt": ""})
            self.assertEqual(repaired["eliminaciones"], {"latestScanCount": 0, "updatedAt": ""})
            self.assertEqual(repaired["unico5g"], {"total": 0, "declaredUpdatedAt": None})
            for count_val in (
                repaired["antenas"]["total"],
                repaired["novedades"]["latestScanCount"],
                repaired["eliminaciones"]["latestScanCount"],
                repaired["unico5g"]["total"],
            ):
                self.assertIs(type(count_val), int)

            # 3) También si existing_meta tiene schemaVersion=1 (int) pero conteos booleanos False
            #    (que en Python cumplen False == 0), debe refrescar generatedAt al reparar tipos
            bool_false_meta = {
                "schemaVersion": 1,
                "generatedAt": "2020-02-02T00:00:00Z",
                "antenas": {"total": False, "updatedAt": ""},
                "novedades": {"latestScanCount": False, "updatedAt": ""},
                "eliminaciones": {"latestScanCount": False, "updatedAt": ""},
                "unico5g": {"total": False, "declaredUpdatedAt": None},
            }
            repaired_bool = fa.build_dataset_meta(existing_meta=bool_false_meta)
            self.assertNotEqual(repaired_bool["generatedAt"], "2020-02-02T00:00:00Z")
            self.assertIs(type(repaired_bool["antenas"]["total"]), int)
            self.assertEqual(repaired_bool["antenas"]["total"], 0)

            # 4) updatedAt no-string en documentos de entrada cae a "" (nunca "123" / "True")
            sanitized_docs = fa.build_dataset_meta(
                antenas_doc={"total": 5, "updatedAt": 123},
                novedades_doc={"isBaselineScan": False, "total": 2, "novedades": [], "updatedAt": True},
                eliminaciones_doc={"isBaselineScan": False, "total": 1, "eliminaciones": [], "updatedAt": ["2026"]},
                unico_doc={"total": 3, "declaredUpdatedAt": 999},
                generated_at="2026-11-30T14:00:00Z",
            )
            self.assertEqual(sanitized_docs["antenas"], {"total": 5, "updatedAt": ""})
            self.assertEqual(sanitized_docs["novedades"], {"latestScanCount": 2, "updatedAt": ""})
            self.assertEqual(sanitized_docs["eliminaciones"], {"latestScanCount": 1, "updatedAt": ""})
            self.assertEqual(sanitized_docs["unico5g"], {"total": 3, "declaredUpdatedAt": None})

    def test_publish_scan_status_cooldown_interval_and_transition_bypass(self) -> None:
        import publish_scan_status as pss

        # 1) Constante de cooldown y valor por defecto de --interval
        self.assertEqual(pss.MIN_PUSH_COOLDOWN_SECONDS, 60.0)
        with tempfile.TemporaryDirectory() as tmpdir:
            status_path = Path(tmpdir) / "scan-status.json"
            status_path.write_text("{}", encoding="utf-8")
            with mock.patch.object(pss, "restore_from_branch") as restore_mock:
                rc = pss.main(
                    ["--status-file", str(status_path), "--mode", "restore"]
                )
                self.assertEqual(rc, 0)
                restore_mock.assert_called_once()

        # Verificar default de --interval en el código del parser
        pss_src = (Path(__file__).resolve().parent / "publish_scan_status.py").read_text(
            encoding="utf-8"
        )
        self.assertRegex(pss_src, r'--interval.*default=60\.0')

        # 2) Lógica de throttling (60 s) y bypass inmediato en cambios de fase (NO en estados terminales)
        # Tupla: (delta_seq, chunk_count, phase, state, tail_mtime_ns, scanned_antennas, census_boxes)
        base_sig = (10, 1, "censo", "running", 1000, 0, 50)
        delta_tick_sig = (11, 1, "censo", "running", 2000, 0, 55)
        progress_only_sig = (10, 1, "censo", "running", 1000, 0, 60)
        phase_change_sig = (10, 1, "frecuencias", "running", 1000, 0, 196)
        completed_state_sig = (10, 1, "frecuencias", "completed", 1000, 100, 196)
        handoff_state_sig = (10, 1, "frecuencias", "handoff", 1000, 50, 196)
        stopped_state_sig = (10, 1, "frecuencias", "stopped", 1000, 50, 196)

        # Delta/tail se retiene por debajo de 60 s y se emite a >= 60 s
        self.assertFalse(
            pss.should_push_watch_update(base_sig, delta_tick_sig, 59.5, 60.0, 60.0)
        )
        self.assertTrue(
            pss.should_push_watch_update(base_sig, delta_tick_sig, 60.0, 60.0, 60.0)
        )

        # Avance sin delta se emite a >= heartbeat_interval (60 s)
        self.assertFalse(
            pss.should_push_watch_update(base_sig, progress_only_sig, 59.0, 60.0, 60.0)
        )
        self.assertTrue(
            pss.should_push_watch_update(base_sig, progress_only_sig, 60.0, 60.0, 60.0)
        )

        # Sin cambios: solo emite latido idle a >= 60 s
        self.assertFalse(
            pss.should_push_watch_update(base_sig, base_sig, 59.0, 60.0, 60.0)
        )
        self.assertTrue(
            pss.should_push_watch_update(base_sig, base_sig, 60.0, 60.0, 60.0)
        )

        # Cambio de fase (censo -> frecuencias): bypass inmediato (incluso 0.5 s)
        self.assertTrue(
            pss.should_push_watch_update(base_sig, phase_change_sig, 0.5, 60.0, 60.0)
        )

        # Estados terminales (completed/handoff/stopped): NUNCA empuja --mode watch (exclusivos de --mode finalize)
        self.assertFalse(
            pss.should_push_watch_update(base_sig, completed_state_sig, 0.5, 60.0, 60.0)
        )
        self.assertFalse(
            pss.should_push_watch_update(base_sig, completed_state_sig, 120.0, 60.0, 60.0)
        )
        self.assertFalse(
            pss.should_push_watch_update(base_sig, handoff_state_sig, 0.5, 60.0, 60.0)
        )
        self.assertFalse(
            pss.should_push_watch_update(base_sig, stopped_state_sig, 0.5, 60.0, 60.0)
        )

    def test_ci_workflow_change_4_optimizations_and_yaml_structure(self) -> None:
        import re

        workflow_path = (
            Path(__file__).resolve().parent.parent
            / ".github"
            / "workflows"
            / "update-and-deploy.yml"
        )
        src = workflow_path.read_text(encoding="utf-8")

        # 0) Validación estructural YAML (sin tabs, indentación coherente fuera de escalares de bloque y yaml.safe_load si está disponible)
        self.assertNotIn("\t", src)
        self.assertNotIn("check-trigger", src)
        try:
            import yaml  # type: ignore[import-not-found]
        except ImportError:
            yaml = None
        if yaml is not None:
            parsed = yaml.safe_load(src)
            self.assertIsInstance(parsed, dict)
            self.assertIn("permissions", parsed)
            self.assertIn("concurrency", parsed)
            self.assertIn("jobs", parsed)
            self.assertEqual(
                list(parsed["jobs"].keys()),
                ["scan-part-1", "scan-part-2", "build-and-deploy", "deploy-pages"],
            )

        # Validador estructural stdlib: claves raíz en orden, indentación par fuera de bloques `|` / `>-`, y pines Node 24 estrictos
        lines = src.splitlines()
        top_keys: list[str] = []
        block_scalar_indent: int | None = None
        uses_pins: list[str] = []
        for idx, line in enumerate(lines, start=1):
            stripped = line.strip()
            if not stripped or stripped.startswith("#"):
                continue
            indent = len(line) - len(line.lstrip(" "))
            if block_scalar_indent is not None:
                if indent > block_scalar_indent:
                    continue
                block_scalar_indent = None
            self.assertEqual(
                indent % 2,
                0,
                msg=f"Indentación YAML impar en línea {idx}: {line!r}",
            )
            if indent == 0 and ":" in stripped:
                top_keys.append(stripped.split(":", 1)[0])
            if re.search(r":\s*(?:\|[+-]?|>[+-]?)\s*$", stripped):
                block_scalar_indent = indent
            uses_match = re.match(r"^\s*(?:-\s+)?uses:\s*(\S+)\s*$", line)
            if uses_match:
                uses_pins.append(uses_match.group(1))

        self.assertEqual(
            top_keys,
            ["name", "on", "permissions", "concurrency", "jobs"],
        )

        # Todos los pines de GitHub Actions deben ser Node 24 (cero pines Node 20)
        allowed_node24_pins = {
            "actions/checkout@v7",
            "actions/setup-python@v7",
            "actions/setup-node@v7",
            "actions/configure-pages@v6",
            "actions/upload-pages-artifact@v5",
            "actions/deploy-pages@v5",
            "actions/upload-artifact@v7",
            "actions/download-artifact@v8",
        }
        self.assertTrue(len(uses_pins) >= 11)
        self.assertEqual(set(uses_pins), allowed_node24_pins)
        for forbidden_pin in (
            "actions/checkout@v4",
            "actions/checkout@v3",
            "actions/setup-python@v5",
            "actions/setup-node@v4",
            "actions/configure-pages@v5",
            "actions/upload-pages-artifact@v3",
            "actions/upload-pages-artifact@v4",
            "actions/deploy-pages@v4",
            "actions/upload-artifact@v4",
            "actions/download-artifact@v4",
        ):
            self.assertNotIn(forbidden_pin, src)

        # 1) paths-ignore bajo on.push + inputs scan_mode (default rapido) y max_band_rps + concurrency a nivel de workflow
        on_start = src.index("on:")
        perm_start = src.index("\npermissions:")
        conc_start = src.index("\nconcurrency:")
        jobs_start = src.index("\njobs:")
        self.assertTrue(on_start < perm_start < conc_start < jobs_start)

        on_block = src[on_start:perm_start]
        workflow_conc_block = src[conc_start:jobs_start]

        self.assertIn("paths-ignore:", on_block)
        for ignored in ("'**/*.md'", "'docs/**'", "'scripts/test_*.py'", "'.agents/**'"):
            self.assertIn(ignored, on_block)

        self.assertRegex(
            on_block,
            r"scan_mode:[\s\S]*?type:\s*choice[\s\S]*?default:\s*'rapido'[\s\S]*?-\s*rapido[\s\S]*?-\s*completo",
        )
        self.assertRegex(
            on_block,
            r"max_band_rps:[\s\S]*?type:\s*choice[\s\S]*?default:\s*'auto'[\s\S]*?options:\s*\n"
            r"\s*-\s*auto\s*\n"
            r"\s*-\s*'140'\s*\n"
            r"\s*-\s*'130'\s*\n"
            r"\s*-\s*'110'\s*\n"
            r"\s*-\s*'90'\s*\n"
            r"\s*-\s*'85'\s*\n"
            r"\s*-\s*'75'\s*\n"
            r"\s*-\s*'60'\s*(?:\n|$)",
        )

        self.assertIn("infoantenas-scan-workflow", workflow_conc_block)
        self.assertIn("infoantenas-nonscan-", workflow_conc_block)
        self.assertIn("cancel-in-progress: false", workflow_conc_block)

        # 2) Bloques de jobs
        p1_start = src.index("  scan-part-1:")
        p2_start = src.index("  scan-part-2:")
        build_start = src.index("  build-and-deploy:")
        deploy_start = src.index("  deploy-pages:")
        self.assertTrue(p1_start < p2_start < build_start < deploy_start)

        p1_block = src[p1_start:p2_start]
        p2_block = src[p2_start:build_start]
        build_block = src[build_start:deploy_start]
        deploy_block = src[deploy_start:]

        # scan-part-1: sin needs, sin concurrency de job, outputs completos, --interval 60, AIMD/rollback, scan_summary, upload-artifact@v7, finalize con OVERALL_NO_CHANGES y GITHUB_STEP_SUMMARY
        self.assertNotIn("needs:", p1_block)
        self.assertNotIn("concurrency:", p1_block)
        self.assertNotIn("infoantenas-crawl-worker", p1_block)
        self.assertIn(
            "if: github.event_name == 'workflow_dispatch' && format('{0}', inputs.refresh_data) != 'false'",
            p1_block,
        )
        self.assertIn("id: scan_meta", p1_block)
        self.assertIn("id: scan_summary", p1_block)
        self.assertNotIn("check_remaining", p1_block)
        self.assertIn("has_more: ${{ steps.scan_summary.outputs.has_more }}", p1_block)
        self.assertIn(
            "has_data_changes: ${{ steps.scan_summary.outputs.has_data_changes }}",
            p1_block,
        )
        self.assertIn(
            "scan_started_at: ${{ steps.scan_meta.outputs.scan_started_at }}",
            p1_block,
        )
        self.assertIn("scan_mode: ${{ steps.scan_meta.outputs.scan_mode }}", p1_block)
        self.assertIn("--interval 60", p1_block)
        self.assertNotIn("--interval 30", p1_block)
        self.assertNotIn("--interval 15", p1_block)
        self.assertIn('--workers "$BAND_WORKERS"', p1_block)
        self.assertNotIn("--workers 24", p1_block)
        self.assertIn("--delay 0.0", p1_block)
        self.assertIn("--max-census-rps 25", p1_block)
        self.assertIn("--census-workers 16", p1_block)
        self.assertIn("--disable-aimd", p1_block)
        self.assertIn("uses: actions/upload-artifact@v7", p1_block)
        self.assertIn("if: steps.scan_summary.outputs.has_more == 'true'", p1_block)
        self.assertIn("name: scan-bands-checkpoint", p1_block)
        self.assertIn("retention-days: 1", p1_block)
        self.assertIn('OVERALL_NO_CHANGES="true"', p1_block)
        self.assertIn('--no-changes "$OVERALL_NO_CHANGES"', p1_block)
        self.assertIn("--failed-gids-count", p1_block)
        self.assertIn("--stop-reason", p1_block)
        self.assertIn("GITHUB_STEP_SUMMARY", p1_block)
        self.assertIn("except (OSError, json.JSONDecodeError)", p1_block)

        # scan-part-2: needs: [scan-part-1], sin concurrency de job, permissions actions:write+contents:write, download-artifact@v8, --interval 60, limpieza de checkpoint, OVERALL_NO_CHANGES combinado y GITHUB_STEP_SUMMARY
        self.assertIn("needs: [scan-part-1]", p2_block)
        self.assertIn(
            "if: needs.scan-part-1.result == 'success' && needs.scan-part-1.outputs.has_more == 'true'",
            p2_block,
        )
        self.assertNotIn("concurrency:", p2_block)
        self.assertNotIn("infoantenas-crawl-worker", p2_block)
        self.assertIn("permissions:", p2_block)
        self.assertIn("actions: write", p2_block)
        self.assertIn("contents: write", p2_block)
        self.assertIn("has_more: ${{ steps.scan_summary.outputs.has_more }}", p2_block)
        self.assertIn(
            "has_data_changes: ${{ steps.scan_summary.outputs.has_data_changes }}",
            p2_block,
        )
        self.assertIn("uses: actions/download-artifact@v8", p2_block)
        self.assertIn("needs.scan-part-1.outputs.scan_started_at", p2_block)
        self.assertIn("needs.scan-part-1.outputs.scan_mode", p2_block)
        self.assertIn("needs.scan-part-1.outputs.has_data_changes", p2_block)
        self.assertIn("--interval 60", p2_block)
        self.assertNotIn("--interval 30", p2_block)
        self.assertNotIn("--interval 15", p2_block)
        self.assertIn('--workers "$BAND_WORKERS"', p2_block)
        self.assertNotIn("--workers 24", p2_block)
        self.assertIn("--disable-aimd", p2_block)
        self.assertIn("--enrich-bands-only", p2_block)
        self.assertIn("id: scan_summary", p2_block)
        self.assertNotIn("check_remaining", p2_block)
        self.assertIn("artifacts?name=scan-bands-checkpoint", p2_block)
        self.assertIn("P1_HAS_DATA_CHANGES", p2_block)
        self.assertIn("P2_HAS_DATA_CHANGES", p2_block)
        self.assertIn('--no-changes "$OVERALL_NO_CHANGES"', p2_block)
        self.assertIn("GITHUB_STEP_SUMMARY", p2_block)
        self.assertIn("except (OSError, json.JSONDecodeError)", p2_block)

        # 2b) Mapeo exacto e idéntico de max_band_rps -> BAND_WORKERS + EXTRA_ARGS en Parte 1 y Parte 2
        import shutil
        import textwrap

        case_re = re.compile(
            r"(BAND_WORKERS=\d+\n\s*case \"\$\{MAX_BAND_RPS:-auto\}\" in[\s\S]*?\besac)"
        )
        p1_case_m = case_re.search(p1_block)
        p2_case_m = case_re.search(p2_block)
        self.assertIsNotNone(p1_case_m)
        self.assertIsNotNone(p2_case_m)
        assert p1_case_m is not None and p2_case_m is not None
        p1_case = textwrap.dedent(p1_case_m.group(1))
        p2_case = textwrap.dedent(p2_case_m.group(1))
        self.assertEqual(p1_case, p2_case)

        expected_rps_cases = {
            "auto": ("48", ["--max-band-rps", "120", "--aimd-start-rps", "85"]),
            "": ("48", ["--max-band-rps", "120", "--aimd-start-rps", "85"]),
            "140": ("52", ["--max-band-rps", "140", "--aimd-start-rps", "85"]),
            "130": ("52", ["--max-band-rps", "130", "--aimd-start-rps", "85"]),
            "110": ("44", ["--max-band-rps", "110", "--aimd-start-rps", "85"]),
            "90": ("36", ["--max-band-rps", "90", "--aimd-start-rps", "60"]),
            "85": ("36", ["--max-band-rps", "85", "--aimd-start-rps", "60"]),
            "75": ("30", ["--max-band-rps", "75", "--disable-aimd"]),
            "60": ("24", ["--max-band-rps", "60", "--disable-aimd"]),
            "unexpected": ("48", ["--max-band-rps", "120", "--aimd-start-rps", "85"]),
        }
        bash_bin = shutil.which("bash")
        self.assertIsNotNone(bash_bin)
        assert bash_bin is not None
        for raw_choice, (exp_workers, exp_extra) in expected_rps_cases.items():
            with self.subTest(max_band_rps=raw_choice):
                probe = subprocess.run(
                    [
                        bash_bin,
                        "-euo",
                        "pipefail",
                        "-c",
                        f'EXTRA_ARGS=()\n{p1_case}\nprintf "%s|%s\\n" "$BAND_WORKERS" "${{EXTRA_ARGS[*]}}"',
                    ],
                    env={"MAX_BAND_RPS": raw_choice},
                    capture_output=True,
                    text=True,
                    check=True,
                )
                got_workers, got_extra = probe.stdout.strip().split("|", 1)
                self.assertEqual(got_workers, exp_workers)
                self.assertEqual(got_extra.split(), exp_extra)
                parsed_cli = fa.parse_args(["--workers", got_workers, *got_extra.split()])
                self.assertEqual(parsed_cli.workers, int(exp_workers))
                self.assertEqual(parsed_cli.disable_aimd, raw_choice in ("75", "60"))

        # 2c) Impresión en stdout de salud y telemetría AIMD (además de GITHUB_STEP_SUMMARY) en Parte 1/2 y Parte 2/2
        summary_step_re = re.compile(
            r"Publicar resumen de salud del escaneo en Step Summary \((Parte [12]/2)\)[\s\S]*?"
            r"python3 - <<'PY'\n([\s\S]*?)\n\s*PY"
        )
        with tempfile.TemporaryDirectory() as tmp_dir:
            tmp_path = Path(tmp_dir)
            summary_json = tmp_path / "scan-summary.json"
            missing_json = tmp_path / "missing-summary.json"
            for part_label, block in (("Parte 1/2", p1_block), ("Parte 2/2", p2_block)):
                with self.subTest(step_summary=part_label):
                    step_m = summary_step_re.search(block)
                    self.assertIsNotNone(step_m)
                    assert step_m is not None
                    self.assertEqual(step_m.group(1), part_label)
                    py_code = textwrap.dedent(step_m.group(2))
                    compile(py_code, f"step-summary-{part_label}", "exec")
                    self.assertIn(f"Telemetría AIMD ({part_label}):", py_code)
                    self.assertIn(f"Salud {part_label}:", py_code)

                    patched = py_code.replace(
                        'Path("/tmp/scan-live/scan-summary.json")',
                        f"Path({str(summary_json)!r})",
                    )
                    summary_json.write_text(
                        json.dumps(
                            {
                                "scanMode": "completo",
                                "durationSeconds": 640.5,
                                "totalAntennas": 67442,
                                "bandsPopulatedCount": 67442,
                                "requestsCount": 196,
                                "bandRequestsCount": 67448,
                                "requestsPerSecond": 105.3,
                                "aimdEnabled": True,
                                "aimdStartRps": 75.0,
                                "aimdPeakRps": 120.0,
                                "aimdMinRps": 75.0,
                                "aimdFinalRps": 120.0,
                                "aimdEffectiveCeilingRps": 120.0,
                                "aimdThrottleEvents": 0,
                                "failedGidsCount": 0,
                                "cappedAtMaxDepthBoxes": 0,
                                "anomalousResponsesCount": 1,
                                "verifiedEmptyRemovalsCount": 0,
                                "stopReason": "completed",
                                "hasMore": False,
                                "remainingPendingAntennas": 0,
                            }
                        ),
                        encoding="utf-8",
                    )
                    out_md = tmp_path / f"summary-{part_label[6]}.md"
                    run_on = subprocess.run(
                        [sys.executable, "-c", patched],
                        env={"JOB_STATUS": "success", "GITHUB_STEP_SUMMARY": str(out_md)},
                        capture_output=True,
                        text=True,
                        check=True,
                    )
                    self.assertIn(f"Salud {part_label}: status=success mode=completo", run_on.stdout)
                    self.assertIn(
                        f"Telemetría AIMD ({part_label}): activo (start=75.0, peak=120.0, min=75.0, final=120.0, ceiling=120.0, throttles=0)",
                        run_on.stdout,
                    )
                    self.assertIn("Telemetría AIMD", out_md.read_text(encoding="utf-8"))

                    summary_json.write_text(
                        json.dumps(
                            {
                                "scanMode": "rapido",
                                "aimdEnabled": False,
                                "aimdEffectiveCeilingRps": 75.0,
                                "stopReason": "completed",
                                "hasMore": False,
                            }
                        ),
                        encoding="utf-8",
                    )
                    run_off = subprocess.run(
                        [sys.executable, "-c", patched],
                        env={"JOB_STATUS": "success"},
                        capture_output=True,
                        text=True,
                        check=True,
                    )
                    self.assertIn(
                        f"Telemetría AIMD ({part_label}): desactivado (ceiling=75.0)",
                        run_off.stdout,
                    )

                    patched_missing = py_code.replace(
                        'Path("/tmp/scan-live/scan-summary.json")',
                        f"Path({str(missing_json)!r})",
                    )
                    run_missing = subprocess.run(
                        [sys.executable, "-c", patched_missing],
                        env={"JOB_STATUS": "failure"},
                        capture_output=True,
                        text=True,
                        check=True,
                    )
                    self.assertIn(f"Salud {part_label}: No se generó", run_missing.stdout)

        # build-and-deploy: compuerta corregida (scan-part-2 skipped|success y has_data_changes == true), Python 3.12 pin, validador, 4 suites Python, oxlint, Vitest, build, Node 24 y Step Summary
        self.assertIn("needs: [scan-part-1, scan-part-2]", build_block)
        self.assertIn("!cancelled()", build_block)
        self.assertIn("format('{0}', inputs.refresh_data) == 'false'", build_block)
        self.assertIn("needs.scan-part-1.result == 'success'", build_block)
        self.assertIn(
            "(needs.scan-part-2.result == 'skipped' || needs.scan-part-2.result == 'success')",
            build_block,
        )
        self.assertIn(
            "(needs.scan-part-1.outputs.has_data_changes == 'true' || needs.scan-part-2.outputs.has_data_changes == 'true')",
            build_block,
        )
        self.assertIn("build-and-deploy-push-main", build_block)
        self.assertIn("build-and-deploy-dispatch", build_block)
        self.assertIn(
            "cancel-in-progress: ${{ github.event_name == 'push' }}", build_block
        )
        self.assertIn("uses: actions/setup-python@v7", build_block)
        self.assertIn("python-version: '3.12'", build_block)
        self.assertIn(
            "python3 scripts/validate_dataset.py --data-dir public/data --expect-schema-version auto --summary-output /tmp/validator-summary.md",
            build_block,
        )
        for py_suite in (
            "scripts/test_fetch_antenas.py",
            "scripts/test_build_unico_5g.py",
            "scripts/test_build_redes_muy_rurales_5g.py",
            "scripts/test_fetch_cnmc_anual.py",
            "scripts/test_validate_dataset.py",
        ):
            self.assertIn(py_suite, build_block)
        self.assertIn("npm run lint", build_block)
        self.assertIn("npm test", build_block)
        self.assertIn("npm run build", build_block)
        self.assertIn("cp dist/index.html dist/404.html", build_block)
        self.assertIn("uses: actions/configure-pages@v6", build_block)
        self.assertIn("uses: actions/upload-pages-artifact@v5", build_block)
        self.assertIn("id: upload_pages", build_block)
        self.assertIn(
            "artifact_id: ${{ steps.upload_pages.outputs.artifact_id }}", build_block
        )
        self.assertIn("GITHUB_STEP_SUMMARY", build_block)

        # deploy-pages: if con always() && !cancelled(), permissions completas, deploy-pages@v5, polling y limpieza intactos
        self.assertIn(
            "if: always() && !cancelled() && needs.build-and-deploy.result == 'success'",
            deploy_block,
        )
        self.assertIn("permissions:", deploy_block)
        self.assertIn("actions: write", deploy_block)
        self.assertIn("pages: write", deploy_block)
        self.assertIn("id-token: write", deploy_block)
        self.assertIn("uses: actions/deploy-pages@v5", deploy_block)
        self.assertIn("if: success()", deploy_block)
        self.assertIn("continue-on-error: true", deploy_block)
        self.assertIn("needs.build-and-deploy.outputs.artifact_id", deploy_block)
        self.assertIn(
            "https://api.github.com/repos/${GITHUB_REPOSITORY}/actions/artifacts/${ID}",
            deploy_block,
        )
        self.assertIn(
            "https://api.github.com/repos/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}/artifacts?name=github-pages",
            deploy_block,
        )

    def test_scan_mode_rapido_skips_legacy_empty_and_rescans_new_unscanned_and_shrunk_merged_gids(
        self,
    ) -> None:
        # Verifica:
        # 1) Modo `rapido` omite estaciones legacy vacías (`concesiones: []`) y estaciones ya pobladas
        #    sin entrar en bucle infinito, incluso sin `bandsScannedAt`.
        # 2) Modo `rapido` SÍ escanea antenas nuevas / sin `concesiones` y estaciones con `mergedGids`
        #    reducido (`_forceBandRescan=True`).
        # 3) `forceBandRescanIds` persiste en el checkpoint efímero `.json.gz` entre Parte 1 y Parte 2.
        # 4) Telemetría pasiva Q3 (`emptyHtmlStatusCounts`) registra `valid_table_no_standard_ranges`
        #    sin modificar el parseo de concesiones antiguas con `;`.
        prior_v2 = {
            "schemaVersion": 2,
            "updatedAt": "2026-12-01T23:00:00Z",
            "sourceUrl": fa.PORTAL_SOURCE_URL,
            "total": 3,
            "crawlStats": {"requestsCount": 1, "bandsPopulatedCount": 3},
            "operators": {
                k: {"key": k, "name": fa.OPERATOR_NAMES[k], "count": 0, "legalEntities": []}
                for k in fa.OPERATOR_ORDER
            },
            "provinces": [],
            "antenas": [
                {
                    "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 1502140",
                    "gid": "1502140",
                    "op": "movistar",
                    "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                    "lat": 40.4168,
                    "lon": -3.7038,
                    "dir": "CL LEGACY 1",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "concesiones": [],
                },
                {
                    "id": "ORANGE ESPAGNE, S.A.U. - 2800100",
                    "gid": "2800100",
                    "op": "orange",
                    "opRaw": "ORANGE ESPAGNE, S.A.U.",
                    "lat": 40.4200,
                    "lon": -3.7000,
                    "dir": "CL ESTABLE 2",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "concesiones": [{"ref": "OR-700", "freq": "758.00 - 768.00"}],
                },
                {
                    "id": "VODAFONE ESPAÑA, S.A.U. - 65660",
                    "gid": "65660",
                    "mergedGids": ["65660", "065660"],
                    "op": "vodafone",
                    "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                    "lat": 40.4300,
                    "lon": -3.6900,
                    "dir": "CL MERGED 3",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "concesiones": [
                        {"ref": "V-700", "freq": "768.00 - 778.00"},
                        {"ref": "V-800", "freq": "842.00 - 852.00"},
                    ],
                },
            ],
        }

        # Nuevo censo: mantiene legacy vacía (1502140), mantiene estable (2800100),
        # encoge 65660 (perdió 065660 -> _forceBandRescan=True), y añade nueva DIGI 99001 (sin concesiones).
        new_census_records = [
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 1502140",
                "gid": "1502140",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.4168,
                "lon": -3.7038,
                "dir": "CL LEGACY 1",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - 2800100",
                "gid": "2800100",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.4200,
                "lon": -3.7000,
                "dir": "CL ESTABLE 2",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "VODAFONE ESPAÑA, S.A.U. - 65660",
                "gid": "65660",
                "op": "vodafone",
                "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                "lat": 40.4300,
                "lon": -3.6900,
                "dir": "CL MERGED 3",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            {
                "id": "DIGI SPAIN TELECOM, S.L.U. - 99001",
                "gid": "99001",
                "op": "digi",
                "opRaw": "DIGI SPAIN TELECOM, S.L.U.",
                "lat": 41.3851,
                "lon": 2.1734,
                "dir": "CL NUEVA 4",
                "mun": "BARCELONA",
                "prov": "BARCELONA",
            },
        ]

        ds = fa.build_dataset(
            new_census_records,
            crawl_stats={"requestsCount": 1, "durationSeconds": 0.1, "gridBoxesVisited": 1, "subdividedBoxes": 0, "zoomParam": 7, "delaySeconds": 0.0},
            updated_at="2026-12-02T10:00:00Z",
            preserve_from=prior_v2,
        )
        by_gid = {r["gid"]: r for r in ds["antenas"]}
        self.assertEqual(by_gid["1502140"]["concesiones"], [])
        self.assertFalse(by_gid["1502140"].get("_forceBandRescan"))
        self.assertTrue(by_gid["65660"].get("_forceBandRescan"))
        self.assertNotIn("concesiones", by_gid["99001"])

        # En modo `rapido` con --max-band-requests 1 (Parte 1) solo se procesa la nueva (tier 0: 99001),
        # y 65660 (tier 1 por _forceBandRescan) queda persistida en forceBandRescanIds del checkpoint `.json.gz`.
        legacy_semicolon_html = """
        <h2>CARACTERISTICAS TÉCNICAS</h2>
        <table class="tablaDetalleEstacionNivelesMedidos">
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
            <tr><td>DIGI SPAIN TELECOM, S.L.U.</td><td>OLD-1</td><td>1910.00 - 1915.00; 2155.00 - 2170.00</td></tr>
        </table>
        """
        voda_65660_html = """
        <h2>CARACTERISTICAS TÉCNICAS</h2>
        <table class="tablaDetalleEstacionNivelesMedidos">
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
            <tr><td>VODAFONE ESPAÑA, S.A.U.</td><td>V-700</td><td>768.00 - 778.00</td></tr>
        </table>
        """

        class _FakeResp:
            def __init__(self, body: bytes) -> None:
                self._body = body

            def read(self) -> bytes:
                return self._body

            def __enter__(self) -> "_FakeResp":
                return self

            def __exit__(self, *_: object) -> None:
                return None

        fetched_gids_p1: list[str] = []
        fetched_gids_p2: list[str] = []

        def _make_urlopen(log_list: list[str]):
            def _urlopen(req: object, timeout: float = 30.0) -> _FakeResp:
                url = req.full_url if hasattr(req, "full_url") else str(req)
                if "emplazamiento=99001" in url:
                    log_list.append("99001")
                    return _FakeResp(legacy_semicolon_html.encode("iso-8859-1"))
                if "emplazamiento=65660" in url:
                    log_list.append("65660")
                    return _FakeResp(voda_65660_html.encode("iso-8859-1"))
                raise AssertionError(f"GID inesperado consultado en modo rapido: {url}")

            return _urlopen

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            ant_path = tmp / "antenas.json"
            ckpt_path = tmp / "bands-checkpoint.json.gz"
            summary_p1_path = tmp / "summary-p1.json"
            summary_p2_path = tmp / "summary-p2.json"

            # Escribir prior_v2 en disco
            fa.write_compact_dataset(prior_v2, ant_path)

            # Parte 1: full crawl mockeado devolviendo el nuevo censo, --scan-mode rapido --max-band-requests 1
            crawl_ds = fa.build_dataset(
                new_census_records,
                crawl_stats={"requestsCount": 1, "durationSeconds": 0.1, "gridBoxesVisited": 1, "subdividedBoxes": 0, "zoomParam": 7, "delaySeconds": 0.0, "isPartialSeed": True},
                updated_at="2026-12-02T10:00:00Z",
            )
            with (
                mock.patch.object(fa.InfoantenasCrawler, "crawl", return_value=crawl_ds),
                mock.patch("urllib.request.urlopen", side_effect=_make_urlopen(fetched_gids_p1)),
                mock.patch("time.sleep", return_value=None),
            ):
                rc1 = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--preserve-from",
                        str(ant_path),
                        "--fetch-bands",
                        "--scan-mode",
                        "rapido",
                        "--max-band-requests",
                        "1",
                        "--workers",
                        "1",
                        "--delay",
                        "0.0",
                        "--skip-unico-sync",
                        "--bands-checkpoint-file",
                        str(ckpt_path),
                        "--summary-output",
                        str(summary_p1_path),
                    ]
                )
            self.assertEqual(rc1, 0)
            self.assertEqual(fetched_gids_p1, ["99001"])
            self.assertTrue(ckpt_path.exists())
            ckpt_loaded = fa.load_bands_checkpoint(ckpt_path)
            self.assertIsNotNone(ckpt_loaded)
            assert ckpt_loaded is not None
            self.assertEqual(ckpt_loaded["scanMode"], "rapido")
            self.assertTrue(ckpt_loaded["part1HasDataChanges"])
            self.assertEqual(
                ckpt_loaded["forceBandRescanIds"],
                ["VODAFONE ESPAÑA, S.A.U. - 65660"],
            )

            # Verificar que en disco v2 NO se filtró `_forceBandRescan` ni `bandas`/`bandsScannedAt`
            disk_after_p1 = json.loads(ant_path.read_text(encoding="utf-8"))
            self.assertEqual(disk_after_p1["schemaVersion"], 2)
            for rec in disk_after_p1["antenas"]:
                self.assertNotIn("_forceBandRescan", rec)
                self.assertNotIn("bandas", rec)
                self.assertNotIn("frecuencias", rec)
                self.assertNotIn("bandsScannedAt", rec)
            disk_p1_by_gid = {r["gid"]: r for r in disk_after_p1["antenas"]}
            # Q3: la concesión con ';' devuelve concesiones=[] sin modificar el parseo
            self.assertEqual(disk_p1_by_gid["99001"]["concesiones"], [])

            summary_p1 = json.loads(summary_p1_path.read_text(encoding="utf-8"))
            self.assertTrue(summary_p1["hasMore"])
            self.assertTrue(summary_p1["hasDataChanges"])
            self.assertEqual(summary_p1["stopReason"], "time_budget")
            self.assertEqual(
                summary_p1["emptyHtmlStatusCounts"].get("valid_table_no_standard_ranges"),
                1,
            )

            # Parte 2: --enrich-bands-only --scan-mode rapido con --bands-checkpoint-file
            # Re-escanea únicamente 65660 (restaurado desde forceBandRescanIds) y omite 1502140, 2800100 y 99001!
            with (
                mock.patch("urllib.request.urlopen", side_effect=_make_urlopen(fetched_gids_p2)),
                mock.patch("time.sleep", return_value=None),
            ):
                rc2 = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--scan-mode",
                        "rapido",
                        "--workers",
                        "1",
                        "--delay",
                        "0.0",
                        "--skip-unico-sync",
                        "--bands-checkpoint-file",
                        str(ckpt_path),
                        "--summary-output",
                        str(summary_p2_path),
                    ]
                )
            self.assertEqual(rc2, 0)
            # 1 lectura inicial + 1 confirmación en calma (+1) por la baja parcial de V-800 en 65660;
            # ningún otro emplazamiento (1502140, 2800100, 99001) es consultado.
            self.assertEqual(fetched_gids_p2, ["65660", "65660"])
            disk_after_p2 = json.loads(ant_path.read_text(encoding="utf-8"))
            disk_p2_by_gid = {r["gid"]: r for r in disk_after_p2["antenas"]}
            self.assertEqual(
                disk_p2_by_gid["65660"]["concesiones"],
                [{"ref": "V-700", "freq": "768.00 - 778.00"}],
            )
            summary_p2 = json.loads(summary_p2_path.read_text(encoding="utf-8"))
            self.assertFalse(summary_p2["hasMore"])
            self.assertTrue(summary_p2["hasDataChanges"])
            self.assertEqual(summary_p2["stopReason"], "completed")

            # Tercera pasada en modo `rapido` con 0 cambios: 0 peticiones HTTP (ni 1502140 ni 99001 entran en bucle)
            with mock.patch(
                "urllib.request.urlopen",
                side_effect=AssertionError("Modo rapido no debe consultar estaciones ya escaneadas"),
            ):
                rc3 = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--scan-mode",
                        "rapido",
                        "--workers",
                        "1",
                        "--delay",
                        "0.0",
                        "--skip-unico-sync",
                    ]
                )
            self.assertEqual(rc3, 0)

    def test_schema_v2_serialization_hydration_zero_change_and_enrich_bands_only(
        self,
    ) -> None:
        # 1) Serialización v2 no destructiva + hidratación v1/v2 + fusiones sobre registros v2 crudos
        v1_like_rec = {
            "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001",
            "gid": "2800001",
            "op": "movistar",
            "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
            "lat": 40.4168,
            "lon": -3.7038,
            "dir": "PUERTA DEL SOL 1",
            "mun": "MADRID",
            "prov": "MADRID",
            "bandas": ["700 MHz", "1500 MHz", "3500 MHz", "26 GHz"],
            "frecuencias": [
                "25.70 - 26.70",
                "758.00 - 768.00",
                "1452.00 - 1492.00",
                "3600.00 - 3700.00",
            ],
            "concesiones": [
                {"ref": "R-26", "freq": "25.70 - 26.70"},
                {"ref": "R-700", "freq": "758.00 - 768.00"},
                {"ref": "R-1500", "freq": "1452.00 - 1492.00"},
                {"ref": "R-3500", "freq": "3600.00 - 3700.00"},
            ],
            "bandsScannedAt": "2026-12-01T23:00:00Z",
            "_forceBandRescan": True,
        }
        mem_ds = fa.build_dataset(
            [dict(v1_like_rec)],
            crawl_stats={"requestsCount": 1, "durationSeconds": 0.1, "gridBoxesVisited": 1, "subdividedBoxes": 0, "zoomParam": 7, "delaySeconds": 0.0, "isPartialSeed": True},
            updated_at="2026-12-01T23:00:00Z",
        )
        self.assertEqual(mem_ds["schemaVersion"], 2)

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            ant_path = tmp / "antenas.json"
            nov_path = tmp / "novedades.json"
            elim_path = tmp / "eliminaciones.json"
            unico_path = tmp / "unico-5g.json"
            meta_path = tmp / "meta.json"
            status_path = tmp / "scan-status.json"
            summary_path = tmp / "scan-summary.json"
            ckpt_path = tmp / "bands-checkpoint.json.gz"

            # write_compact_dataset NO muta mem_ds["antenas"][0] en memoria
            fa.write_compact_dataset(mem_ds, ant_path)
            self.assertIn("bandas", mem_ds["antenas"][0])
            self.assertIn("bandsScannedAt", mem_ds["antenas"][0])
            self.assertTrue(mem_ds["antenas"][0].get("_forceBandRescan"))

            loaded_v2 = json.loads(ant_path.read_text(encoding="utf-8"))
            self.assertEqual(loaded_v2["schemaVersion"], 2)
            raw_v2_rec = loaded_v2["antenas"][0]
            self.assertNotIn("bandas", raw_v2_rec)
            self.assertNotIn("frecuencias", raw_v2_rec)
            self.assertNotIn("bandsScannedAt", raw_v2_rec)
            self.assertNotIn("_forceBandRescan", raw_v2_rec)

            # Hidratación copy-on-write sin mutar raw_v2_rec
            hydrated_rec = fa.hydrate_record_rf_fields(raw_v2_rec)
            self.assertNotIn("bandas", raw_v2_rec)
            self.assertEqual(hydrated_rec["bandas"], v1_like_rec["bandas"])
            self.assertEqual(hydrated_rec["frecuencias"], v1_like_rec["frecuencias"])
            # Estación vacía legacy [] -> bandas=[], frecuencias=[]
            empty_h = fa.hydrate_record_rf_fields({"id": "E1", "concesiones": []})
            self.assertEqual(empty_h["bandas"], [])
            self.assertEqual(empty_h["frecuencias"], [])
            # Estación sin escanear (sin concesiones) -> permanece sin bandas/frecuencias
            unscanned_h = fa.hydrate_record_rf_fields({"id": "U1"})
            self.assertNotIn("bandas", unscanned_h)
            self.assertNotIn("frecuencias", unscanned_h)

            # Fusión sobre registros v2 crudos sin hidratación previa conserva bandas/frecuencias/concesiones
            v2_voda_pair = [
                {
                    "id": "VODAFONE ESPAÑA, S.A.U. - 144693",
                    "gid": "144693",
                    "op": "vodafone",
                    "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                    "lat": 42.897686,
                    "lon": -8.704622,
                    "dir": "CL A",
                    "mun": "A CORUÑA",
                    "prov": "A CORUÑA",
                    "concesiones": [{"ref": "V1", "freq": "768.00 - 778.00"}],
                },
                {
                    "id": "VODAFONE ESPAÑA, S.A.U. - 0144693",
                    "gid": "0144693",
                    "op": "vodafone",
                    "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                    "lat": 42.897700,
                    "lon": -8.704622,
                    "dir": "CL A",
                    "mun": "A CORUÑA",
                    "prov": "A CORUÑA",
                    "concesiones": [{"ref": "V2", "freq": "3500.00 - 3600.00"}],
                },
            ]
            fused_v2, n_fused = fa.fuse_vodafone_duplicates(v2_voda_pair)
            self.assertEqual(n_fused, 1)
            self.assertEqual(fused_v2[0]["bandas"], ["700 MHz", "3500 MHz"])
            self.assertEqual(len(fused_v2[0]["concesiones"]), 2)

            # 2) Migración inicial v1 -> v2 (sin cambios en MINETUR) -> hasDataChanges=True
            v1_disk_doc = {
                "updatedAt": "2026-12-01T23:00:00Z",
                "sourceUrl": fa.PORTAL_SOURCE_URL,
                "total": 1,
                "crawlStats": {"requestsCount": 1, "durationSeconds": 0.1, "gridBoxesVisited": 1, "subdividedBoxes": 0, "zoomParam": 7, "delaySeconds": 0.0, "isPartialSeed": True, "bandsPopulatedCount": 1},
                "operators": mem_ds["operators"],
                "provinces": mem_ds["provinces"],
                "antenas": [
                    {k: v for k, v in v1_like_rec.items() if not k.startswith("_")}
                ],
            }
            ant_path.write_text(json.dumps(v1_disk_doc, ensure_ascii=False), encoding="utf-8")
            nov_doc = fa.build_novedades_dataset([], scan_id="prev-scan", updated_at="2026-12-01T23:00:00Z")
            fa.write_novedades_dataset(nov_doc, nov_path)
            elim_doc = fa.build_eliminaciones_dataset(
                [
                    {
                        "id": "del-ant:OLD-GONE",
                        "tipo": "antena",
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "codigo": "2800001",
                        "antennaId": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001",
                        "scannedAt": "2026-11-30T10:00:00Z",
                        "fecha": "30/11/2026 11:00:00",
                        "scanId": "prev-scan",
                    }
                ],
                scan_id="prev-scan",
                updated_at="2026-12-01T23:00:00Z",
                census_antenas=v1_disk_doc,
            )
            fa.write_eliminaciones_dataset(elim_doc, elim_path)
            unico_seed = {
                "schemaVersion": 1,
                "program": "UNICO 5G Redes Activas",
                "updatedAt": "2026-11-24T18:07:06Z",
                "total": 1,
                "fase1Total": 1,
                "fase2Total": 0,
                "fase2ProjectsTotal": 0,
                "operators": {"movistar": {"key": "movistar", "label": "Telefonica", "total": 1, "fase1": 1, "fase2": 0, "proyectosFase2": 0, "entities": []}},
                "antenas": [{"id": "u-1", "fase": 1, "op": "movistar", "empresa": "TELEFONICA", "ccaa": "Madrid", "prov": "MADRID", "mun": "Madrid", "lat": 40.4168, "lon": -3.7038}],
            }
            unico_path.write_text(json.dumps(unico_seed, ensure_ascii=False), encoding="utf-8")

            html_same = """
            <h2>CARACTERISTICAS TÉCNICAS</h2>
            <table>
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>R-26</td><td>25.70 - 26.70</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>R-700</td><td>758.00 - 768.00</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>R-1500</td><td>1452.00 - 1492.00</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>R-3500</td><td>3600.00 - 3700.00</td></tr>
            </table>
            """

            class _FakeResp:
                def __init__(self, body: bytes) -> None:
                    self._body = body

                def read(self) -> bytes:
                    return self._body

                def __enter__(self) -> "_FakeResp":
                    return self

                def __exit__(self, *_: object) -> None:
                    return None

            raw_census_only = {
                k: v
                for k, v in v1_like_rec.items()
                if k not in ("bandas", "frecuencias", "concesiones", "bandsScannedAt", "_forceBandRescan")
            }

            def _make_crawl_ds(ts: str) -> dict:
                return fa.build_dataset(
                    [dict(raw_census_only)],
                    crawl_stats={"requestsCount": 1, "durationSeconds": 0.1, "gridBoxesVisited": 1, "subdividedBoxes": 0, "zoomParam": 7, "delaySeconds": 0.0, "isPartialSeed": True},
                    updated_at=ts,
                )

            with (
                mock.patch.object(fa.InfoantenasCrawler, "crawl", return_value=_make_crawl_ds("2026-12-02T01:00:00Z")),
                mock.patch("urllib.request.urlopen", return_value=_FakeResp(html_same.encode("iso-8859-1"))),
                mock.patch("time.sleep", return_value=None),
            ):
                rc_mig = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--preserve-from",
                        str(ant_path),
                        "--fetch-bands",
                        "--scan-mode",
                        "rapido",
                        "--novedades-output",
                        str(nov_path),
                        "--eliminaciones-output",
                        str(elim_path),
                        "--unico-output",
                        str(unico_path),
                        "--meta-output",
                        str(meta_path),
                        "--status-output",
                        str(status_path),
                        "--summary-output",
                        str(summary_path),
                        "--bands-checkpoint-file",
                        str(ckpt_path),
                        "--delay",
                        "0.0",
                        "--workers",
                        "1",
                    ]
                )
            self.assertEqual(rc_mig, 0)
            mig_summary = json.loads(summary_path.read_text(encoding="utf-8"))
            self.assertTrue(mig_summary["hasDataChanges"])
            self.assertFalse(mig_summary["hasMore"])
            self.assertFalse(ckpt_path.exists())
            migrated_ant = json.loads(ant_path.read_text(encoding="utf-8"))
            self.assertEqual(migrated_ant["schemaVersion"], 2)
            self.assertEqual(migrated_ant["updatedAt"], "2026-12-02T01:00:00Z")
            self.assertEqual(
                json.loads(unico_path.read_text(encoding="utf-8"))["declaredUpdatedAt"],
                "2026-12-02T01:00:00Z",
            )
            self.assertTrue(meta_path.exists())

            # 3) Escaneo completo (full crawl) con 0 cambios semánticos:
            #    - Los 5 ficheros en disco quedan byte-a-byte y mtime intactos (ni force_novedades ni UNICO los tocan)
            #    - Ningún callback de progreso emite state="completed" prematuramente
            #    - scan-status.json final tiene noChanges=True y completedDatasetUpdatedAt == prior_updated_at
            five_files = (ant_path, nov_path, elim_path, unico_path, meta_path)
            bytes_before = {p: p.read_bytes() for p in five_files}
            mtimes_before = {p: p.stat().st_mtime_ns for p in five_files}
            seen_mid_states: list[str] = []
            orig_write_status = fa.write_scan_status_file

            def _spy_write_status(payload: dict, path: Path) -> None:
                seen_mid_states.append(str(payload.get("state")))
                orig_write_status(payload, path)

            with (
                mock.patch.object(fa.InfoantenasCrawler, "crawl", return_value=_make_crawl_ds("2026-12-02T02:00:00Z")),
                mock.patch("urllib.request.urlopen", side_effect=lambda *_a, **_kw: _FakeResp(html_same.encode("iso-8859-1"))),
                mock.patch.object(fa, "write_scan_status_file", side_effect=_spy_write_status),
                mock.patch("time.sleep", return_value=None),
            ):
                rc_zero = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--preserve-from",
                        str(ant_path),
                        "--fetch-bands",
                        "--scan-mode",
                        "completo",
                        "--novedades-output",
                        str(nov_path),
                        "--eliminaciones-output",
                        str(elim_path),
                        "--unico-output",
                        str(unico_path),
                        "--meta-output",
                        str(meta_path),
                        "--status-output",
                        str(status_path),
                        "--summary-output",
                        str(summary_path),
                        "--bands-checkpoint-file",
                        str(ckpt_path),
                        "--delay",
                        "0.0",
                        "--workers",
                        "1",
                    ]
                )
            self.assertEqual(rc_zero, 0)
            # Solo la escritura final emite "completed"; todas las intermedias deben ser "running"
            self.assertGreaterEqual(len(seen_mid_states), 2)
            self.assertTrue(all(s == "running" for s in seen_mid_states[:-1]), msg=seen_mid_states)
            self.assertEqual(seen_mid_states[-1], "completed")

            for p in five_files:
                self.assertEqual(p.read_bytes(), bytes_before[p], msg=f"{p.name} fue modificado en 0-change")
                self.assertEqual(p.stat().st_mtime_ns, mtimes_before[p], msg=f"mtime de {p.name} cambió")
            self.assertFalse(ckpt_path.exists())
            self.assertFalse(ant_path.with_name(ant_path.name + ".staging.tmp").exists())

            zero_summary = json.loads(summary_path.read_text(encoding="utf-8"))
            self.assertFalse(zero_summary["hasDataChanges"])
            self.assertTrue(zero_summary["overallNoChanges"])
            self.assertFalse(zero_summary["hasMore"])
            self.assertEqual(zero_summary["scanMode"], "completo")
            self.assertEqual(zero_summary["bandRequestsCount"], 1)

            zero_status = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(zero_status["state"], "completed")
            self.assertTrue(zero_status["noChanges"])
            self.assertEqual(zero_status["scanMode"], "completo")
            self.assertEqual(zero_status["completedDatasetUpdatedAt"], "2026-12-02T01:00:00Z")
            self.assertIn("checkedAt", zero_status)

            # 4) --enrich-bands-only con 0 cambios: tampoco toca ninguno de los 5 ficheros en disco
            with (
                mock.patch("urllib.request.urlopen", side_effect=lambda *_a, **_kw: _FakeResp(html_same.encode("iso-8859-1"))),
                mock.patch("time.sleep", return_value=None),
            ):
                rc_enrich_zero = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--scan-mode",
                        "completo",
                        "--novedades-output",
                        str(nov_path),
                        "--eliminaciones-output",
                        str(elim_path),
                        "--unico-output",
                        str(unico_path),
                        "--meta-output",
                        str(meta_path),
                        "--status-output",
                        str(status_path),
                        "--summary-output",
                        str(summary_path),
                        "--delay",
                        "0.0",
                        "--workers",
                        "1",
                    ]
                )
            self.assertEqual(rc_enrich_zero, 0)
            for p in five_files:
                self.assertEqual(p.read_bytes(), bytes_before[p], msg=f"{p.name} tocado en --enrich-bands-only 0-change")
                self.assertEqual(p.stat().st_mtime_ns, mtimes_before[p])
            enrich_zero_status = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertTrue(enrich_zero_status["noChanges"])
            self.assertEqual(enrich_zero_status["completedDatasetUpdatedAt"], "2026-12-02T01:00:00Z")

            # 5) Parte 2 con 0 cambios pero part1HasDataChanges=True en checkpoint -> overallNoChanges=False y SIN noChanges=True
            fa.write_bands_checkpoint(
                ckpt_path,
                scan_id="part-test",
                started_at="2026-12-02T03:00:00Z",
                scan_mode="completo",
                part1_has_data_changes=True,
                scanned_at_by_id={},
                force_band_rescan_ids=set(),
            )
            with (
                mock.patch("urllib.request.urlopen", side_effect=lambda *_a, **_kw: _FakeResp(html_same.encode("iso-8859-1"))),
                mock.patch("time.sleep", return_value=None),
            ):
                rc_p2_from_p1 = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--bands-checkpoint-file",
                        str(ckpt_path),
                        "--status-output",
                        str(status_path),
                        "--summary-output",
                        str(summary_path),
                        "--skip-unico-sync",
                        "--delay",
                        "0.0",
                        "--workers",
                        "1",
                    ]
                )
            self.assertEqual(rc_p2_from_p1, 0)
            p2_sum = json.loads(summary_path.read_text(encoding="utf-8"))
            self.assertFalse(p2_sum["hasDataChanges"])
            self.assertTrue(p2_sum["part1HasDataChanges"])
            self.assertFalse(p2_sum["overallNoChanges"])
            p2_st = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(p2_st["state"], "completed")
            self.assertNotIn("noChanges", p2_st)

            # 6) Con --skip-novedades activo, un cambio en stillExistsInCensus de eliminaciones.json
            #    se detecta incondicionalmente y actualiza eliminaciones.json (Challenge 2)
            tampered_elim = json.loads(elim_path.read_text(encoding="utf-8"))
            tampered_elim["eliminaciones"][0]["stillExistsInCensus"] = False
            fa.write_eliminaciones_dataset(tampered_elim, elim_path)
            with (
                mock.patch.object(fa.InfoantenasCrawler, "crawl", return_value=_make_crawl_ds("2026-12-02T04:00:00Z")),
                mock.patch("time.sleep", return_value=None),
            ):
                rc_skip_refresh = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--preserve-from",
                        str(ant_path),
                        "--skip-novedades",
                        "--eliminaciones-output",
                        str(elim_path),
                        "--unico-output",
                        str(unico_path),
                        "--meta-output",
                        str(meta_path),
                        "--summary-output",
                        str(summary_path),
                        "--delay",
                        "0.0",
                    ]
                )
            self.assertEqual(rc_skip_refresh, 0)
            skip_sum = json.loads(summary_path.read_text(encoding="utf-8"))
            self.assertTrue(skip_sum["eliminacionesCensusChanged"])
            self.assertTrue(skip_sum["hasDataChanges"])
            repaired_elim = json.loads(elim_path.read_text(encoding="utf-8"))
            self.assertTrue(repaired_elim["eliminaciones"][0]["stillExistsInCensus"])

    def test_aimd_controller_soft_start_additive_ramp_multiplicative_backoff_and_html_anomaly_ratchet(
        self,
    ) -> None:
        clock = FakeClock()

        # 1) Arranque suave en 22 req/s, baseline EWMA tras 100 peticiones y rampa aditiva +2.5 cada 200 limpias hasta 90
        client = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=True,
            aimd_start_rps=22.0,
            aimd_min_rps=20.0,
            aimd_max_rps=90.0,
        )
        self.assertEqual(client.get_current_rps(), 22.0)
        self.assertIsNone(client._baseline_ewma_s)

        # 100 peticiones limpias de 0.10 s -> baseline fijado con suelo mínimo 0.15 s
        for _ in range(100):
            client._record_success_latency(0.10)
        self.assertIsNotNone(client._baseline_ewma_s)
        self.assertAlmostEqual(client._baseline_ewma_s, 0.15, places=4)
        self.assertEqual(client.get_current_rps(), 22.0)

        # Otras 100 peticiones limpias -> completa ventana de 200 -> AI +2.5 (24.5 req/s)
        for _ in range(100):
            client._record_success_latency(0.12)
        self.assertAlmostEqual(client.get_current_rps(), 24.5, places=4)

        # pace_global_rate nunca supera min(max_rps, _current_rps)
        t0 = clock.time()
        for _ in range(5):
            client.pace_global_rate(10.0, clock_fn=clock.time, sleep_fn=clock.sleep)
        # caller pide 10 req/s (< 24.5 actual) -> espera 0.4 s exactos
        self.assertAlmostEqual(clock.time() - t0, 0.4, places=4)

        clock_aimd = FakeClock()
        client_pace = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=True,
            aimd_start_rps=20.0,
            aimd_min_rps=20.0,
            aimd_max_rps=90.0,
        )
        t1 = clock_aimd.time()
        for _ in range(5):
            client_pace.pace_global_rate(90.0, clock_fn=clock_aimd.time, sleep_fn=clock_aimd.sleep)
        # caller pide 90 req/s (> 20 actual) -> AIMD limita a 20 req/s (4 intervalos de 0.05 s = 0.20 s)
        self.assertAlmostEqual(clock_aimd.time() - t1, 0.20, places=4)

        # Seguir rampando hasta alcanzar el techo 90.0 req/s
        for _ in range(28 * 200):
            client._record_success_latency(0.12)
        self.assertAlmostEqual(client.get_current_rps(), 90.0, places=4)
        self.assertAlmostEqual(client.aimd_peak_rps, 90.0, places=4)

        # 2) MD suave (x0.85) ante EWMA alto sostenido (>=50 peticiones > 1.20 s)
        for _ in range(80):
            client._record_success_latency(1.80)
        self.assertLess(client.get_current_rps(), 90.0)
        self.assertGreaterEqual(client.get_current_rps(), 20.0)
        self.assertGreaterEqual(client.aimd_throttle_events, 1)

        # Volver a estabilizar latencia baja y subir hasta > 75 req/s
        for _ in range(40 * 200):
            client._record_success_latency(0.12)
        self.assertAlmostEqual(client.get_current_rps(), 90.0, places=4)

        # 3) Timeout aislado: MD suave (x0.85) sin saturar _adaptive_delay_s a 0.5 s
        client.record_timeout_event(clock_fn=clock.time)
        self.assertAlmostEqual(client.get_current_rps(), 90.0 * 0.85, places=4)
        self.assertLess(client.get_adaptive_delay(), 0.2)

        # Segundo timeout dentro de 15 s (ráfaga): MD duro (x0.70) + 2 ventanas hold
        clock.sleep(2.0)
        rps_before_burst = client.get_current_rps()
        client.record_timeout_event(clock_fn=clock.time)
        self.assertAlmostEqual(client.get_current_rps(), rps_before_burst * 0.70, places=4)
        self.assertEqual(client._hold_windows_remaining, 2)

        # 4) Ventanas de hold: 2x200 limpias mantienen RPS estable; la 3ª vuelve a subir +2.5
        rps_held = client.get_current_rps()
        for _ in range(200):
            client._record_success_latency(0.12)
        self.assertAlmostEqual(client.get_current_rps(), rps_held, places=4)
        self.assertEqual(client._hold_windows_remaining, 1)
        for _ in range(200):
            client._record_success_latency(0.12)
        self.assertAlmostEqual(client.get_current_rps(), rps_held, places=4)
        self.assertEqual(client._hold_windows_remaining, 0)
        for _ in range(200):
            client._record_success_latency(0.12)
        self.assertAlmostEqual(client.get_current_rps(), rps_held + 2.5, places=4)

        # 5) HTTP 429/503 (record_throttle_signal): MD duro (x0.70) + hold 2 + piso _aimd_min_rps
        rps_before_429 = client.get_current_rps()
        client.record_throttle_signal(10.0, clock_fn=clock.time)
        self.assertAlmostEqual(
            client.get_current_rps(),
            max(20.0, rps_before_429 * 0.70),
            places=4,
        )
        self.assertEqual(client._hold_windows_remaining, 2)

        # 6) Anomalías HTML (>=2 en 15 s) por encima de 75 req/s: MD duro + ratcheting del techo
        #    manteniendo SOFT_ANOMALY_BURST_THRESHOLD=3 para `burst_active`.
        ratchet_client = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=True,
            aimd_start_rps=88.0,
            aimd_min_rps=20.0,
            aimd_max_rps=90.0,
        )
        c1, b1 = ratchet_client.record_soft_anomaly(clock_fn=clock.time)
        self.assertEqual((c1, b1), (1, False))
        self.assertAlmostEqual(ratchet_client._effective_ceiling_rps, 90.0, places=4)

        c2, b2 = ratchet_client.record_soft_anomaly(clock_fn=clock.time)
        self.assertEqual((c2, b2), (2, False))  # SOFT_ANOMALY_BURST_THRESHOLD sigue siendo 3
        expected_ceiling = max(70.0, 88.0 * 0.85)  # 74.8 req/s
        self.assertAlmostEqual(ratchet_client._effective_ceiling_rps, expected_ceiling, places=4)
        self.assertAlmostEqual(ratchet_client.get_current_rps(), 88.0 * 0.70, places=4)

        c3, b3 = ratchet_client.record_soft_anomaly(clock_fn=clock.time)
        self.assertEqual((c3, b3), (3, True))

        # Rampa posterior permanece en el techo reducido (74.8 req/s) en ventana corta
        # (tras hold y rampa quedan ~4401 req en el techo < AIMD_CEILING_RECOVERY_CLEAN_REQS)
        for _ in range(30 * 200):
            ratchet_client._record_success_latency(0.12)
        self.assertAlmostEqual(ratchet_client.get_current_rps(), expected_ceiling, places=4)

        # Ratchet proporcional también con techos graduales altos (110/120/130/140); en 75.0 no recorta el techo
        for high_ceiling in (110.0, 120.0, 130.0, 140.0):
            hc = fa._ThreadLocalKeepAliveClient(
                aimd_enabled=True,
                aimd_start_rps=high_ceiling,
                aimd_min_rps=20.0,
                aimd_max_rps=high_ceiling,
            )
            hc.record_soft_anomaly(clock_fn=clock.time, source_key="g1")
            hc.record_soft_anomaly(clock_fn=clock.time, source_key="g2")
            self.assertAlmostEqual(hc._effective_ceiling_rps, high_ceiling * 0.85, places=4)
            self.assertAlmostEqual(hc.get_current_rps(), high_ceiling * 0.70, places=4)
        at_75 = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=True, aimd_start_rps=75.0, aimd_min_rps=20.0, aimd_max_rps=120.0
        )
        at_75.record_soft_anomaly(clock_fn=clock.time, source_key="g1")
        at_75.record_soft_anomaly(clock_fn=clock.time, source_key="g2")
        self.assertAlmostEqual(at_75._effective_ceiling_rps, 120.0, places=4)
        self.assertAlmostEqual(at_75.get_current_rps(), 75.0 * 0.70, places=4)

        # 7) Telemetría get_aimd_stats y modo rollback --disable-aimd en BandEnricher
        stats = ratchet_client.get_aimd_stats()
        self.assertTrue(stats["aimdEnabled"])
        for key in (
            "aimdEnabled",
            "aimdStartRps",
            "aimdPeakRps",
            "aimdMinRps",
            "aimdFinalRps",
            "aimdEffectiveCeilingRps",
            "aimdThrottleEvents",
        ):
            self.assertIn(key, stats)

        enr_rollback = fa.BandEnricher(
            delay_seconds=0.0,
            max_requests_per_second=75.0,
            disable_aimd=True,
        )
        self.assertFalse(enr_rollback.get_aimd_stats()["aimdEnabled"])
        self.assertEqual(enr_rollback.max_requests_per_second, 75.0)

        enr_auto = fa.BandEnricher(delay_seconds=0.0)
        self.assertTrue(enr_auto.get_aimd_stats()["aimdEnabled"])
        self.assertEqual(enr_auto.max_requests_per_second, 90.0)
        self.assertEqual(enr_auto.get_aimd_stats()["aimdStartRps"], 60.0)

    def test_keepalive_connection_handoff_reuses_warm_sockets_and_skips_cold_stagger(
        self,
    ) -> None:
        accepted_sockets: set[tuple[str, int]] = set()
        seen_cookies: list[str] = []

        class _WarmHandoffHandler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, format: str, *args: object) -> None:  # noqa: A002
                return None

            def do_GET(self) -> None:  # noqa: N802
                accepted_sockets.add(self.client_address)
                seen_cookies.append(str(self.headers.get("Cookie") or ""))
                body = b'{"ok":true}'
                self.send_response(200)
                if not self.headers.get("Cookie"):
                    self.send_header("Set-Cookie", "JSESSIONID=WARM123; Path=/; HttpOnly")
                self.send_header("Connection", "keep-alive")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        server = ThreadingHTTPServer(("127.0.0.1", 0), _WarmHandoffHandler)
        port = server.server_address[1]
        srv_thread = threading.Thread(target=server.serve_forever, daemon=True)
        srv_thread.start()
        census_client = fa._ThreadLocalKeepAliveClient(connect_stagger_seconds=0.50)
        bands_client = fa._ThreadLocalKeepAliveClient(connect_stagger_seconds=0.50)
        try:
            url = f"http://127.0.0.1:{port}/VCTEL/test"
            census_client.fetch_bytes(url, headers={"User-Agent": "Test/1.0"}, timeout=20.0)
            self.assertEqual(len(accepted_sockets), 1)

            handed = census_client.extract_idle_connections()
            self.assertEqual(len(handed), 1)
            self.assertEqual(bands_client.seed_idle_connections(handed), 1)

            with mock.patch.object(
                bands_client,
                "_pace_cold_connect",
                wraps=bands_client._pace_cold_connect,
            ) as stagger_spy:
                bands_client.fetch_bytes(
                    url, headers={"User-Agent": "Test/1.0"}, timeout=10.0
                )
                self.assertEqual(stagger_spy.call_count, 0)

            # Reutilizó el mismo socket TCP del censo sin abrir uno nuevo y conservó JSESSIONID
            self.assertEqual(len(accepted_sockets), 1)
            self.assertEqual(seen_cookies[-1], "JSESSIONID=WARM123")
            conn_after = getattr(bands_client._tls, "conn", None)
            self.assertIsNotNone(conn_after)
            assert conn_after is not None
            self.assertEqual(conn_after.timeout, 10.0)
        finally:
            census_client.close_all()
            bands_client.close_all()
            server.shutdown()
            server.server_close()
            srv_thread.join(timeout=3.0)

    def test_verify_missing_antennas_preserves_warm_census_connections_for_handoff(
        self,
    ) -> None:
        recorded_requests: list[tuple[str, tuple[str, int], str]] = []
        neighbor_payload = json.dumps(
            {
                "type": "FeatureCollection",
                "features": [
                    {
                        "type": "Feature",
                        "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - NEIGHBOR_1",
                        "geometry": {"type": "Point", "coordinates": [-3.701, 40.401]},
                        "properties": {
                            "Operador": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                            "Gis_ID": "NEIGHBOR_1",
                            "Direccion": "CL NEIGHBOR_1",
                            "Municipio": "MADRID",
                            "Provincia": "MADRID",
                        },
                    }
                ],
            }
        ).encode("utf-8")

        class _CensusAndVerifyHandler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, format: str, *args: object) -> None:  # noqa: A002
                return None

            def do_GET(self) -> None:  # noqa: N802
                cookie = str(self.headers.get("Cookie") or "")
                recorded_requests.append((self.path, self.client_address, cookie))
                body = (
                    neighbor_payload
                    if self.path.startswith("/VCTEL/infoantenasGeoJSON.do")
                    else b"<html>ok</html>"
                )
                self.send_response(200)
                if not cookie:
                    self.send_header(
                        "Set-Cookie", "JSESSIONID=CENSUS_WARM; Path=/; HttpOnly"
                    )
                self.send_header("Connection", "keep-alive")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        server = ThreadingHTTPServer(("127.0.0.1", 0), _CensusAndVerifyHandler)
        port = server.server_address[1]
        srv_thread = threading.Thread(target=server.serve_forever, daemon=True)
        srv_thread.start()
        clock = FakeClock()
        crawler = fa.InfoantenasCrawler(
            delay_seconds=0.0,
            workers=1,
            sleep_fn=clock.sleep,
            clock_fn=clock.time,
        )
        crawler.set_keep_connections_open(True)
        bands_client = fa._ThreadLocalKeepAliveClient(connect_stagger_seconds=0.50)
        missing = [
            {
                "id": "ORANGE ESPAGNE, S.A.U. - GONE_1",
                "gid": "GONE_1",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.40,
                "lon": -3.70,
                "dir": "CL GONE_1",
                "mun": "MADRID",
                "prov": "MADRID",
                "concesiones": [{"ref": "M M -1", "freq": "758.00 - 768.00"}],
            }
        ]
        try:
            with mock.patch.object(
                fa,
                "ENDPOINT_URL",
                f"http://127.0.0.1:{port}/VCTEL/infoantenasGeoJSON.do",
            ):
                # 1) Consulta censal normal: deja 1 conexión Keep-Alive caliente + JSESSIONID
                feats = crawler._http_fetch_bbox((-3.80, 40.30, -3.60, 40.50))
                self.assertEqual(len(feats), 1)
                self.assertEqual(len(recorded_requests), 1)
                census_socket = recorded_requests[0][1]

                # 2) Verificación de antena ausente: usa sesión aislada sin cerrar ni contaminar
                #    las conexiones calientes del censo
                restored, confirmed = crawler.verify_missing_antennas(missing)
                self.assertEqual(restored, [])
                self.assertEqual(confirmed, {"ORANGE ESPAGNE, S.A.U. - GONE_1"})
                self.assertEqual(len(recorded_requests), 2)
                verify_socket = recorded_requests[1][1]
                verify_cookie = recorded_requests[1][2]
                self.assertNotEqual(verify_socket, census_socket)
                self.assertEqual(verify_cookie, "")

                # 3) Las conexiones Keep-Alive del censo siguen intactas para transferirlas a BandEnricher
                handed = crawler.extract_idle_connections()
                self.assertEqual(len(handed), 1)
                self.assertEqual(bands_client.seed_idle_connections(handed), 1)

                with mock.patch.object(
                    bands_client,
                    "_pace_cold_connect",
                    wraps=bands_client._pace_cold_connect,
                ) as stagger_spy:
                    bands_client.fetch_bytes(
                        f"http://127.0.0.1:{port}/VCTEL/detalleEstacion.do?emplazamiento=NEIGHBOR_1",
                        headers={"User-Agent": "Test/1.0"},
                        timeout=10.0,
                    )
                    self.assertEqual(stagger_spy.call_count, 0)

                self.assertEqual(len(recorded_requests), 3)
                self.assertEqual(recorded_requests[2][1], census_socket)
                self.assertEqual(recorded_requests[2][2], "JSESSIONID=CENSUS_WARM")
        finally:
            crawler.close_http_connections()
            bands_client.close_all()
            server.shutdown()
            server.server_close()
            srv_thread.join(timeout=3.0)

    def test_soft_anomaly_deduplicates_retries_of_same_gid_without_throttling_aimd(
        self,
    ) -> None:
        clock = FakeClock()
        client = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=True, aimd_start_rps=88.0, aimd_max_rps=90.0
        )
        # 3 reintentos del MISMO GID roto (p. ej. 3800418 en 7 s) cuentan como 1 único origen:
        # no disparan AIMD MD, ni ratchet de techo, ni cooldown global.
        c1, b1 = client.record_soft_anomaly(clock_fn=clock.time, source_key="3800418")
        clock.sleep(2.5)
        c2, b2 = client.record_soft_anomaly(clock_fn=clock.time, source_key="3800418")
        clock.sleep(4.5)
        c3, b3 = client.record_soft_anomaly(clock_fn=clock.time, source_key="3800418")
        self.assertEqual((c1, c2, c3), (1, 1, 1))
        self.assertFalse(b1 or b2 or b3)
        self.assertAlmostEqual(client.get_current_rps(), 88.0, places=4)
        self.assertEqual(client.get_aimd_stats()["aimdThrottleEvents"], 0)
        self.assertEqual(client.get_aimd_stats()["aimdEffectiveCeilingRps"], 90.0)
        self.assertEqual(client._cooldown_until, 0.0)

        # Un 2.º GID DISTINTO dentro de la ventana de 15 s sí dispara MD + ratchet
        clock.sleep(1.0)
        c4, b4 = client.record_soft_anomaly(clock_fn=clock.time, source_key="4300784")
        self.assertEqual(c4, 2)
        self.assertFalse(b4)
        self.assertLess(client.get_current_rps(), 88.0)
        self.assertLess(client.get_aimd_stats()["aimdEffectiveCeilingRps"], 90.0)
        self.assertEqual(client.get_aimd_stats()["aimdThrottleEvents"], 1)

        # Un 3.er GID DISTINTO dentro de 15 s sí activa burst_active y cooldown global
        clock.sleep(1.0)
        c5, b5 = client.record_soft_anomaly(clock_fn=clock.time, source_key="9999999")
        self.assertEqual(c5, 3)
        self.assertTrue(b5)
        self.assertGreater(client._cooldown_until, clock.time())

    def test_timeout_burst_coalesces_simultaneous_md_cuts_and_preserves_sustained_backoff(
        self,
    ) -> None:
        clock = FakeClock()
        client = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=True,
            aimd_start_rps=65.0,
            aimd_min_rps=20.0,
            aimd_max_rps=90.0,
        )

        # 1) Timeout aislado (t=0.0): recorte suave x0.85 sin ventanas de hold
        client.record_timeout_event(clock_fn=clock.time)
        rps_after_t1 = 65.0 * 0.85
        self.assertAlmostEqual(client.get_current_rps(), rps_after_t1, places=4)
        self.assertEqual(client.get_aimd_stats()["aimdThrottleEvents"], 1)
        self.assertEqual(client._hold_windows_remaining, 0)
        self.assertAlmostEqual(client.get_adaptive_delay(), 0.03, places=4)

        # 2) Segundo timeout (+0.5 s): escala a ráfaga con un único MD duro x0.70 + 2 ventanas hold
        clock.sleep(0.5)
        client.record_timeout_event(clock_fn=clock.time)
        rps_after_burst1 = rps_after_t1 * 0.70
        delay_after_burst1 = client.get_adaptive_delay()
        self.assertAlmostEqual(client.get_current_rps(), rps_after_burst1, places=4)
        self.assertEqual(client.get_aimd_stats()["aimdThrottleEvents"], 2)
        self.assertEqual(client._hold_windows_remaining, 2)
        self.assertAlmostEqual(delay_after_burst1, 0.075, places=4)

        # 3) Timeouts #3..#5 del mismo ramp-up frío dentro de TIMEOUT_BURST_MD_COALESCE_SECONDS:
        #    coalescen sin apilar nuevos x0.70 ni disparar _adaptive_delay_s, pero refrescan hold y cooldown.
        client._clean_window_reqs = 120
        client._hold_windows_remaining = 1
        for step_s in (0.5, 0.5, 0.5, 2.5):
            clock.sleep(step_s)
            client.record_timeout_event(clock_fn=clock.time)
            self.assertAlmostEqual(client.get_current_rps(), rps_after_burst1, places=4)
            self.assertEqual(client.get_aimd_stats()["aimdThrottleEvents"], 2)
            self.assertAlmostEqual(client.get_adaptive_delay(), delay_after_burst1, places=4)
            self.assertEqual(client._clean_window_reqs, 0)
            self.assertEqual(client._hold_windows_remaining, 2)
            self.assertAlmostEqual(client._cooldown_until, clock.time() + 1.0, places=4)

        # 4) Congestión sostenida: al cumplirse TIMEOUT_BURST_MD_COALESCE_SECONDS desde el último
        #    MD duro (t=0.5 -> t=5.5; el ancla NO se deslizó con los coalescidos), aplica un nuevo x0.70.
        clock.sleep(1.0)  # t = 5.5 s (5.0 s desde el MD duro de t = 0.5 s)
        client.record_timeout_event(clock_fn=clock.time)
        rps_after_burst2 = rps_after_burst1 * 0.70
        self.assertAlmostEqual(client.get_current_rps(), rps_after_burst2, places=4)
        self.assertEqual(client.get_aimd_stats()["aimdThrottleEvents"], 3)
        self.assertGreater(client.get_adaptive_delay(), delay_after_burst1)

        # 5) Señales independientes (HTTP 429/503) NO se ven suprimidas por la coalescencia de timeouts
        clock.sleep(0.3)
        client.record_throttle_signal(2.0, clock_fn=clock.time)
        self.assertAlmostEqual(
            client.get_current_rps(), max(20.0, rps_after_burst2 * 0.70), places=4
        )
        self.assertEqual(client.get_aimd_stats()["aimdThrottleEvents"], 4)

        # 6) Modo rollback (--disable-aimd): tampoco satura _adaptive_delay_s a 0.5 s ante ráfaga simultánea
        clock_no_aimd = FakeClock()
        client_no_aimd = fa._ThreadLocalKeepAliveClient(aimd_enabled=False)
        client_no_aimd.record_timeout_event(clock_fn=clock_no_aimd.time)
        clock_no_aimd.sleep(0.5)
        client_no_aimd.record_timeout_event(clock_fn=clock_no_aimd.time)
        delay_burst = client_no_aimd.get_adaptive_delay()
        for _ in range(4):
            clock_no_aimd.sleep(0.5)
            client_no_aimd.record_timeout_event(clock_fn=clock_no_aimd.time)
        self.assertAlmostEqual(client_no_aimd.get_adaptive_delay(), delay_burst, places=4)
        clock_no_aimd.sleep(fa.TIMEOUT_BURST_MD_COALESCE_SECONDS)
        client_no_aimd.record_timeout_event(clock_fn=clock_no_aimd.time)
        self.assertGreater(client_no_aimd.get_adaptive_delay(), delay_burst)

    def test_soft_anomaly_burst_coalesces_simultaneous_md_and_ratchet_across_all_profiles(
        self,
    ) -> None:
        # 1) Todos los perfiles AIMD del workflow (85, 90, 110, 120/auto, 130, 140):
        #    una ráfaga simultánea de 45 GIDs distintos en ~0.3 s (caso real run 49685609594)
        #    aplica un único MD x0.70, un único ratchet x0.85 y congela _adaptive_delay_s,
        #    manteniendo burst_active=True y el cooldown global de 15 s.
        for ceiling in (85.0, 90.0, 110.0, 120.0, 130.0, 140.0):
            with self.subTest(aimd_ceiling=ceiling):
                clock = FakeClock()
                client = fa._ThreadLocalKeepAliveClient(
                    aimd_enabled=True,
                    aimd_start_rps=ceiling,
                    aimd_min_rps=20.0,
                    aimd_max_rps=ceiling,
                )
                c1, b1 = client.record_soft_anomaly(
                    clock_fn=clock.time, source_key="ANDR0001"
                )
                self.assertEqual((c1, b1), (1, False))
                self.assertAlmostEqual(client.get_current_rps(), ceiling, places=4)
                self.assertEqual(client.get_aimd_stats()["aimdThrottleEvents"], 0)
                self.assertIsNone(client._last_soft_anomaly_burst_md_ts)

                # Reintento del mismo GID no dispara MD ni fija el ancla de ráfaga
                clock.sleep(0.01)
                cd, bd = client.record_soft_anomaly(
                    clock_fn=clock.time, source_key="ANDR0001"
                )
                self.assertEqual((cd, bd), (1, False))
                self.assertEqual(client.get_aimd_stats()["aimdThrottleEvents"], 0)
                self.assertIsNone(client._last_soft_anomaly_burst_md_ts)

                # 2.º GID distinto: dispara único MD x0.70 y único ratchet x0.85
                clock.sleep(0.01)
                t_burst1 = clock.time()
                c2, b2 = client.record_soft_anomaly(
                    clock_fn=clock.time, source_key="ANDR0002"
                )
                expected_rps1 = ceiling * 0.70
                expected_ceil1 = max(70.0, ceiling * 0.85)
                delay_after_burst1 = client.get_adaptive_delay()
                self.assertEqual((c2, b2), (2, False))
                self.assertAlmostEqual(client.get_current_rps(), expected_rps1, places=4)
                self.assertAlmostEqual(
                    client._effective_ceiling_rps, expected_ceil1, places=4
                )
                self.assertEqual(client.get_aimd_stats()["aimdThrottleEvents"], 1)
                self.assertAlmostEqual(delay_after_burst1, 0.115, places=4)
                self.assertAlmostEqual(
                    client._last_soft_anomaly_burst_md_ts or 0.0, t_burst1, places=4
                )

                # GIDs #3..#45 dentro de ~0.3 s: coalescen sin apilar MD/ratchet/retardo
                client._clean_window_reqs = 120
                client._hold_windows_remaining = 1
                last_count, last_burst = 0, False
                for idx in range(3, 46):
                    clock.sleep(0.007)
                    last_count, last_burst = client.record_soft_anomaly(
                        clock_fn=clock.time, source_key=f"ANDR{idx:04d}"
                    )
                self.assertEqual((last_count, last_burst), (45, True))
                self.assertAlmostEqual(client.get_current_rps(), expected_rps1, places=4)
                self.assertAlmostEqual(
                    client._effective_ceiling_rps, expected_ceil1, places=4
                )
                self.assertEqual(client.get_aimd_stats()["aimdThrottleEvents"], 1)
                self.assertAlmostEqual(
                    client.get_adaptive_delay(), delay_after_burst1, places=4
                )
                self.assertEqual(client._clean_window_reqs, 0)
                self.assertEqual(client._hold_windows_remaining, 2)
                self.assertAlmostEqual(
                    client._cooldown_until, clock.time() + 15.0, places=4
                )
                self.assertAlmostEqual(
                    client._last_soft_anomaly_burst_md_ts or 0.0, t_burst1, places=4
                )

                # Aún justo antes de cumplirse el ancla no deslizante (4.9 s): sigue coalesciendo
                clock.sleep((t_burst1 + fa.SOFT_ANOMALY_BURST_MD_COALESCE_SECONDS - 0.1) - clock.time())
                client.record_soft_anomaly(clock_fn=clock.time, source_key="ANDR0046")
                self.assertAlmostEqual(client.get_current_rps(), expected_rps1, places=4)
                self.assertAlmostEqual(
                    client._effective_ceiling_rps, expected_ceil1, places=4
                )
                self.assertEqual(client.get_aimd_stats()["aimdThrottleEvents"], 1)
                self.assertAlmostEqual(
                    client.get_adaptive_delay(), delay_after_burst1, places=4
                )

                # 2) Congestión sostenida: al cumplirse 5.0 s desde t_burst1 aplica nuevo MD
                #    y segundo ratchet solo si la tasa previa seguía por encima de 75 req/s.
                clock.sleep(0.1)
                client.record_soft_anomaly(clock_fn=clock.time, source_key="ANDR0047")
                expected_rps2 = max(20.0, expected_rps1 * 0.70)
                expected_ceil2 = (
                    min(expected_ceil1, max(70.0, expected_rps1 * 0.85))
                    if expected_rps1 > 75.0
                    else expected_ceil1
                )
                self.assertAlmostEqual(client.get_current_rps(), expected_rps2, places=4)
                self.assertAlmostEqual(
                    client._effective_ceiling_rps, expected_ceil2, places=4
                )
                self.assertEqual(client.get_aimd_stats()["aimdThrottleEvents"], 2)
                self.assertGreater(client.get_adaptive_delay(), delay_after_burst1)

                # 3) Señales independientes (timeout y HTTP 429/503) no quedan suprimidas
                clock.sleep(0.2)
                client.record_timeout_event(clock_fn=clock.time)
                expected_rps3 = max(20.0, expected_rps2 * 0.85)
                self.assertAlmostEqual(client.get_current_rps(), expected_rps3, places=4)
                self.assertEqual(client.get_aimd_stats()["aimdThrottleEvents"], 3)

                clock.sleep(0.2)
                client.record_throttle_signal(2.0, clock_fn=clock.time)
                expected_rps4 = max(20.0, expected_rps3 * 0.70)
                self.assertAlmostEqual(client.get_current_rps(), expected_rps4, places=4)
                self.assertEqual(client.get_aimd_stats()["aimdThrottleEvents"], 4)

        # 4) Perfiles fijos rollback (--disable-aimd: 60 y 75): no satura _adaptive_delay_s a 0.5 s
        for fixed_rps in (60.0, 75.0):
            with self.subTest(fixed_rps=fixed_rps):
                clock_no_aimd = FakeClock()
                client_no_aimd = fa._ThreadLocalKeepAliveClient(
                    aimd_enabled=False,
                    aimd_start_rps=fixed_rps,
                    aimd_max_rps=fixed_rps,
                )
                client_no_aimd.record_soft_anomaly(
                    clock_fn=clock_no_aimd.time, source_key="F1"
                )
                clock_no_aimd.sleep(0.01)
                client_no_aimd.record_soft_anomaly(
                    clock_fn=clock_no_aimd.time, source_key="F2"
                )
                delay_burst = client_no_aimd.get_adaptive_delay()
                self.assertAlmostEqual(delay_burst, 0.115, places=4)
                for idx in range(3, 25):
                    clock_no_aimd.sleep(0.01)
                    client_no_aimd.record_soft_anomaly(
                        clock_fn=clock_no_aimd.time, source_key=f"F{idx}"
                    )
                self.assertAlmostEqual(
                    client_no_aimd.get_adaptive_delay(), delay_burst, places=4
                )
                self.assertEqual(
                    client_no_aimd.get_aimd_stats()["aimdThrottleEvents"], 0
                )
                self.assertGreater(client_no_aimd._cooldown_until, clock_no_aimd.time())
                clock_no_aimd.sleep(fa.SOFT_ANOMALY_BURST_MD_COALESCE_SECONDS)
                client_no_aimd.record_soft_anomaly(
                    clock_fn=clock_no_aimd.time, source_key="F99"
                )
                self.assertGreater(client_no_aimd.get_adaptive_delay(), delay_burst)

    def test_aimd_ceiling_recovery_and_counter_resets(self) -> None:
        self.assertEqual(fa.DEFAULT_AIMD_MIN_RPS, 20.0)
        self.assertEqual(fa.DEFAULT_AIMD_START_RPS, 60.0)
        self.assertEqual(fa.LATENCY_MD_COALESCE_SECONDS, 5.0)
        self.assertEqual(fa.AIMD_CEILING_RECOVERY_CLEAN_REQS, 5000)
        self.assertEqual(fa.AIMD_CEILING_RECOVERY_STEP_RPS, 5.0)

        clock = FakeClock()
        client = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=True,
            aimd_start_rps=120.0,
            aimd_min_rps=20.0,
            aimd_max_rps=120.0,
        )
        # Ratchet 120 -> 102 req/s, MD 120 -> 84 req/s, hold=2
        with self.assertLogs(level="INFO"):
            client.record_soft_anomaly(clock_fn=clock.time, source_key="R1")
            clock.sleep(0.05)
            client.record_soft_anomaly(clock_fn=clock.time, source_key="R2")
        self.assertAlmostEqual(client._effective_ceiling_rps, 102.0, places=4)
        self.assertAlmostEqual(client.get_current_rps(), 84.0, places=4)
        self.assertEqual(client._hold_windows_remaining, 2)
        self.assertEqual(client._ceiling_clean_reqs, 0)

        # Durante las 2 ventanas de hold (400 req) y la rampa por debajo del techo (7*200 + 199 req),
        # _ceiling_clean_reqs permanece en 0 y no se emiten logs INFO.
        with self.assertNoLogs(level="INFO"):
            for _ in range((2 * 200) + (7 * 200) + 199):
                client._record_success_latency(0.12)
        self.assertAlmostEqual(client.get_current_rps(), 101.5, places=4)
        self.assertEqual(client._hold_windows_remaining, 0)
        self.assertEqual(client._ceiling_clean_reqs, 0)

        # La petición 200 de la 8.ª ventana alcanza 102.0 y cuenta como la 1.ª limpia en el techo.
        with self.assertNoLogs(level="INFO"):
            client._record_success_latency(0.12)
        self.assertAlmostEqual(client.get_current_rps(), 102.0, places=4)
        self.assertEqual(client._ceiling_clean_reqs, 1)

        # Hasta 5000 - 1 limpias en el techo no se sube el techo ni se emite INFO.
        with self.assertNoLogs(level="INFO"):
            for _ in range(fa.AIMD_CEILING_RECOVERY_CLEAN_REQS - 2):
                client._record_success_latency(0.12)
        self.assertEqual(
            client._ceiling_clean_reqs, fa.AIMD_CEILING_RECOVERY_CLEAN_REQS - 1
        )
        self.assertAlmostEqual(client._effective_ceiling_rps, 102.0, places=4)

        # La petición 5000 recupera +5.0 (102 -> 107), reinicia contador y loguea fuera de _lock.
        lock_states: list[bool] = []
        orig_info = fa.logging.info

        def _spy_info(*args: object, **kwargs: object) -> None:
            lock_states.append(client._lock.locked())
            orig_info(*args, **kwargs)

        with (
            mock.patch.object(fa.logging, "info", side_effect=_spy_info),
            self.assertLogs(level="INFO") as rec_logs,
        ):
            client._record_success_latency(0.12)
        self.assertAlmostEqual(client._effective_ceiling_rps, 107.0, places=4)
        self.assertAlmostEqual(client.get_current_rps(), 102.0, places=4)
        self.assertEqual(client._ceiling_clean_reqs, 0)
        self.assertEqual(lock_states, [False])
        self.assertEqual(len(rec_logs.output), 1)
        self.assertIn(
            "AIMD techo recuperado (+5.0 tras 5000 req limpias): 102.00 -> 107.00 req/s (max=120.0, actual=102.00)",
            rec_logs.output[0],
        )

        # Tras 4999 peticiones adicionales desde el último cierre de ventana, _clean_window_reqs=199:
        # 1 petición completa la ventana (102 -> 104.5) y las 199 siguientes mantienen _ceiling_clean_reqs=0;
        # la siguiente cierra la segunda ventana y alcanza el nuevo techo 107.0.
        self.assertEqual(client._clean_window_reqs, 199)
        with self.assertNoLogs(level="INFO"):
            for _ in range(200):
                client._record_success_latency(0.12)
        self.assertAlmostEqual(client.get_current_rps(), 104.5, places=4)
        self.assertEqual(client._ceiling_clean_reqs, 0)
        with self.assertNoLogs(level="INFO"):
            client._record_success_latency(0.12)
        self.assertAlmostEqual(client.get_current_rps(), 107.0, places=4)
        self.assertEqual(client._ceiling_clean_reqs, 1)

        # Tope en aimd_max_rps: desde 118.0 (max 120.0) sube solo +2.0 al llegar a 5000 y deja de contar.
        cap_client = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=True,
            aimd_start_rps=118.0,
            aimd_min_rps=20.0,
            aimd_max_rps=120.0,
        )
        cap_client._effective_ceiling_rps = 118.0
        with self.assertNoLogs(level="INFO"):
            for _ in range(fa.AIMD_CEILING_RECOVERY_CLEAN_REQS - 1):
                cap_client._record_success_latency(0.12)
        self.assertAlmostEqual(cap_client._effective_ceiling_rps, 118.0, places=4)
        self.assertEqual(
            cap_client._ceiling_clean_reqs, fa.AIMD_CEILING_RECOVERY_CLEAN_REQS - 1
        )
        with self.assertLogs(level="INFO") as cap_logs:
            cap_client._record_success_latency(0.12)
        self.assertAlmostEqual(cap_client._effective_ceiling_rps, 120.0, places=4)
        self.assertEqual(cap_client._ceiling_clean_reqs, 0)
        self.assertEqual(len(cap_logs.output), 1)
        self.assertIn(
            "AIMD techo recuperado (+2.0 tras 5000 req limpias): 118.00 -> 120.00 req/s (max=120.0, actual=118.00)",
            cap_logs.output[0],
        )
        with self.assertNoLogs(level="INFO"):
            for _ in range(200):
                cap_client._record_success_latency(0.12)
        self.assertAlmostEqual(cap_client.get_current_rps(), 120.0, places=4)
        self.assertEqual(cap_client._ceiling_clean_reqs, 0)

        # Con hold_windows_remaining > 0 no incrementa _ceiling_clean_reqs aunque ya esté en el techo.
        hold_client = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=True,
            aimd_start_rps=100.0,
            aimd_min_rps=20.0,
            aimd_max_rps=120.0,
        )
        hold_client._effective_ceiling_rps = 100.0
        hold_client._hold_windows_remaining = 1
        for _ in range(50):
            hold_client._record_success_latency(0.12)
        self.assertEqual(hold_client._ceiling_clean_reqs, 0)

        # Reinicios del contador:
        # a) is_high_latency reinicia a 0 (incluso antes de racha 50).
        hl_client = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=True,
            aimd_start_rps=100.0,
            aimd_min_rps=20.0,
            aimd_max_rps=120.0,
        )
        hl_client._effective_ceiling_rps = 100.0
        hl_client._ceiling_clean_reqs = 500
        with self.assertNoLogs(level="INFO"):
            hl_client._record_success_latency(1.50)
        self.assertEqual(hl_client._ceiling_clean_reqs, 0)
        self.assertEqual(hl_client._high_latency_streak, 1)

        # b) Anomalía suave aislada (recent_count == 1) y reintento duplicado (already_in_window)
        #    NO reinician _ceiling_clean_reqs ni loguean recorte.
        iso_client = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=True,
            aimd_start_rps=100.0,
            aimd_min_rps=20.0,
            aimd_max_rps=120.0,
        )
        iso_client._effective_ceiling_rps = 100.0
        iso_client._ceiling_clean_reqs = 777
        with self.assertNoLogs(level="INFO"):
            iso_client.record_soft_anomaly(clock_fn=clock.time, source_key="BROKEN1")
            clock.sleep(0.5)
            iso_client.record_soft_anomaly(clock_fn=clock.time, source_key="BROKEN1")
        self.assertEqual(iso_client._ceiling_clean_reqs, 777)

        # c) Ráfaga de anomalías (MD) y su in_burst_coalesce sí reinician a 0.
        clock.sleep(0.5)
        with self.assertLogs(level="INFO"):
            iso_client.record_soft_anomaly(clock_fn=clock.time, source_key="BROKEN2")
        self.assertEqual(iso_client._ceiling_clean_reqs, 0)
        iso_client._ceiling_clean_reqs = 432
        clock.sleep(0.5)
        with self.assertNoLogs(level="INFO"):
            iso_client.record_soft_anomaly(clock_fn=clock.time, source_key="BROKEN3")
        self.assertEqual(iso_client._ceiling_clean_reqs, 0)

        # d) Timeout aislado, ráfaga de timeouts, in_burst_coalesce, congestión y throttle reinician a 0.
        to_client = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=True,
            aimd_start_rps=100.0,
            aimd_min_rps=20.0,
            aimd_max_rps=120.0,
        )
        to_client._effective_ceiling_rps = 100.0
        to_client._ceiling_clean_reqs = 321
        with self.assertLogs(level="INFO"):
            to_client.record_timeout_event(clock_fn=clock.time)
        self.assertEqual(to_client._ceiling_clean_reqs, 0)

        clock.sleep(0.5)
        to_client._ceiling_clean_reqs = 222
        with self.assertLogs(level="INFO"):
            to_client.record_timeout_event(clock_fn=clock.time)
        self.assertEqual(to_client._ceiling_clean_reqs, 0)

        clock.sleep(0.5)
        to_client._ceiling_clean_reqs = 111
        with self.assertNoLogs(level="INFO"):
            to_client.record_timeout_event(clock_fn=clock.time)
        self.assertEqual(to_client._ceiling_clean_reqs, 0)

        to_client._ceiling_clean_reqs = 88
        with self.assertLogs(level="INFO"):
            to_client._record_congestion_event(bump_delay_s=0.02, clock_fn=clock.time)
        self.assertEqual(to_client._ceiling_clean_reqs, 0)

        to_client._ceiling_clean_reqs = 77
        with self.assertLogs(level="INFO"):
            to_client.record_throttle_signal(2.0, clock_fn=clock.time)
        self.assertEqual(to_client._ceiling_clean_reqs, 0)

    def test_aimd_md_and_ratchet_info_logging(self) -> None:
        clock = FakeClock()

        # 1) 10 anomalías HTML simultáneas de GIDs distintos -> exactamente 1 INFO con tasa y techo.
        soft_client = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=True,
            aimd_start_rps=120.0,
            aimd_min_rps=20.0,
            aimd_max_rps=120.0,
        )
        lock_states: list[bool] = []
        orig_info = fa.logging.info

        def _spy_info(*args: object, **kwargs: object) -> None:
            lock_states.append(soft_client._lock.locked())
            orig_info(*args, **kwargs)

        with (
            mock.patch.object(fa.logging, "info", side_effect=_spy_info),
            self.assertLogs(level="INFO") as soft_logs,
        ):
            for idx in range(10):
                soft_client.record_soft_anomaly(
                    clock_fn=clock.time, source_key=f"SIM_{idx}"
                )
                clock.sleep(0.05)
        self.assertEqual(len(soft_logs.output), 1)
        self.assertEqual(lock_states, [False])
        self.assertIn(
            "AIMD recorte (ráfaga de anomalías HTML): 120.00 -> 84.00 req/s | techo 120.00 -> 102.00 req/s | hold=2",
            soft_logs.output[0],
        )

        # 2) Anomalía HTML con _current_rps <= 75.0 -> no baja techo, muestra techo=120.00.
        low_soft = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=True,
            aimd_start_rps=75.0,
            aimd_min_rps=20.0,
            aimd_max_rps=120.0,
        )
        with self.assertLogs(level="INFO") as low_logs:
            low_soft.record_soft_anomaly(clock_fn=clock.time, source_key="L1")
            clock.sleep(0.05)
            low_soft.record_soft_anomaly(clock_fn=clock.time, source_key="L2")
        self.assertEqual(len(low_logs.output), 1)
        self.assertIn(
            "AIMD recorte (ráfaga de anomalías HTML): 75.00 -> 52.50 req/s | techo=120.00 req/s | hold=2",
            low_logs.output[0],
        )

        # 3) Racha de latencia alta >= 50 -> exactamente 1 INFO en la 50.ª petición,
        #    coalescida durante LATENCY_MD_COALESCE_SECONDS (5.0 s, ancla no deslizante)
        #    y habilitada de nuevo tras vencer la ventana.
        hl_client = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=True,
            aimd_start_rps=100.0,
            aimd_min_rps=20.0,
            aimd_max_rps=100.0,
        )
        t_hl0 = clock.time()
        with self.assertNoLogs(level="INFO"):
            for _ in range(49):
                hl_client._record_success_latency(1.50, clock_fn=clock.time)
        with self.assertLogs(level="INFO") as hl_logs:
            hl_client._record_success_latency(1.50, clock_fn=clock.time)
        self.assertEqual(len(hl_logs.output), 1)
        self.assertIn(
            "AIMD recorte (latencia alta): 100.00 -> 85.00 req/s | techo=100.00 req/s | hold=0",
            hl_logs.output[0],
        )
        self.assertEqual(hl_client.aimd_throttle_events, 1)
        self.assertAlmostEqual(hl_client._last_latency_md_ts, t_hl0, places=4)

        # 100 peticiones altas más en 2.0 s (< 5.0 s): dos rachas de 50 coalescidas sin nuevo recorte ni INFO
        with self.assertNoLogs(level="INFO"):
            for _ in range(100):
                clock.sleep(0.02)
                hl_client._record_success_latency(1.50, clock_fn=clock.time)
        self.assertAlmostEqual(hl_client.get_current_rps(), 85.0, places=4)
        self.assertEqual(hl_client.aimd_throttle_events, 1)
        self.assertEqual(hl_client._high_latency_streak, 0)
        self.assertAlmostEqual(hl_client._last_latency_md_ts, t_hl0, places=4)

        # Pasados 5.5 s (>= 5.0 s desde el ancla t_hl0), 50 nuevas altas sí aplican un segundo recorte
        clock.sleep(3.5)
        with self.assertNoLogs(level="INFO"):
            for _ in range(49):
                hl_client._record_success_latency(1.50, clock_fn=clock.time)
        with self.assertLogs(level="INFO") as hl_logs2:
            hl_client._record_success_latency(1.50, clock_fn=clock.time)
        self.assertEqual(len(hl_logs2.output), 1)
        self.assertIn(
            "AIMD recorte (latencia alta): 85.00 -> 72.25 req/s | techo=100.00 req/s | hold=0",
            hl_logs2.output[0],
        )
        self.assertAlmostEqual(hl_client.get_current_rps(), 72.25, places=4)
        self.assertEqual(hl_client.aimd_throttle_events, 2)
        self.assertGreater(hl_client._last_latency_md_ts, t_hl0)

        # 4) record_throttle_signal (motivo por defecto y explícito) y congestión no-timeout.
        th_client = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=True,
            aimd_start_rps=100.0,
            aimd_min_rps=20.0,
            aimd_max_rps=100.0,
        )
        with self.assertLogs(level="INFO") as th_logs:
            th_client.record_throttle_signal(2.0, clock_fn=clock.time)
        self.assertEqual(len(th_logs.output), 1)
        self.assertIn(
            "AIMD recorte (throttle): 100.00 -> 70.00 req/s | techo=100.00 req/s | hold=2",
            th_logs.output[0],
        )
        with self.assertLogs(level="INFO") as th_http_logs:
            th_client.record_throttle_signal(
                2.0, clock_fn=clock.time, reason="HTTP 429"
            )
        self.assertEqual(len(th_http_logs.output), 1)
        self.assertIn(
            "AIMD recorte (HTTP 429): 70.00 -> 49.00 req/s | techo=100.00 req/s | hold=2",
            th_http_logs.output[0],
        )
        with self.assertLogs(level="INFO") as cong_logs:
            th_client._record_congestion_event(
                bump_delay_s=0.02,
                clock_fn=clock.time,
                reason="socket Keep-Alive roto",
            )
        self.assertEqual(len(cong_logs.output), 1)
        self.assertIn("AIMD recorte (socket Keep-Alive roto):", cong_logs.output[0])

        # 5) Timeout aislado (1 INFO), ráfaga de timeouts (1 INFO), y coalescidos (0 INFO).
        to_client = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=True,
            aimd_start_rps=100.0,
            aimd_min_rps=20.0,
            aimd_max_rps=100.0,
        )
        with self.assertLogs(level="INFO") as t1_logs:
            to_client.record_timeout_event(clock_fn=clock.time)
        self.assertEqual(len(t1_logs.output), 1)
        self.assertIn(
            "AIMD recorte (timeout aislado): 100.00 -> 85.00 req/s | techo=100.00 req/s | hold=0",
            t1_logs.output[0],
        )
        clock.sleep(0.5)
        with self.assertLogs(level="INFO") as t2_logs:
            to_client.record_timeout_event(clock_fn=clock.time)
        self.assertEqual(len(t2_logs.output), 1)
        self.assertIn(
            "AIMD recorte (ráfaga de timeouts): 85.00 -> 59.50 req/s | techo=100.00 req/s | hold=2",
            t2_logs.output[0],
        )
        with self.assertNoLogs(level="INFO"):
            for _ in range(5):
                clock.sleep(0.5)
                to_client.record_timeout_event(clock_fn=clock.time)

        # 6) aimd_enabled=False no emite ningún INFO ante ninguna señal.
        disabled = fa._ThreadLocalKeepAliveClient(
            aimd_enabled=False,
            aimd_start_rps=75.0,
            aimd_min_rps=20.0,
            aimd_max_rps=75.0,
        )
        with self.assertNoLogs(level="INFO"):
            for _ in range(60):
                disabled._record_success_latency(1.50)
            for _ in range(5):
                disabled.record_timeout_event(clock_fn=clock.time)
                clock.sleep(0.2)
            disabled.record_throttle_signal(5.0, clock_fn=clock.time, reason="HTTP 503")
            disabled._record_congestion_event(
                bump_delay_s=0.03, clock_fn=clock.time, reason="HTTP 502"
            )
            for idx in range(5):
                disabled.record_soft_anomaly(
                    clock_fn=clock.time, source_key=f"OFF_{idx}"
                )
                clock.sleep(0.1)

    def test_discard_tls_cookies_reuses_socket_and_post_cooldown_connect_grace(
        self,
    ) -> None:
        # 1) discard_tls_cookies rota JSESSIONID (y limpia _conn_meta) conservando el mismo socket TCP,
        #    mientras que discard_tls_session sigue cerrando y abriendo un socket nuevo.
        seen_cookies: list[str | None] = []
        seen_ports: list[int] = []
        session_counter = 0

        class _KeepAliveCookieHandler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, format: str, *args: object) -> None:  # noqa: A002
                return None

            def do_GET(self) -> None:  # noqa: N802
                nonlocal session_counter
                cookie_hdr = self.headers.get("Cookie")
                seen_cookies.append(cookie_hdr)
                seen_ports.append(self.client_address[1])
                body = b"<html>ok</html>"
                self.send_response(200)
                if not cookie_hdr:
                    session_counter += 1
                    self.send_header(
                        "Set-Cookie",
                        f"JSESSIONID=KA_{session_counter}; Path=/VCTEL; HttpOnly",
                    )
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Connection", "keep-alive")
                self.end_headers()
                self.wfile.write(body)

        server = ThreadingHTTPServer(("127.0.0.1", 0), _KeepAliveCookieHandler)
        port = server.server_address[1]
        srv_thread = threading.Thread(target=server.serve_forever, daemon=True)
        srv_thread.start()
        live_client = fa._ThreadLocalKeepAliveClient()
        try:
            url = f"http://127.0.0.1:{port}/detalle"
            live_client.fetch_bytes(url, headers={"User-Agent": "Test/1.0"}, timeout=5.0)
            live_client.fetch_bytes(url, headers={"User-Agent": "Test/1.0"}, timeout=5.0)
            conn_before = live_client._tls.conn
            live_client.discard_tls_cookies()
            self.assertIs(live_client._tls.conn, conn_before)
            self.assertEqual(live_client._conn_meta[id(conn_before)][3], {})

            live_client.fetch_bytes(url, headers={"User-Agent": "Test/1.0"}, timeout=5.0)
            live_client.fetch_bytes(url, headers={"User-Agent": "Test/1.0"}, timeout=5.0)
            self.assertEqual(
                seen_cookies,
                [None, "JSESSIONID=KA_1", None, "JSESSIONID=KA_2"],
            )
            self.assertEqual(len(set(seen_ports)), 1)

            # Confirmar que extract_idle_connections no hereda cookies tras discard_tls_cookies
            live_client.discard_tls_cookies()
            handed = live_client.extract_idle_connections()
            self.assertEqual(len(handed), 1)
            self.assertEqual(handed[0][4], {})
            for entry in handed:
                entry[1].close()
        finally:
            live_client.close_all()
            server.shutdown()
            server.server_close()
            srv_thread.join(timeout=3.0)

        # 2) _evaluate_detalle_html: primer intento bien formado limpia solo cookie;
        #    reintento (attempt>=1) o respuesta vacía/truncada descarta el socket TLS completo.
        enricher = fa.BandEnricher(delay_seconds=0.0, clock_fn=FakeClock().time)
        with (
            mock.patch.object(
                enricher._http_client, "discard_tls_cookies"
            ) as cookies_spy,
            mock.patch.object(
                enricher._http_client, "discard_tls_session"
            ) as session_spy,
        ):
            for status, expect_nonempty, exc_type in (
                ("invalid_emplazamiento", True, ValueError),
                ("invalid_emplazamiento", False, ValueError),
                ("error_page", True, ValueError),
                ("unexpected_html", True, ValueError),
                ("valid_table_empty_rows", True, fa._PendingEmptyBandsVerification),
                ("unknown_empty", True, ValueError),
            ):
                with self.subTest(status=status, expect_nonempty=expect_nonempty):
                    cookies_spy.reset_mock()
                    session_spy.reset_mock()
                    with (
                        mock.patch.object(
                            fa, "inspect_detalle_estacion_html", return_value=([], status)
                        ),
                        self.assertRaises(exc_type),
                    ):
                        enricher._evaluate_detalle_html(
                            "<html>x</html>",
                            attempt=0,
                            expect_nonempty=expect_nonempty,
                            live_http=True,
                            gid=f"G_{status}",
                        )
                    self.assertEqual(cookies_spy.call_count, 1)
                    self.assertEqual(session_spy.call_count, 0)

                    if status == "invalid_emplazamiento" and not expect_nonempty:
                        continue
                    cookies_spy.reset_mock()
                    session_spy.reset_mock()
                    with (
                        mock.patch.object(
                            fa, "inspect_detalle_estacion_html", return_value=([], status)
                        ),
                        self.assertRaises(exc_type),
                    ):
                        enricher._evaluate_detalle_html(
                            "<html>x</html>",
                            attempt=1,
                            expect_nonempty=expect_nonempty,
                            live_http=True,
                            gid=f"G_{status}",
                        )
                    self.assertEqual(cookies_spy.call_count, 0)
                    self.assertEqual(session_spy.call_count, 1)

            for broken_status in ("empty_html", "truncated_html"):
                cookies_spy.reset_mock()
                session_spy.reset_mock()
                with (
                    mock.patch.object(
                        fa,
                        "inspect_detalle_estacion_html",
                        return_value=([], broken_status),
                    ),
                    self.assertRaises(ValueError),
                ):
                    enricher._evaluate_detalle_html(
                        "",
                        attempt=0,
                        expect_nonempty=True,
                        live_http=True,
                        gid=f"G_{broken_status}",
                    )
                self.assertEqual(cookies_spy.call_count, 0)
                self.assertEqual(session_spy.call_count, 1)

        # 3) Margen de gracia post-cooldown para reconexiones TCP en frío:
        #    los sockets calientes reanudan en cooldown_until; los fríos esperan +POST_COOLDOWN_CONNECT_GRACE_S.
        clock = FakeClock()
        t0 = clock.time()
        client = fa._ThreadLocalKeepAliveClient(aimd_enabled=True, aimd_max_rps=140.0)
        for gid in ("B1", "B2", "B3"):
            client.record_soft_anomaly(clock_fn=clock.time, source_key=gid)
        cooldown_until = client._cooldown_until
        self.assertGreater(cooldown_until, t0)
        self.assertAlmostEqual(client._next_global_req_ts, cooldown_until, places=4)
        self.assertAlmostEqual(
            client._next_connect_ts,
            cooldown_until + fa.POST_COOLDOWN_CONNECT_GRACE_S,
            places=4,
        )

        clock.sleep(cooldown_until - clock.time())
        with mock.patch("time.sleep") as sleep_spy:
            client._pace_cold_connect("geoportal.minetur.gob.es", clock.time)
            client._pace_cold_connect("geoportal.minetur.gob.es", clock.time)
            client._pace_cold_connect("127.0.0.1", clock.time)
        self.assertEqual(sleep_spy.call_count, 2)
        self.assertAlmostEqual(
            sleep_spy.call_args_list[0].args[0],
            fa.POST_COOLDOWN_CONNECT_GRACE_S,
            places=4,
        )
        self.assertAlmostEqual(
            sleep_spy.call_args_list[1].args[0],
            fa.POST_COOLDOWN_CONNECT_GRACE_S + fa.CONNECT_STAGGER_SECONDS,
            places=4,
        )

    def test_mid_scan_invalid_emplazamiento_confirmed_absent_from_geojson_records_eliminacion(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            out_ant = tmp / "antenas.json"
            out_nov = tmp / "novedades.json"
            out_elim = tmp / "eliminaciones.json"
            out_meta = tmp / "meta.json"
            out_summary = tmp / "scan-summary.json"

            prior_records = [
                {
                    "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 3800418",
                    "gid": "3800418",
                    "op": "movistar",
                    "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                    "lat": 28.681,
                    "lon": -17.76725,
                    "dir": "C/ PALMA 1",
                    "mun": "SANTA CRUZ DE LA PALMA",
                    "prov": "SANTA CRUZ DE TENERIFE",
                    "bandas": ["800 MHz", "1800 MHz"],
                    "frecuencias": ["791.00 - 801.00", "1805.10 - 1824.90"],
                    "concesiones": [
                        {"ref": "TFTF-0001", "freq": "791.00 - 801.00"},
                        {"ref": "TFTF-0002", "freq": "1805.10 - 1824.90"},
                    ],
                },
                {
                    "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 4300784",
                    "gid": "4300784",
                    "op": "movistar",
                    "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                    "lat": 41.238947,
                    "lon": 1.153717,
                    "dir": "C/ ALBIOL 2",
                    "mun": "ALBIOL (L)",
                    "prov": "TARRAGONA",
                    "bandas": ["900 MHz"],
                    "frecuencias": ["935.10 - 949.90"],
                    "concesiones": [
                        {"ref": "TATA-0001", "freq": "935.10 - 949.90"},
                    ],
                },
                {
                    "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001",
                    "gid": "2800001",
                    "op": "movistar",
                    "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                    "lat": 40.4168,
                    "lon": -3.7038,
                    "dir": "C/ SOL 1",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "bandas": ["700 MHz"],
                    "frecuencias": ["758.00 - 768.00"],
                    "concesiones": [
                        {"ref": "MAMA-0001", "freq": "758.00 - 768.00"},
                    ],
                },
            ]
            prior_ds = fa.build_dataset(
                prior_records,
                crawl_stats={"requestsCount": 196, "durationSeconds": 10.0, "isPartialSeed": False},
                updated_at="2026-12-01T10:00:00Z",
            )
            fa.write_compact_dataset(prior_ds, out_ant)

            invalid_html = (
                "<html><body><table><tr><td align='center'>"
                "<b>C&oacute;digo de emplazamiento no v&aacute;lido</b>"
                "</td></tr></table></body></html>"
            )
            valid_html = (
                "<html><body><table><tr><th>OPERADOR</th><th>REFERENCIA</th><th>FRECUENCIA</th></tr>"
                "<tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>MAMA-0001</td><td>758.00 - 768.00</td></tr>"
                "</table></body></html>"
            )

            class _FakeMidScanCrawler:
                def __init__(self, *args: object, **kwargs: object) -> None:
                    self.requests_count = 196
                    self.records_by_id = {r["id"]: dict(r) for r in prior_records}
                    self.verify_called_with: list[str] = []

                def crawl(self, region: str = "all") -> dict[str, Any]:
                    # En el censo inicial todavía aparecían las 3 estaciones
                    return fa.build_dataset(
                        [
                            {k: v for k, v in r.items() if k not in ("bandas", "frecuencias", "concesiones")}
                            for r in prior_records
                        ],
                        crawl_stats={"requestsCount": 196, "durationSeconds": 10.0, "isPartialSeed": False},
                        updated_at="2026-12-02T23:08:30Z",
                    )

                def verify_missing_antennas(
                    self, missing_records: list[dict[str, Any]]
                ) -> tuple[list[dict[str, Any]], set[str]]:
                    self.verify_called_with = sorted(r["id"] for r in missing_records)
                    self.requests_count += len(missing_records) * 2
                    # 3800418 ya desapareció del GeoJSON -> baja confirmada;
                    # 4300784 todavía aparece en GeoJSON -> preservar como failedGid
                    still = [r for r in missing_records if r["gid"] == "4300784"]
                    confirmed = {r["id"] for r in missing_records if r["gid"] == "3800418"}
                    return still, confirmed

            def _fake_fetch_detalle(gid: str) -> str:
                if gid in ("3800418", "4300784"):
                    return invalid_html
                return valid_html

            orig_band_init = fa.BandEnricher.__init__

            def _patched_band_init(self_be: Any, *args: Any, **kwargs: Any) -> None:
                kwargs["fetch_fn"] = _fake_fetch_detalle
                kwargs["sleep_fn"] = lambda _s: None
                orig_band_init(self_be, *args, **kwargs)

            with (
                mock.patch.object(fa, "InfoantenasCrawler", _FakeMidScanCrawler),
                mock.patch.object(fa.BandEnricher, "__init__", _patched_band_init),
            ):
                rc = fa.main(
                    [
                        "--region",
                        "all",
                        "--output",
                        str(out_ant),
                        "--preserve-from",
                        str(out_ant),
                        "--fetch-bands",
                        "--scan-mode",
                        "completo",
                        "--workers",
                        "1",
                        "--delay",
                        "0.0",
                        "--novedades-output",
                        str(out_nov),
                        "--eliminaciones-output",
                        str(out_elim),
                        "--meta-output",
                        str(out_meta),
                        "--summary-output",
                        str(out_summary),
                        "--skip-unico-sync",
                    ]
                )

            self.assertEqual(rc, 0)
            final_ds = json.loads(out_ant.read_text(encoding="utf-8"))
            final_ids = {a["id"] for a in final_ds["antenas"]}
            # 3800418 fue dada de baja confirmada; 4300784 y 2800001 se conservan
            self.assertNotIn("TELEFONICA MOVILES ESPAÑA, S.A.U. - 3800418", final_ids)
            self.assertIn("TELEFONICA MOVILES ESPAÑA, S.A.U. - 4300784", final_ids)
            self.assertIn("TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001", final_ids)
            self.assertEqual(final_ds["total"], 2)
            self.assertEqual(final_ds["crawlStats"]["failedGids"], ["4300784"])

            elim_doc = json.loads(out_elim.read_text(encoding="utf-8"))
            elims = elim_doc.get("eliminaciones") or []
            elim_ant_ids = [e["antennaId"] for e in elims if e.get("tipo") == "antena"]
            elim_freq_refs = sorted(
                e["codigoBanda"] for e in elims if e.get("tipo") == "frecuencia"
            )
            self.assertEqual(elim_ant_ids, ["TELEFONICA MOVILES ESPAÑA, S.A.U. - 3800418"])
            self.assertEqual(elim_freq_refs, ["TFTF-0001", "TFTF-0002"])
            self.assertTrue(all(not e.get("stillExistsInCensus") for e in elims))

            summary_doc = json.loads(out_summary.read_text(encoding="utf-8"))
            self.assertEqual(summary_doc["failedGidsCount"], 1)
            self.assertEqual(summary_doc["failedGids"], ["4300784"])
            self.assertEqual(summary_doc["removedAntennas"], 1)
            self.assertEqual(summary_doc["removedFrequencies"], 2)
            self.assertTrue(summary_doc["hasDataChanges"])

    def test_retry_after_http_date_and_60s_clamp_plus_census_global_rps_cap(self) -> None:
        # 1) _parse_retry_after_seconds: numérico, RFC 7231 HTTP-date UTC, pasado e inválido
        fixed_now = datetime(2026, 12, 2, 12, 0, 0, tzinfo=timezone.utc)
        self.assertAlmostEqual(fa._parse_retry_after_seconds("15") or 0.0, 15.0, places=4)
        self.assertAlmostEqual(fa._parse_retry_after_seconds("3.5") or 0.0, 3.5, places=4)
        self.assertAlmostEqual(
            fa._parse_retry_after_seconds(
                "Wed, 02 Dec 2026 12:00:45 GMT", now_fn=lambda: fixed_now
            )
            or 0.0,
            45.0,
            places=4,
        )
        past_wait = fa._parse_retry_after_seconds(
            "Wed, 02 Dec 2026 11:59:00 GMT", now_fn=lambda: fixed_now
        )
        self.assertIsNotNone(past_wait)
        assert past_wait is not None
        self.assertAlmostEqual(past_wait, 0.0, places=4)
        self.assertIsNone(fa._parse_retry_after_seconds(""))
        self.assertIsNone(fa._parse_retry_after_seconds("not-a-date"))

        # 2) Clamping a MAX_RETRY_AFTER_COOLDOWN_S (60.0 s) en record_throttle_signal
        clock = FakeClock()
        client = fa._ThreadLocalKeepAliveClient()
        t0 = clock.time()
        client.record_throttle_signal(45.0, clock_fn=clock.time)
        self.assertAlmostEqual(client._cooldown_until - t0, 45.0, places=4)

        client2 = fa._ThreadLocalKeepAliveClient()
        t1 = clock.time()
        client2.record_throttle_signal(180.0, clock_fn=clock.time)
        self.assertAlmostEqual(client2._cooldown_until - t1, 60.0, places=4)
        self.assertEqual(fa.MAX_RETRY_AFTER_COOLDOWN_S, 60.0)

        # 3) Integración real HTTP 429 con cabecera Retry-After en formato HTTP-date
        future_dt = datetime.now(timezone.utc)
        from email.utils import format_datetime
        from datetime import timedelta

        retry_date_hdr = format_datetime(future_dt + timedelta(seconds=35), usegmt=True)

        class _RetryAfterHandler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, format: str, *args: object) -> None:  # noqa: A002
                return None

            def do_GET(self) -> None:  # noqa: N802
                body = b"Too Many Requests"
                self.send_response(429)
                self.send_header("Retry-After", retry_date_hdr)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        server = ThreadingHTTPServer(("127.0.0.1", 0), _RetryAfterHandler)
        port = server.server_address[1]
        srv_thread = threading.Thread(target=server.serve_forever, daemon=True)
        srv_thread.start()
        http_client = fa._ThreadLocalKeepAliveClient(aimd_enabled=True, aimd_start_rps=60.0, aimd_max_rps=90.0)
        try:
            with self.assertRaises(urllib.error.HTTPError):
                http_client.fetch_bytes(
                    f"http://127.0.0.1:{port}/test429",
                    headers={"User-Agent": "Test/1.0"},
                    timeout=5.0,
                    clock_fn=clock.time,
                )
            cooldown_applied = http_client._cooldown_until - clock.time()
            self.assertGreaterEqual(cooldown_applied, 25.0)
            self.assertLessEqual(cooldown_applied, 60.0)
            self.assertAlmostEqual(http_client.get_current_rps(), 60.0 * 0.70, places=4)
        finally:
            http_client.close_all()
            server.shutdown()
            server.server_close()
            srv_thread.join(timeout=3.0)

        # 4) InfoantenasCrawler: tope global de RPS en modo secuencial y paralelo + default 0.0 con fetch_fn
        default_live_crawler = fa.InfoantenasCrawler(delay_seconds=0.0)
        self.assertEqual(default_live_crawler.max_census_rps, 25.0)

        default_mock_crawler = fa.InfoantenasCrawler(
            delay_seconds=0.0, fetch_fn=lambda _b, _z: []
        )
        self.assertEqual(default_mock_crawler.max_census_rps, 0.0)

        # Secuencial (workers=1) con max_census_rps=10.0 sobre 2 celdas sample -> espera >= 0.1 s
        seq_clock = FakeClock()
        t_seq = seq_clock.time()
        seq_crawler = fa.InfoantenasCrawler(
            delay_seconds=0.0,
            workers=1,
            max_census_rps=10.0,
            fetch_fn=lambda _b, _z: [],
            clock_fn=seq_clock.time,
            sleep_fn=seq_clock.sleep,
        )
        seq_crawler.crawl(region="sample")
        self.assertGreaterEqual(seq_clock.time() - t_seq, 0.1 - 1e-6)

        # Paralelo (workers=2) con max_census_rps=10.0 sobre 2 celdas sample -> pace_global_rate invocado
        par_clock = FakeClock()
        par_crawler = fa.InfoantenasCrawler(
            delay_seconds=0.0,
            workers=2,
            max_census_rps=10.0,
            fetch_fn=lambda _b, _z: [],
            clock_fn=par_clock.time,
            sleep_fn=par_clock.sleep,
        )
        with mock.patch.object(
            par_crawler._http_client,
            "pace_global_rate",
            wraps=par_crawler._http_client.pace_global_rate,
        ) as pace_spy:
            par_crawler.crawl(region="sample")
            self.assertEqual(pace_spy.call_count, 2)
            self.assertEqual(pace_spy.call_args.args[0], 10.0)

        # 5) BandEnricher(delay_seconds=0.0) sin fetch_fn mantiene activo max_requests_per_second=90.0
        enr_zero_delay = fa.BandEnricher(delay_seconds=0.0)
        self.assertEqual(enr_zero_delay.max_requests_per_second, 90.0)
        self.assertEqual(fa.CONNECT_STAGGER_SECONDS, 0.30)

    def test_presubdivided_census_grid_196_leaves_zero_gaps(self) -> None:
        boxes = fa.build_initial_grid("all")
        self.assertEqual(len(fa.PRESUBDIVIDED_CENSUS_PATHS), 43)
        self.assertEqual(len(boxes), 196)
        self.assertEqual(fa.DEFAULT_ESTIMATED_CENSUS_BOXES, 196)

        # Ninguna celda hoja cae fuera de España conservadora
        for bbox in boxes:
            self.assertFalse(fa.is_outside_spain_conservative(bbox))

        # Cobertura del 100 % sobre public/data/antenas.json real y 0 hojas >= 1000 features ponderadas
        real_path = Path(__file__).resolve().parent.parent / "public" / "data" / "antenas.json"
        if real_path.exists():
            real_ds = json.loads(real_path.read_text(encoding="utf-8"))
            pts = [
                (float(r["lon"]), float(r["lat"]), len(fa.get_record_gids(r)))
                for r in real_ds.get("antenas") or []
            ]
            uncovered = sum(
                1
                for lon, lat, _ in pts
                if not any(b[0] <= lon <= b[2] and b[1] <= lat <= b[3] for b in boxes)
            )
            self.assertEqual(uncovered, 0)
            over_cap = 0
            for min_lon, min_lat, max_lon, max_lat in boxes:
                cnt = sum(
                    w
                    for lon, lat, w in pts
                    if min_lon <= lon <= max_lon and min_lat <= lat <= max_lat
                )
                if cnt >= fa.SERVER_FEATURE_CAP:
                    over_cap += 1
            self.assertEqual(over_cap, 0)

        # Subdivisión dinámica sigue funcionando si cualquier hoja pre-subdividida supera >= 1000
        target_leaf = boxes[0]
        dense_features = [
            {
                "type": "Feature",
                "id": f"ORANGE ESPAGNE, S.A.U. - D{i:04d}",
                "geometry": {
                    "type": "Point",
                    "coordinates": [
                        (target_leaf[0] + target_leaf[2]) / 2.0,
                        (target_leaf[1] + target_leaf[3]) / 2.0,
                    ],
                },
                "properties": {
                    "Gis_ID": f"D{i:04d}",
                    "Gis_Codigo": f"ORANGE ESPAGNE, S.A.U. - D{i:04d}",
                    "Dirección": "CL DENSE, 1. A CORUÑA, A CORUÑA",
                },
            }
            for i in range(fa.SERVER_FEATURE_CAP)
        ]

        def _fetch_dense(bbox: fa.BBox, _zoom: int) -> list[dict[str, object]]:
            if bbox == target_leaf:
                return dense_features
            return []

        crawler = fa.InfoantenasCrawler(
            delay_seconds=0.0,
            workers=2,
            fetch_fn=_fetch_dense,
            sleep_fn=lambda _: None,
        )
        ds = crawler.crawl(region="all")
        self.assertEqual(ds["crawlStats"]["subdividedBoxes"], 1)

    def test_strict_census_decode_retries_on_empty_payload_and_logs_depth_9_cap(
        self,
    ) -> None:
        # 1) _http_fetch_bbox usa decode_infoantenas_payload_strict y reintenta ante b"" o JSON inválido
        #    descartando la sesión TLS y registrando anomalía blanda.
        valid_geojson = json.dumps(
            {
                "type": "FeatureCollection",
                "features": [
                    {
                        "type": "Feature",
                        "id": "ORANGE ESPAGNE, S.A.U. - 2800999",
                        "geometry": {"type": "Point", "coordinates": [-3.70, 40.42]},
                        "properties": {
                            "Gis_ID": "2800999",
                            "Gis_Codigo": "ORANGE ESPAGNE, S.A.U. - 2800999",
                            "Dirección": "CL ALCALA, 1. MADRID, MADRID",
                        },
                    }
                ],
            }
        ).encode("iso-8859-1")

        responses = iter([b"", b"<html>Error 500</html>", valid_geojson])

        class _FakeResp:
            def __init__(self, body: bytes) -> None:
                self._body = body

            def read(self) -> bytes:
                return self._body

            def __enter__(self) -> _FakeResp:
                return self

            def __exit__(self, *_a: object) -> bool:
                return False

        clock = FakeClock()
        crawler = fa.InfoantenasCrawler(
            delay_seconds=0.0,
            workers=1,
            max_census_rps=0.0,
            clock_fn=clock.time,
            sleep_fn=clock.sleep,
        )
        with (
            mock.patch(
                "urllib.request.urlopen",
                side_effect=lambda *_a, **_kw: _FakeResp(next(responses)),
            ),
            mock.patch.object(
                crawler._http_client,
                "discard_tls_session",
                wraps=crawler._http_client.discard_tls_session,
            ) as discard_spy,
            mock.patch.object(
                crawler._http_client,
                "record_soft_anomaly",
                wraps=crawler._http_client.record_soft_anomaly,
            ) as anomaly_spy,
        ):
            feats = crawler._http_fetch_bbox((-3.71, 40.41, -3.69, 40.43), parallel_mode=False)
        self.assertEqual(len(feats), 1)
        self.assertEqual(crawler.requests_count, 3)
        self.assertEqual(discard_spy.call_count, 2)
        self.assertEqual(anomaly_spy.call_count, 2)

        # Si los 3 intentos devuelven b"", lanza RuntimeError (no silencia como 0 estaciones)
        crawler_fail = fa.InfoantenasCrawler(
            delay_seconds=0.0,
            workers=1,
            max_census_rps=0.0,
            clock_fn=clock.time,
            sleep_fn=clock.sleep,
        )
        with (
            mock.patch(
                "urllib.request.urlopen",
                side_effect=lambda *_a, **_kw: _FakeResp(b""),
            ),
            self.assertRaises(RuntimeError),
        ):
            crawler_fail._http_fetch_bbox((-3.71, 40.41, -3.69, 40.43), parallel_mode=False)

        # 2) Tope depth=9 / MIN_QUADRANT_SPAN_DEG: avisa con logging.warning y exporta cappedAtMaxDepthBoxes
        capped_feats = [
            {
                "type": "Feature",
                "id": f"ORANGE ESPAGNE, S.A.U. - C{i:04d}",
                "geometry": {"type": "Point", "coordinates": [-3.70, 40.42]},
                "properties": {
                    "Gis_ID": f"C{i:04d}",
                    "Gis_Codigo": f"ORANGE ESPAGNE, S.A.U. - C{i:04d}",
                    "Dirección": "CL CAP, 1. MADRID, MADRID",
                },
            }
            for i in range(fa.SERVER_FEATURE_CAP)
        ]

        for workers in (1, 2):
            capped_crawler = fa.InfoantenasCrawler(
                delay_seconds=0.0,
                workers=workers,
                min_span_deg=1.0,  # Fuerza tope de subdivisión inmediato sobre las celdas sample (~0.03°)
                fetch_fn=lambda _b, _z: capped_feats,
                sleep_fn=lambda _: None,
            )
            with self.assertLogs(level="WARNING") as captured_logs:
                capped_ds = capped_crawler.crawl(region="sample")
            self.assertEqual(capped_crawler.depth_capped_boxes, 2)
            self.assertEqual(capped_ds["crawlStats"]["cappedAtMaxDepthBoxes"], 2)
            self.assertTrue(
                any("sin poder subdividir" in msg for msg in captured_logs.output),
                msg=captured_logs.output,
            )

    def test_calm_plus_one_confirmation_for_partial_freq_drop_and_shared_gid_single_operator_loss(
        self,
    ) -> None:
        old_ts = "2026-12-01T10:00:00Z"

        def _html(rows: list[tuple[str, str, str]]) -> str:
            tr_html = "".join(
                f"<tr><td>{op}</td><td>{ref}</td><td>{freq}</td></tr>"
                for op, ref, freq in rows
            )
            return (
                "<html><body><h2>CARACTERISTICAS T&Eacute;CNICAS</h2><table>"
                "<tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>"
                f"{tr_html}</table></body></html>"
            )

        tomcat_err = "<html><body><h1>Apache Tomcat - HTTP Status 500</h1></body></html>"

        for workers in (4, 1):
            for record_novs in (True, False):
                ds = {
                    "schemaVersion": 2,
                    "updatedAt": old_ts,
                    "sourceUrl": fa.PORTAL_SOURCE_URL,
                    "total": 7,
                    "crawlStats": {"requestsCount": 1},
                    "operators": {},
                    "provinces": [],
                    "antenas": [
                        # 1) Caso A transitorio: pierde 800 MHz en 1ª lectura, lo recupera en calma +1 -> 0 bajas
                        {
                            "id": "ORANGE ESPAGNE, S.A.U. - PARTIAL_GLITCH",
                            "gid": "PARTIAL_GLITCH",
                            "op": "orange",
                            "opRaw": "ORANGE ESPAGNE, S.A.U.",
                            "lat": 40.41,
                            "lon": -3.70,
                            "dir": "CL 1",
                            "mun": "MADRID",
                            "prov": "MADRID",
                            "concesiones": [
                                {"ref": "PG-700", "freq": "758.00 - 768.00"},
                                {"ref": "PG-800", "freq": "811.00 - 821.00"},
                            ],
                            "bandsScannedAt": old_ts,
                        },
                        # 2) Caso A real: pierde 800 MHz en 1ª lectura Y en calma +1 -> baja confirmada
                        {
                            "id": "ORANGE ESPAGNE, S.A.U. - PARTIAL_REAL",
                            "gid": "PARTIAL_REAL",
                            "op": "orange",
                            "opRaw": "ORANGE ESPAGNE, S.A.U.",
                            "lat": 40.42,
                            "lon": -3.70,
                            "dir": "CL 2",
                            "mun": "MADRID",
                            "prov": "MADRID",
                            "concesiones": [
                                {"ref": "PR-700", "freq": "758.00 - 768.00"},
                                {"ref": "PR-800", "freq": "811.00 - 821.00"},
                            ],
                            "bandsScannedAt": old_ts,
                        },
                        # 3) Caso A error en calma +1: Tomcat 500 en relectura -> preserva bandas previas, 0 bajas
                        {
                            "id": "ORANGE ESPAGNE, S.A.U. - PARTIAL_ERR",
                            "gid": "PARTIAL_ERR",
                            "op": "orange",
                            "opRaw": "ORANGE ESPAGNE, S.A.U.",
                            "lat": 40.43,
                            "lon": -3.70,
                            "dir": "CL 3",
                            "mun": "MADRID",
                            "prov": "MADRID",
                            "concesiones": [
                                {"ref": "PE-700", "freq": "758.00 - 768.00"},
                                {"ref": "PE-800", "freq": "811.00 - 821.00"},
                            ],
                            "bandsScannedAt": old_ts,
                        },
                        # 4 & 5) Caso B GID compartido multi-operador (SHARED_RECOVER):
                        #    Operador A presente; Operador B desaparece en 1ª lectura y reaparece en calma +1 -> 0 bajas
                        {
                            "id": "ORANGE ESPAGNE, S.A.U. - SHARED_RECOVER",
                            "gid": "SHARED_RECOVER",
                            "op": "orange",
                            "opRaw": "ORANGE ESPAGNE, S.A.U.",
                            "lat": 40.44,
                            "lon": -3.70,
                            "dir": "CL 4",
                            "mun": "MADRID",
                            "prov": "MADRID",
                            "concesiones": [{"ref": "SA-700", "freq": "758.00 - 768.00"}],
                            "bandsScannedAt": old_ts,
                        },
                        {
                            "id": "VODAFONE ESPAÑA, S.A.U. - SHARED_RECOVER",
                            "gid": "SHARED_RECOVER",
                            "op": "vodafone",
                            "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                            "lat": 40.44,
                            "lon": -3.70,
                            "dir": "CL 4",
                            "mun": "MADRID",
                            "prov": "MADRID",
                            "concesiones": [{"ref": "SB-800", "freq": "842.00 - 852.00"}],
                            "bandsScannedAt": old_ts,
                        },
                        # 6 & 7) Caso B GID compartido (SHARED_CONFIRMED): Operador B ausente en 1ª y 2ª lectura
                        {
                            "id": "ORANGE ESPAGNE, S.A.U. - SHARED_CONFIRMED",
                            "gid": "SHARED_CONFIRMED",
                            "op": "orange",
                            "opRaw": "ORANGE ESPAGNE, S.A.U.",
                            "lat": 40.45,
                            "lon": -3.70,
                            "dir": "CL 5",
                            "mun": "MADRID",
                            "prov": "MADRID",
                            "concesiones": [{"ref": "SC-700", "freq": "758.00 - 768.00"}],
                            "bandsScannedAt": old_ts,
                        },
                        {
                            "id": "VODAFONE ESPAÑA, S.A.U. - SHARED_CONFIRMED",
                            "gid": "SHARED_CONFIRMED",
                            "op": "vodafone",
                            "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                            "lat": 40.45,
                            "lon": -3.70,
                            "dir": "CL 5",
                            "mun": "MADRID",
                            "prov": "MADRID",
                            "concesiones": [{"ref": "SD-800", "freq": "842.00 - 852.00"}],
                            "bandsScannedAt": old_ts,
                        },
                        # 8) Multi-GID fusionado con sub-GID vacío transitorio (Challenge 4: sin expulsión prematura de caché)
                        {
                            "id": "VODAFONE ESPAÑA, S.A.U. - M_A",
                            "gid": "M_A",
                            "mergedGids": ["M_A", "M_B"],
                            "op": "vodafone",
                            "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                            "lat": 40.46,
                            "lon": -3.70,
                            "dir": "CL 6",
                            "mun": "MADRID",
                            "prov": "MADRID",
                            "concesiones": [
                                {"ref": "MA-700", "freq": "768.00 - 778.00"},
                                {"ref": "MB-800", "freq": "842.00 - 852.00"},
                            ],
                            "bandsScannedAt": old_ts,
                        },
                    ],
                }
                ds["total"] = len(ds["antenas"])

                calls: dict[str, int] = {}
                call_lock = threading.Lock()

                def _sim_fetch(
                    gid: str,
                    _calls: dict[str, int] = calls,
                    _lock: threading.Lock = call_lock,
                ) -> str:
                    with _lock:
                        _calls[gid] = _calls.get(gid, 0) + 1
                        n = _calls[gid]
                    if gid == "PARTIAL_GLITCH":
                        if n == 1:
                            return _html([("ORANGE ESPAGNE, S.A.U.", "PG-700", "758.00 - 768.00")])
                        return _html(
                            [
                                ("ORANGE ESPAGNE, S.A.U.", "PG-700", "758.00 - 768.00"),
                                ("ORANGE ESPAGNE, S.A.U.", "PG-800", "811.00 - 821.00"),
                            ]
                        )
                    if gid == "PARTIAL_REAL":
                        return _html([("ORANGE ESPAGNE, S.A.U.", "PR-700", "758.00 - 768.00")])
                    if gid == "PARTIAL_ERR":
                        if n == 1:
                            return _html([("ORANGE ESPAGNE, S.A.U.", "PE-700", "758.00 - 768.00")])
                        return tomcat_err
                    if gid == "SHARED_RECOVER":
                        if n == 1:
                            return _html([("ORANGE ESPAGNE, S.A.U.", "SA-700", "758.00 - 768.00")])
                        return _html(
                            [
                                ("ORANGE ESPAGNE, S.A.U.", "SA-700", "758.00 - 768.00"),
                                ("VODAFONE ESPAÑA, S.A.U.", "SB-800", "842.00 - 852.00"),
                            ]
                        )
                    if gid == "SHARED_CONFIRMED":
                        return _html([("ORANGE ESPAGNE, S.A.U.", "SC-700", "758.00 - 768.00")])
                    if gid == "M_A":
                        return _html([("VODAFONE ESPAÑA, S.A.U.", "MA-700", "768.00 - 778.00")])
                    if gid == "M_B":
                        if n == 1:
                            return _html([])  # vacío transitorio en 1ª lectura
                        return _html([("VODAFONE ESPAÑA, S.A.U.", "MB-800", "842.00 - 852.00")])
                    raise AssertionError(f"GID inesperado: {gid}")

                clock = FakeClock()
                enricher = fa.BandEnricher(
                    delay_seconds=0.0,
                    workers=workers,
                    rescan_since="2026-12-02T00:00:00Z",
                    record_novedades=record_novs,
                    fetch_fn=_sim_fetch,
                    sleep_fn=clock.sleep,
                    clock_fn=clock.time,
                )
                enricher.enrich_dataset(ds)

                by_id = {a["id"]: a for a in ds["antenas"]}

                # PARTIAL_GLITCH: recuperado en calma +1 (2 llamadas), 0 bajas
                self.assertEqual(calls["PARTIAL_GLITCH"], 2)
                self.assertEqual(
                    [c["ref"] for c in by_id["ORANGE ESPAGNE, S.A.U. - PARTIAL_GLITCH"]["concesiones"]],
                    ["PG-700", "PG-800"],
                )

                # PARTIAL_REAL: confirmado en calma +1 (2 llamadas), incluso con record_novedades=False
                self.assertEqual(calls["PARTIAL_REAL"], 2)
                self.assertEqual(
                    [c["ref"] for c in by_id["ORANGE ESPAGNE, S.A.U. - PARTIAL_REAL"]["concesiones"]],
                    ["PR-700"],
                )

                # PARTIAL_ERR: Tomcat en calma +1 -> preserva concesiones previas y marca GID fallido
                self.assertEqual(calls["PARTIAL_ERR"], 2)
                self.assertEqual(
                    [c["ref"] for c in by_id["ORANGE ESPAGNE, S.A.U. - PARTIAL_ERR"]["concesiones"]],
                    ["PE-700", "PE-800"],
                )
                self.assertIn("PARTIAL_ERR", enricher.failed_gids)

                # SHARED_RECOVER: Operador B recuperado en calma +1 -> 0 bajas
                self.assertEqual(calls["SHARED_RECOVER"], 2)
                self.assertEqual(
                    [c["ref"] for c in by_id["VODAFONE ESPAÑA, S.A.U. - SHARED_RECOVER"]["concesiones"]],
                    ["SB-800"],
                )

                # SHARED_CONFIRMED: Operador B ausente en 1ª y 2ª lectura -> confirmado vacío
                self.assertEqual(calls["SHARED_CONFIRMED"], 2)
                self.assertEqual(by_id["VODAFONE ESPAÑA, S.A.U. - SHARED_CONFIRMED"]["concesiones"], [])

                # M_A/M_B multi-GID: M_B recuperó MB-800 en calma +1 sin expulsión prematura de caché
                self.assertEqual(calls["M_A"], 2)
                self.assertEqual(calls["M_B"], 2)
                self.assertEqual(
                    [c["ref"] for c in by_id["VODAFONE ESPAÑA, S.A.U. - M_A"]["concesiones"]],
                    ["MA-700", "MB-800"],
                )

                if record_novs:
                    elim_ids = sorted(e["id"] for e in enricher.discovered_eliminaciones)
                    self.assertEqual(
                        elim_ids,
                        sorted(
                            [
                                "del-freq:ORANGE ESPAGNE, S.A.U. - PARTIAL_REAL:PR-800:811.00 - 821.00",
                                "del-freq:VODAFONE ESPAÑA, S.A.U. - SHARED_CONFIRMED:SD-800:842.00 - 852.00",
                            ]
                        ),
                    )
                else:
                    self.assertEqual(enricher.discovered_eliminaciones, [])

    def test_movistar_n78_split_runs_before_frequency_diff_and_preserves_part2_metadata(
        self,
    ) -> None:
        # 1) Split Movistar 2xN78 ejecutado ANTES del diff de frecuencias:
        #    la nueva concesión N78 en el sub-GID hermano (2892002) se atribuye al id/gid
        #    del hermano (NO al primario 2892001) y no genera falsas bajas cruzadas.
        old_ts = "2026-12-01T10:00:00Z"
        raw_lookup = {
            ("movistar", "2892001"): {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2892001",
                "gid": "2892001",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.460000,
                "lon": -3.680000,
                "dir": "CL VELAZQUEZ, 10",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            ("movistar", "2892002"): {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2892002",
                "gid": "2892002",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.460000,
                "lon": -3.680000,
                "dir": "CL VELAZQUEZ, 12 (ANTENA B)",
                "mun": "MADRID",
                "prov": "MADRID",
            },
        }
        split_html = {
            "2892001": """<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>MV-700</td><td>778.00 - 788.00</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>MV-N78-A</td><td>3460.00 - 3600.00</td></tr>
            </table></body></html>""",
            "2892002": """<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>MV-1800</td><td>1830.00 - 1850.00</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>MV-N78-B</td><td>3500.00 - 3600.00</td></tr>
            </table></body></html>""",
        }

        ds_split = {
            "schemaVersion": 2,
            "updatedAt": old_ts,
            "total": 1,
            "crawlStats": {"exactCoordFusedDuplicates": 1, "bandsPopulatedCount": 1},
            "operators": {},
            "provinces": [],
            "antenas": [
                {
                    "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2892001",
                    "gid": "2892001",
                    "op": "movistar",
                    "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                    "lat": 40.460000,
                    "lon": -3.680000,
                    "dir": "CL VELAZQUEZ, 10",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "mergedGids": ["2892001", "2892002"],
                    "concesiones": [
                        {"ref": "MV-700", "freq": "778.00 - 788.00"},
                        {"ref": "MV-N78-A", "freq": "3460.00 - 3600.00"},
                        {"ref": "MV-1800", "freq": "1830.00 - 1850.00"},
                    ],
                    "bandsScannedAt": old_ts,
                }
            ],
        }
        enr = fa.BandEnricher(
            delay_seconds=0.0,
            workers=1,
            rescan_since="2026-12-02T00:00:00Z",
            raw_records_by_op_gid=raw_lookup,
            record_novedades=True,
            fetch_fn=lambda g: split_html[g],
            sleep_fn=lambda _: None,
        )
        enr.enrich_dataset(ds_split)
        self.assertEqual(ds_split["total"], 2)
        self.assertEqual(enr.discovered_eliminaciones, [])
        self.assertEqual(len(enr.discovered_novedades), 1)
        nov = enr.discovered_novedades[0]
        self.assertEqual(nov["codigoBanda"], "MV-N78-B")
        self.assertEqual(nov["codigo"], "2892002")
        self.assertEqual(nov["antennaId"], "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2892002")

        # 2) Flujo Parte 1 -> bands-checkpoint.json.gz (rawMovistarMergedMeta) -> Parte 2 (--enrich-bands-only)
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            ant_path = tmp / "antenas.json"
            nov_path = tmp / "novedades.json"
            ckpt_path = tmp / "bands-checkpoint.json.gz"
            other_html = """<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>OR-1</td><td>758.00 - 768.00</td></tr>
            </table></body></html>"""

            # Sembrar dataset previo en disco con 1 antena Orange + 1 Movistar fusionada (2892001+2892002)
            seed_ds = fa.build_dataset(
                [
                    {
                        "id": "ORANGE ESPAGNE, S.A.U. - 100001",
                        "gid": "100001",
                        "op": "orange",
                        "opRaw": "ORANGE ESPAGNE, S.A.U.",
                        "lat": 40.40,
                        "lon": -3.70,
                        "dir": "CL A",
                        "mun": "MADRID",
                        "prov": "MADRID",
                        "concesiones": [{"ref": "OR-1", "freq": "758.00 - 768.00"}],
                    },
                    {
                        "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2892001",
                        "gid": "2892001",
                        "mergedGids": ["2892001", "2892002"],
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "lat": 40.46,
                        "lon": -3.68,
                        "dir": "CL VELAZQUEZ, 10",
                        "mun": "MADRID",
                        "prov": "MADRID",
                        "concesiones": [
                            {"ref": "MV-700", "freq": "778.00 - 788.00"},
                            {"ref": "MV-N78-A", "freq": "3460.00 - 3600.00"},
                            {"ref": "MV-1800", "freq": "1830.00 - 1850.00"},
                        ],
                    },
                ],
                crawl_stats={"requestsCount": 1, "isPartialSeed": True},
                updated_at=old_ts,
            )
            fa.write_compact_dataset(seed_ds, ant_path)

            class _FakePart1Crawler(fa.InfoantenasCrawler):
                def crawl(self, region: str = "all") -> dict[str, object]:
                    self.records_by_id = {
                        "ORANGE ESPAGNE, S.A.U. - 100001": {
                            "id": "ORANGE ESPAGNE, S.A.U. - 100001",
                            "gid": "100001",
                            "op": "orange",
                            "opRaw": "ORANGE ESPAGNE, S.A.U.",
                            "lat": 40.40,
                            "lon": -3.70,
                            "dir": "CL A",
                            "mun": "MADRID",
                            "prov": "MADRID",
                        },
                        "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2892001": dict(
                            raw_lookup[("movistar", "2892001")]
                        ),
                        "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2892002": dict(
                            raw_lookup[("movistar", "2892002")]
                        ),
                    }
                    return fa.build_dataset(
                        self.records_by_id,
                        crawl_stats={
                            "requestsCount": 2,
                            "durationSeconds": 0.1,
                            "gridBoxesVisited": 2,
                            "subdividedBoxes": 0,
                            "isPartialSeed": True,
                        },
                        updated_at="2026-12-02T01:00:00Z",
                        prior_index=self._prior_index,
                    )

            class _FakeResp:
                def __init__(self, body: bytes) -> None:
                    self._body = body

                def read(self) -> bytes:
                    return self._body

                def __enter__(self) -> _FakeResp:
                    return self

                def __exit__(self, *_a: object) -> bool:
                    return False

            def _urlopen_router(req: object, **_kw: object) -> _FakeResp:
                url = req.full_url if hasattr(req, "full_url") else str(req)
                gid = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query).get("emplazamiento", [""])[0]
                if gid == "100001":
                    return _FakeResp(other_html.encode("iso-8859-1"))
                return _FakeResp(split_html[gid].encode("iso-8859-1"))

            # Parte 1 con presupuesto 1 petición -> escanea 100001 y difiere Movistar 2892001/2892002 al checkpoint
            with (
                mock.patch.object(fa, "InfoantenasCrawler", _FakePart1Crawler),
                mock.patch("urllib.request.urlopen", side_effect=_urlopen_router),
                mock.patch("time.sleep", return_value=None),
            ):
                rc1 = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--preserve-from",
                        str(ant_path),
                        "--fetch-bands",
                        "--scan-mode",
                        "completo",
                        "--max-band-requests",
                        "1",
                        "--workers",
                        "1",
                        "--delay",
                        "0.0",
                        "--novedades-output",
                        str(nov_path),
                        "--novedades-mode",
                        "reset",
                        "--bands-checkpoint-file",
                        str(ckpt_path),
                        "--skip-unico-sync",
                    ]
                )
            self.assertEqual(rc1, 0)
            ckpt_doc = fa.load_bands_checkpoint(ckpt_path)
            self.assertIsNotNone(ckpt_doc)
            assert ckpt_doc is not None
            self.assertIn("2892002", ckpt_doc["rawMovistarMergedMeta"])
            self.assertEqual(
                ckpt_doc["rawMovistarMergedMeta"]["2892002"]["dir"],
                "CL VELAZQUEZ, 12 (ANTENA B)",
            )

            # Parte 2 (--enrich-bands-only) divide 2892001/2892002 preservando el dir exacto del hermano 2892002
            with (
                mock.patch("urllib.request.urlopen", side_effect=_urlopen_router),
                mock.patch("time.sleep", return_value=None),
            ):
                rc2 = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--scan-mode",
                        "completo",
                        "--workers",
                        "1",
                        "--delay",
                        "0.0",
                        "--novedades-output",
                        str(nov_path),
                        "--novedades-mode",
                        "append",
                        "--bands-checkpoint-file",
                        str(ckpt_path),
                        "--skip-unico-sync",
                    ]
                )
            self.assertEqual(rc2, 0)
            final_ds = json.loads(ant_path.read_text(encoding="utf-8"))
            by_gid = {r["gid"]: r for r in final_ds["antenas"]}
            self.assertIn("2892001", by_gid)
            self.assertIn("2892002", by_gid)
            self.assertEqual(by_gid["2892002"]["dir"], "CL VELAZQUEZ, 12 (ANTENA B)")
            nov_doc = json.loads(nov_path.read_text(encoding="utf-8"))
            freq_novs = [n for n in nov_doc["novedades"] if n["tipo"] == "frecuencia"]
            self.assertEqual(len(freq_novs), 1)
            self.assertEqual(freq_novs[0]["codigo"], "2892002")
            self.assertEqual(freq_novs[0]["codigoBanda"], "MV-N78-B")

    def test_smart_part2_threshold_and_ephemeral_checkpoint_handoff(self) -> None:
        old_ts = "2026-12-01T10:00:00Z"
        ok_html = """<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>
            <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
            <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>OR-700</td><td>758.00 - 768.00</td></tr>
        </table></body></html>"""

        def _make_n_records(n: int) -> dict[str, object]:
            return {
                "schemaVersion": 2,
                "updatedAt": old_ts,
                "total": n,
                "crawlStats": {"requestsCount": 1},
                "operators": {},
                "provinces": [],
                "antenas": [
                    {
                        "id": f"ORANGE ESPAGNE, S.A.U. - G{i:04d}",
                        "gid": f"G{i:04d}",
                        "op": "orange",
                        "opRaw": "ORANGE ESPAGNE, S.A.U.",
                        "lat": 40.40 + i * 0.001,
                        "lon": -3.70,
                        "dir": f"CL {i}",
                        "mun": "MADRID",
                        "prov": "MADRID",
                        "concesiones": [{"ref": "OR-700", "freq": "758.00 - 768.00"}],
                        "bandsScannedAt": old_ts,
                    }
                    for i in range(n)
                ],
            }

        # 1) Exactamente 20 GIDs aislados fallidos (<= ISOLATED_FAILED_GIDS_MAX) -> preserva bandas previas,
        #    crawlStats["failedGids"] poblado, stopReason="partial_isolated_failures" y has_more=False
        self.assertEqual(fa.ISOLATED_FAILED_GIDS_MAX, 20)
        self.assertEqual(fa.MAX_CONSECUTIVE_BAND_FAILURES, 32)
        ds_20 = _make_n_records(25)
        fail_20 = {f"G{i:04d}" for i in range(20)}

        def _fetch_fail_set(fail_set: set[str]):
            def _fn(gid: str) -> str:
                if gid in fail_set:
                    raise urllib.error.URLError("isolated failure")
                return ok_html

            return _fn

        enr_20 = fa.BandEnricher(
            delay_seconds=0.0,
            workers=4,
            rescan_since="2026-12-02T00:00:00Z",
            fetch_fn=_fetch_fail_set(fail_20),
            sleep_fn=lambda _: None,
        )
        enr_20.enrich_dataset(ds_20)
        self.assertEqual(enr_20.stop_reason, "partial_isolated_failures")
        self.assertFalse(enr_20.has_more)
        self.assertEqual(len(enr_20.failed_gids), 20)
        self.assertEqual(ds_20["crawlStats"]["stopReason"], "partial_isolated_failures")
        self.assertEqual(ds_20["crawlStats"]["failedGids"], sorted(fail_20))
        # Las estaciones fallidas conservan intactas sus concesiones previas
        for rec in ds_20["antenas"]:
            self.assertEqual(rec["concesiones"], [{"ref": "OR-700", "freq": "758.00 - 768.00"}])

        # 2) 21 GIDs fallidos (> 20) intercalados con éxitos (sin 32 consecutivos) -> too_many_failed_gids y has_more=True
        ds_21 = _make_n_records(44)
        fail_21 = {f"G{i * 2:04d}" for i in range(21)}  # alternando ok/fail -> 0 ráfagas de 32 consecutivos
        enr_21 = fa.BandEnricher(
            delay_seconds=0.0,
            workers=4,
            rescan_since="2026-12-02T00:00:00Z",
            fetch_fn=_fetch_fail_set(fail_21),
            sleep_fn=lambda _: None,
        )
        enr_21.enrich_dataset(ds_21)
        self.assertEqual(enr_21.stop_reason, "too_many_failed_gids")
        self.assertTrue(enr_21.has_more)
        self.assertEqual(len(enr_21.failed_gids), 21)

        # 3) >= 32 fallos consecutivos en modo paralelo -> consecutive_failures y has_more=True (detenido antes de agotar 50)
        ds_consec = _make_n_records(50)

        def _always_fail(_gid: str) -> str:
            raise urllib.error.URLError("down")

        enr_consec = fa.BandEnricher(
            delay_seconds=0.0,
            workers=2,
            rescan_since="2026-12-02T00:00:00Z",
            fetch_fn=_always_fail,
            sleep_fn=lambda _: None,
        )
        enr_consec.enrich_dataset(ds_consec)
        self.assertEqual(enr_consec.stop_reason, "consecutive_failures")
        self.assertTrue(enr_consec.has_more)
        self.assertGreaterEqual(len(enr_consec.failed_gids), 32)
        self.assertLess(len(enr_consec.failed_gids), 50)

        # 4) verify_missing_antennas con restored == [] (0 restauradas) SÍ suma sus peticiones en crawlStats.requestsCount
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            ant_path = tmp / "antenas.json"
            summary_path = tmp / "scan-summary.json"
            prior_ds = fa.build_dataset(
                [
                    {
                        "id": "ORANGE ESPAGNE, S.A.U. - KEEP_1",
                        "gid": "KEEP_1",
                        "op": "orange",
                        "opRaw": "ORANGE ESPAGNE, S.A.U.",
                        "lat": 40.41,
                        "lon": -3.70,
                        "dir": "CL A",
                        "mun": "MADRID",
                        "prov": "MADRID",
                        "concesiones": [{"ref": "K1", "freq": "758.00 - 768.00"}],
                    },
                    {
                        "id": "ORANGE ESPAGNE, S.A.U. - GONE_1",
                        "gid": "GONE_1",
                        "op": "orange",
                        "opRaw": "ORANGE ESPAGNE, S.A.U.",
                        "lat": 40.42,
                        "lon": -3.71,
                        "dir": "CL B",
                        "mun": "MADRID",
                        "prov": "MADRID",
                        "concesiones": [{"ref": "G1", "freq": "758.00 - 768.00"}],
                    },
                ],
                crawl_stats={"requestsCount": 10, "isPartialSeed": False},
                updated_at=old_ts,
            )
            fa.write_compact_dataset(prior_ds, ant_path)

            class _FakeZeroRestoreCrawler(fa.InfoantenasCrawler):
                def __init__(self, **kwargs: object) -> None:
                    super().__init__(
                        delay_seconds=0.0,
                        fetch_fn=lambda _b, _z: [],  # Confirmación real de baja -> 0 restauradas
                        sleep_fn=lambda _: None,
                    )

                def crawl(self, region: str = "all") -> dict[str, object]:
                    self.requests_count = 10
                    return fa.build_dataset(
                        [
                            {
                                "id": "ORANGE ESPAGNE, S.A.U. - KEEP_1",
                                "gid": "KEEP_1",
                                "op": "orange",
                                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                                "lat": 40.41,
                                "lon": -3.70,
                                "dir": "CL A",
                                "mun": "MADRID",
                                "prov": "MADRID",
                            }
                        ],
                        crawl_stats={
                            "requestsCount": 10,
                            "durationSeconds": 1.0,
                            "gridBoxesVisited": 1,
                            "subdividedBoxes": 0,
                            "isPartialSeed": False,
                        },
                        updated_at="2026-12-02T01:00:00Z",
                    )

            with mock.patch.object(fa, "InfoantenasCrawler", _FakeZeroRestoreCrawler):
                rc = fa.main(
                    [
                        "--region",
                        "all",
                        "--output",
                        str(ant_path),
                        "--preserve-from",
                        str(ant_path),
                        "--summary-output",
                        str(summary_path),
                        "--skip-unico-sync",
                    ]
                )
            self.assertEqual(rc, 0)
            final_ant = json.loads(ant_path.read_text(encoding="utf-8"))
            # 10 peticiones base + 2 confirmaciones micro-bbox de verify_missing_antennas = 12
            self.assertEqual(final_ant["crawlStats"]["requestsCount"], 12)
            summary_doc = json.loads(summary_path.read_text(encoding="utf-8"))
            self.assertEqual(summary_doc["requestsCount"], 12)

            # 5) Con 1 GID fallido aislado (<=20), main() NO escribe bands-checkpoint.json.gz y exporta hasMore=False;
            #    con time_budget (--max-band-requests 1 sobre 2 antenas), SÍ escribe bands-checkpoint.json.gz (.gz válido)
            ckpt_iso = tmp / "ckpt-iso.json.gz"
            ckpt_tb = tmp / "ckpt-tb.json.gz"
            sum_iso = tmp / "sum-iso.json"
            sum_tb = tmp / "sum-tb.json"
            two_ds = _make_n_records(2)
            fa.write_compact_dataset(two_ds, ant_path)

            class _FakeRespSimple:
                def __init__(self, body: bytes) -> None:
                    self._body = body

                def read(self) -> bytes:
                    return self._body

                def __enter__(self) -> _FakeRespSimple:
                    return self

                def __exit__(self, *_a: object) -> bool:
                    return False

            def _urlopen_one_fail(req: object, **_kw: object) -> _FakeRespSimple:
                url = req.full_url if hasattr(req, "full_url") else str(req)
                gid = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query).get("emplazamiento", [""])[0]
                if gid == "G0000":
                    raise urllib.error.URLError("isolated blip")
                return _FakeRespSimple(ok_html.encode("iso-8859-1"))

            with (
                mock.patch("urllib.request.urlopen", side_effect=_urlopen_one_fail),
                mock.patch("time.sleep", return_value=None),
            ):
                rc_iso = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--scan-mode",
                        "completo",
                        "--workers",
                        "2",
                        "--delay",
                        "0.0",
                        "--bands-checkpoint-file",
                        str(ckpt_iso),
                        "--summary-output",
                        str(sum_iso),
                        "--skip-unico-sync",
                    ]
                )
            self.assertEqual(rc_iso, 0)
            self.assertFalse(ckpt_iso.exists())
            iso_summary = json.loads(sum_iso.read_text(encoding="utf-8"))
            self.assertFalse(iso_summary["hasMore"])
            self.assertEqual(iso_summary["stopReason"], "partial_isolated_failures")
            self.assertEqual(iso_summary["failedGids"], ["G0000"])
            self.assertIn("aimdEnabled", iso_summary)

            with (
                mock.patch(
                    "urllib.request.urlopen",
                    side_effect=lambda *_a, **_kw: _FakeRespSimple(ok_html.encode("iso-8859-1")),
                ),
                mock.patch("time.sleep", return_value=None),
            ):
                rc_tb = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--scan-mode",
                        "completo",
                        "--max-band-requests",
                        "1",
                        "--workers",
                        "1",
                        "--delay",
                        "0.0",
                        "--bands-checkpoint-file",
                        str(ckpt_tb),
                        "--summary-output",
                        str(sum_tb),
                        "--skip-unico-sync",
                    ]
                )
            self.assertEqual(rc_tb, 0)
            self.assertTrue(ckpt_tb.exists())
            self.assertEqual(ckpt_tb.read_bytes()[:2], b"\x1f\x8b")
            tb_summary = json.loads(sum_tb.read_text(encoding="utf-8"))
            self.assertTrue(tb_summary["hasMore"])
            self.assertEqual(tb_summary["stopReason"], "time_budget")

    def test_publish_scan_status_part2_never_stuck_in_handoff_and_60s_cooldown(self) -> None:
        import os
        import signal

        # 1) Helper _is_final_part
        self.assertFalse(pss._is_final_part("1/2"))
        self.assertTrue(pss._is_final_part("2/2"))
        self.assertTrue(pss._is_final_part("1/1"))
        self.assertTrue(pss._is_final_part("3/2"))
        self.assertFalse(pss._is_final_part(""))
        self.assertEqual(pss.DEFAULT_ESTIMATED_CENSUS_BOXES, 196)

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            status_path = tmp / "scan-status.json"
            ant_path = tmp / "antenas.json"
            ckpt_path = tmp / "bands-checkpoint.json.gz"

            ant_path.write_text(
                json.dumps(
                    {
                        "schemaVersion": 2,
                        "updatedAt": "2026-12-01T10:00:00Z",
                        "total": 100,
                        "antenas": [
                            {"id": f"A-{i}", "gid": str(i), "concesiones": []}
                            for i in range(100)
                        ],
                    }
                ),
                encoding="utf-8",
            )

            with mock.patch.object(pss, "push_status_to_branch", return_value=True):
                # 2) Parte 2/2 con has_more=true JAMÁS cierra en "handoff" -> "stopped"
                rc = pss.main(
                    [
                        "--status-file",
                        str(status_path),
                        "--mode",
                        "finalize",
                        "--scan-id",
                        "s-p2-stop",
                        "--part",
                        "2/2",
                        "--scan-mode",
                        "completo",
                        "--antenas-file",
                        str(ant_path),
                        "--job-status",
                        "success",
                        "--has-more",
                        "true",
                        "--no-changes",
                        "true",
                        "--failed-gids-count",
                        "25",
                        "--stop-reason",
                        "too_many_failed_gids",
                    ]
                )
                self.assertEqual(rc, 0)
                doc_p2_stop = json.loads(status_path.read_text(encoding="utf-8"))
                self.assertEqual(doc_p2_stop["state"], "stopped")
                self.assertNotIn("noChanges", doc_p2_stop)
                self.assertEqual(doc_p2_stop["scanMode"], "completo")
                self.assertEqual(doc_p2_stop["failedGidsCount"], 25)
                self.assertEqual(doc_p2_stop["stopReason"], "too_many_failed_gids")
                self.assertIn("checkedAt", doc_p2_stop)
                self.assertEqual(doc_p2_stop["estimatedCensusBoxes"], 196)

                # 3) Parte 2/2 completada con 0 cambios -> state="completed", noChanges=True,
                #    completedDatasetUpdatedAt conserva el updatedAt del disco sin modificar
                rc_nc = pss.main(
                    [
                        "--status-file",
                        str(status_path),
                        "--mode",
                        "finalize",
                        "--scan-id",
                        "s-p2-nc",
                        "--part",
                        "2/2",
                        "--scan-mode",
                        "rapido",
                        "--antenas-file",
                        str(ant_path),
                        "--job-status",
                        "success",
                        "--has-more",
                        "false",
                        "--no-changes",
                        "true",
                        "--failed-gids-count",
                        "3",
                        "--stop-reason",
                        "partial_isolated_failures",
                    ]
                )
                self.assertEqual(rc_nc, 0)
                doc_nc = json.loads(status_path.read_text(encoding="utf-8"))
                self.assertEqual(doc_nc["state"], "completed")
                self.assertTrue(doc_nc["noChanges"])
                self.assertEqual(doc_nc["scanMode"], "rapido")
                self.assertEqual(doc_nc["completedDatasetUpdatedAt"], "2026-12-01T10:00:00Z")
                self.assertEqual(doc_nc["failedGidsCount"], 3)
                self.assertEqual(doc_nc["stopReason"], "partial_isolated_failures")

                # 4) Parte 2/2 completada con --no-changes false limpia explícitamente noChanges previo
                rc_changed = pss.main(
                    [
                        "--status-file",
                        str(status_path),
                        "--mode",
                        "finalize",
                        "--scan-id",
                        "s-p2-nc",
                        "--part",
                        "2/2",
                        "--scan-mode",
                        "completo",
                        "--antenas-file",
                        str(ant_path),
                        "--job-status",
                        "success",
                        "--has-more",
                        "false",
                        "--no-changes",
                        "false",
                        "--stop-reason",
                        "completed",
                    ]
                )
                self.assertEqual(rc_changed, 0)
                doc_changed = json.loads(status_path.read_text(encoding="utf-8"))
                self.assertEqual(doc_changed["state"], "completed")
                self.assertNotIn("noChanges", doc_changed)
                self.assertNotIn("stopReason", doc_changed)
                self.assertNotIn("failedGidsCount", doc_changed)

                # 5) Parte 1/2 con has_more=true SÍ cierra en "handoff" y borra noChanges/completedDatasetUpdatedAt
                rc_handoff = pss.main(
                    [
                        "--status-file",
                        str(status_path),
                        "--mode",
                        "finalize",
                        "--scan-id",
                        "s-p1-ho",
                        "--part",
                        "1/2",
                        "--scan-mode",
                        "completo",
                        "--antenas-file",
                        str(ant_path),
                        "--job-status",
                        "success",
                        "--has-more",
                        "true",
                        "--no-changes",
                        "true",
                    ]
                )
                self.assertEqual(rc_handoff, 0)
                doc_ho = json.loads(status_path.read_text(encoding="utf-8"))
                self.assertEqual(doc_ho["state"], "handoff")
                self.assertNotIn("noChanges", doc_ho)
                self.assertNotIn("completedDatasetUpdatedAt", doc_ho)

            # 6) --mode watch en Parte 2 sin scan-status.json previo usa --bands-checkpoint-file (.json.gz)
            #    para sembrar scannedAntennas desde scannedAtById (antenas.json v2 no tiene bandsScannedAt)
            fa.write_bands_checkpoint(
                ckpt_path,
                scan_id="s-p2-watch",
                started_at="2026-12-02T00:00:00Z",
                scan_mode="completo",
                part1_has_data_changes=False,
                scanned_at_by_id={
                    "A-0": "2026-12-02T00:01:00Z",
                    "A-1": "2026-12-02T00:02:00Z",
                    "A-2": "2026-12-02T00:03:00Z",
                    "A-old": "2026-11-30T23:00:00Z",
                },
                force_band_rescan_ids=set(),
            )
            watch_status = tmp / "watch-p2-status.json"

            def _stop_after_first_push(*_a: object, **_kw: object) -> bool:
                os.kill(os.getpid(), signal.SIGTERM)
                return True

            with (
                mock.patch.object(pss, "push_status_to_branch", side_effect=_stop_after_first_push),
                mock.patch.object(pss.time, "sleep", return_value=None),
            ):
                rc_watch = pss.main(
                    [
                        "--status-file",
                        str(watch_status),
                        "--mode",
                        "watch",
                        "--part",
                        "2/2",
                        "--scan-id",
                        "s-p2-watch",
                        "--scan-mode",
                        "completo",
                        "--started-at",
                        "2026-12-02T00:00:00Z",
                        "--antenas-file",
                        str(ant_path),
                        "--bands-checkpoint-file",
                        str(ckpt_path),
                    ]
                )
            self.assertEqual(rc_watch, 0)
            seeded = json.loads(watch_status.read_text(encoding="utf-8"))
            self.assertEqual(seeded["state"], "running")
            self.assertEqual(seeded["phase"], "frecuencias")
            self.assertEqual(seeded["scanMode"], "completo")
            self.assertEqual(seeded["scannedAntennas"], 3)
            self.assertEqual(seeded["totalAntennas"], 100)
            self.assertEqual(seeded["percent"], 3.0)
            self.assertEqual(seeded["estimatedCensusBoxes"], 196)
            self.assertEqual(seeded["censusBoxesVisited"], 196)

    def test_smart_part2_unscanned_failed_brand_new_station_hands_off_and_passes_validator(
        self,
    ) -> None:
        import urllib.parse
        import validate_dataset as vd

        provinces = sorted(vd.INE_PROVINCES)
        self.assertEqual(len(provinces), 52)
        old_ts = "2026-12-01T10:00:00Z"
        ok_html = (
            "<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>"
            "<tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>"
            "<tr><td>ORANGE ESPAGNE, S.A.U.</td><td>OR-700</td><td>758.00 - 768.00</td></tr>"
            "</table></body></html>"
        )

        def _base_52_records(*, include_concesiones: bool = True) -> list[dict[str, object]]:
            records: list[dict[str, object]] = []
            for idx, prov in enumerate(provinces):
                rec: dict[str, object] = {
                    "id": f"ORANGE ESPAGNE, S.A.U. - P{idx:04d}",
                    "gid": f"P{idx:04d}",
                    "op": "orange",
                    "opRaw": "ORANGE ESPAGNE, S.A.U.",
                    "lat": round(36.0 + idx * 0.12, 6),
                    "lon": -3.70,
                    "dir": f"CL PROV {idx}",
                    "mun": prov,
                    "prov": prov,
                }
                if include_concesiones:
                    rec["concesiones"] = [{"ref": "OR-700", "freq": "758.00 - 768.00"}]
                records.append(rec)
            return records

        class _FakeResp:
            def __init__(self, body: bytes) -> None:
                self._body = body

            def read(self) -> bytes:
                return self._body

            def __enter__(self) -> _FakeResp:
                return self

            def __exit__(self, *_a: object) -> bool:
                return False

        # 1) 1 estación NUEVA sin `concesiones` previas que falla en scan_mode="rapido":
        #    - BandEnricher y main() deben abrir Parte 2 (has_more=True, stop_reason="unscanned_failed_gids")
        #    - Se escribe bands-checkpoint.json.gz y crawlStats.failedGids contiene el GID fallido
        #    - validate_dataset_dir(..., allow_partial=True) pasa (tal como hace CI cuando HAS_MORE=true),
        #      mientras allow_partial=False rechaza el registro sin concesiones.
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            data_dir = tmp / "data"
            data_dir.mkdir(parents=True, exist_ok=True)
            ant_path = data_dir / "antenas.json"
            nov_path = data_dir / "novedades.json"
            elim_path = data_dir / "eliminaciones.json"
            meta_path = data_dir / "meta.json"
            ckpt_path = tmp / "bands-checkpoint.json.gz"
            summary_path = tmp / "scan-summary.json"

            prior_ds = fa.build_dataset(
                _base_52_records(include_concesiones=True),
                crawl_stats={"requestsCount": 10, "isPartialSeed": False},
                updated_at=old_ts,
            )
            fa.write_compact_dataset(prior_ds, ant_path)
            fa.write_novedades_dataset(
                fa.build_novedades_dataset([], scan_id="prev", updated_at=old_ts),
                nov_path,
            )
            fa.write_eliminaciones_dataset(
                fa.build_eliminaciones_dataset(
                    [], scan_id="prev", updated_at=old_ts, census_antenas=prior_ds
                ),
                elim_path,
            )
            fa.build_and_write_dataset_meta(
                meta_path,
                antenas_doc=prior_ds,
                novedades_path=nov_path,
                eliminaciones_path=elim_path,
            )

            crawl_records = _base_52_records(include_concesiones=False) + [
                {
                    "id": "ORANGE ESPAGNE, S.A.U. - GNEWFAIL",
                    "gid": "GNEWFAIL",
                    "op": "orange",
                    "opRaw": "ORANGE ESPAGNE, S.A.U.",
                    "lat": 40.416775,
                    "lon": -3.70379,
                    "dir": "CL NUEVA 1",
                    "mun": "MADRID",
                    "prov": "MADRID",
                }
            ]
            crawl_ds = fa.build_dataset(
                crawl_records,
                crawl_stats={
                    "requestsCount": 196,
                    "durationSeconds": 1.0,
                    "gridBoxesVisited": 196,
                    "subdividedBoxes": 0,
                    "isPartialSeed": False,
                },
                updated_at="2026-12-02T01:00:00Z",
            )

            def _urlopen_fail_new(req: object, **_kw: object) -> _FakeResp:
                url = req.full_url if hasattr(req, "full_url") else str(req)
                gid = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query).get(
                    "emplazamiento", [""]
                )[0]
                if gid == "GNEWFAIL":
                    raise urllib.error.URLError("brand-new station transient failure")
                return _FakeResp(ok_html.encode("iso-8859-1"))

            with (
                mock.patch.object(fa.InfoantenasCrawler, "crawl", return_value=crawl_ds),
                mock.patch("urllib.request.urlopen", side_effect=_urlopen_fail_new),
                mock.patch("time.sleep", return_value=None),
            ):
                rc_new = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--preserve-from",
                        str(ant_path),
                        "--fetch-bands",
                        "--scan-mode",
                        "rapido",
                        "--novedades-output",
                        str(nov_path),
                        "--eliminaciones-output",
                        str(elim_path),
                        "--meta-output",
                        str(meta_path),
                        "--bands-checkpoint-file",
                        str(ckpt_path),
                        "--summary-output",
                        str(summary_path),
                        "--skip-unico-sync",
                        "--workers",
                        "2",
                        "--delay",
                        "0.0",
                    ]
                )
            self.assertEqual(rc_new, 0)
            summary_new = json.loads(summary_path.read_text(encoding="utf-8"))
            self.assertTrue(summary_new["hasMore"])
            self.assertEqual(summary_new["stopReason"], "unscanned_failed_gids")
            self.assertEqual(summary_new["failedGids"], ["GNEWFAIL"])
            self.assertEqual(summary_new["failedGidsCount"], 1)
            self.assertTrue(ckpt_path.exists())
            self.assertEqual(ckpt_path.read_bytes()[:2], b"\x1f\x8b")

            saved_ant = json.loads(ant_path.read_text(encoding="utf-8"))
            self.assertEqual(saved_ant["crawlStats"]["stopReason"], "unscanned_failed_gids")
            self.assertEqual(saved_ant["crawlStats"]["failedGids"], ["GNEWFAIL"])

            val_partial = vd.validate_dataset_dir(
                data_dir,
                expect_schema_version="2",
                allow_partial=True,
                min_antenas=52,
            )
            self.assertTrue(val_partial["ok"], msg=val_partial["errors"])
            val_strict = vd.validate_dataset_dir(
                data_dir,
                expect_schema_version="2",
                allow_partial=False,
                min_antenas=52,
            )
            self.assertFalse(val_strict["ok"])

        # 2) 1 estación EXISTENTE con `concesiones` previas preservadas que falla en `rapido` (_forceBandRescan)
        #    o `completo`: unscanned_after == 0 -> stop_reason="partial_isolated_failures", has_more=False,
        #    sin checkpoint efímero y pasa validate_dataset_dir SIN --allow-partial.
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            data_dir = tmp / "data"
            data_dir.mkdir(parents=True, exist_ok=True)
            ant_path = data_dir / "antenas.json"
            nov_path = data_dir / "novedades.json"
            elim_path = data_dir / "eliminaciones.json"
            meta_path = data_dir / "meta.json"
            ckpt_path = tmp / "bands-checkpoint.json.gz"
            summary_path = tmp / "scan-summary.json"

            existing_ds = fa.build_dataset(
                _base_52_records(include_concesiones=True),
                crawl_stats={"requestsCount": 10, "isPartialSeed": False},
                updated_at=old_ts,
            )
            # Verificar también directamente en BandEnricher con scan_mode="rapido" + _forceBandRescan
            rapido_ds = json.loads(json.dumps(existing_ds))
            rapido_ds["antenas"][0]["_forceBandRescan"] = True

            def _fetch_fail_p0(gid: str) -> str:
                if gid == "P0000":
                    raise urllib.error.URLError("existing station transient failure")
                return ok_html

            enr_rapido = fa.BandEnricher(
                delay_seconds=0.0,
                workers=2,
                max_requests_per_second=0.0,
                scan_mode="rapido",
                fetch_fn=_fetch_fail_p0,
                sleep_fn=lambda _: None,
            )
            enr_rapido.enrich_dataset(rapido_ds)
            self.assertFalse(enr_rapido.has_more)
            self.assertEqual(enr_rapido.stop_reason, "partial_isolated_failures")
            self.assertEqual(enr_rapido.failed_gids, ["P0000"])
            self.assertEqual(
                rapido_ds["antenas"][0]["concesiones"],
                [{"ref": "OR-700", "freq": "758.00 - 768.00"}],
            )

            fa.write_compact_dataset(existing_ds, ant_path)
            fa.write_novedades_dataset(
                fa.build_novedades_dataset([], scan_id="prev", updated_at=old_ts),
                nov_path,
            )
            fa.write_eliminaciones_dataset(
                fa.build_eliminaciones_dataset(
                    [], scan_id="prev", updated_at=old_ts, census_antenas=existing_ds
                ),
                elim_path,
            )
            fa.build_and_write_dataset_meta(
                meta_path,
                antenas_doc=existing_ds,
                novedades_path=nov_path,
                eliminaciones_path=elim_path,
            )

            def _urlopen_fail_p0(req: object, **_kw: object) -> _FakeResp:
                url = req.full_url if hasattr(req, "full_url") else str(req)
                gid = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query).get(
                    "emplazamiento", [""]
                )[0]
                if gid == "P0000":
                    raise urllib.error.URLError("existing station failure")
                return _FakeResp(ok_html.encode("iso-8859-1"))

            with (
                mock.patch("urllib.request.urlopen", side_effect=_urlopen_fail_p0),
                mock.patch("time.sleep", return_value=None),
            ):
                rc_old = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--scan-mode",
                        "completo",
                        "--novedades-output",
                        str(nov_path),
                        "--eliminaciones-output",
                        str(elim_path),
                        "--meta-output",
                        str(meta_path),
                        "--bands-checkpoint-file",
                        str(ckpt_path),
                        "--summary-output",
                        str(summary_path),
                        "--skip-unico-sync",
                        "--workers",
                        "2",
                        "--delay",
                        "0.0",
                    ]
                )
            self.assertEqual(rc_old, 0)
            summary_old = json.loads(summary_path.read_text(encoding="utf-8"))
            self.assertFalse(summary_old["hasMore"])
            self.assertEqual(summary_old["stopReason"], "partial_isolated_failures")
            self.assertEqual(summary_old["failedGids"], ["P0000"])
            self.assertFalse(ckpt_path.exists())

            val_strict_old = vd.validate_dataset_dir(
                data_dir,
                expect_schema_version="2",
                allow_partial=False,
                min_antenas=52,
            )
            self.assertTrue(val_strict_old["ok"], msg=val_strict_old["errors"])

    def test_eliminaciones_stale_census_presence_and_reset_mode_reflect_has_data_changes(
        self,
    ) -> None:
        base_ts = "2026-12-01T10:00:00Z"
        ok_html = (
            "<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>"
            "<tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>"
            "<tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M1</td><td>778.00 - 788.00</td></tr>"
            "</table></body></html>"
        )

        class _FakeResp:
            def __init__(self, body: bytes) -> None:
                self._body = body

            def read(self) -> bytes:
                return self._body

            def __enter__(self) -> _FakeResp:
                return self

            def __exit__(self, *_a: object) -> bool:
                return False

        def _make_v2_antenas() -> dict[str, object]:
            return fa.build_dataset(
                [
                    {
                        "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001",
                        "gid": "2800001",
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "lat": 40.416775,
                        "lon": -3.70379,
                        "dir": "CL MAYOR 1",
                        "mun": "MADRID",
                        "prov": "MADRID",
                        "concesiones": [{"ref": "M1", "freq": "778.00 - 788.00"}],
                    }
                ],
                crawl_stats={
                    "requestsCount": 1,
                    "durationSeconds": 0.1,
                    "gridBoxesVisited": 1,
                    "subdividedBoxes": 0,
                    "isPartialSeed": False,
                },
                updated_at=base_ts,
            )

        def _make_crawl_ds(ts: str) -> dict[str, object]:
            return fa.build_dataset(
                [
                    {
                        "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001",
                        "gid": "2800001",
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "lat": 40.416775,
                        "lon": -3.70379,
                        "dir": "CL MAYOR 1",
                        "mun": "MADRID",
                        "prov": "MADRID",
                    }
                ],
                crawl_stats={
                    "requestsCount": 1,
                    "durationSeconds": 0.1,
                    "gridBoxesVisited": 1,
                    "subdividedBoxes": 0,
                    "isPartialSeed": False,
                },
                updated_at=ts,
            )

        def _write_stale_eliminaciones(elim_path: Path) -> None:
            stale_doc = fa.build_eliminaciones_dataset(
                [
                    {
                        "id": "elim-stale-1",
                        "tipo": "frecuencia",
                        "op": "movistar",
                        "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                        "codigo": "2800001",
                        "antennaId": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001",
                        "scannedAt": "2026-11-30T10:00:00Z",
                        "fecha": "30/11/2026 11:00:00",
                        "scanId": "scan-prev",
                        "stillExistsInCensus": False,
                    }
                ],
                scan_id="scan-prev",
                updated_at=base_ts,
            )
            stale_doc["eliminaciones"][0]["stillExistsInCensus"] = False
            fa.write_eliminaciones_dataset(stale_doc, elim_path)

        def _run_once(
            mode_name: str,
            crawl_ts: str,
            *,
            ant_path: Path,
            nov_path: Path,
            elim_path: Path,
            meta_path: Path,
            summary_path: Path,
        ) -> int:
            if mode_name == "enrich_bands_only":
                return fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(ant_path),
                        "--output",
                        str(ant_path),
                        "--scan-mode",
                        "rapido",
                        "--novedades-output",
                        str(nov_path),
                        "--eliminaciones-output",
                        str(elim_path),
                        "--meta-output",
                        str(meta_path),
                        "--summary-output",
                        str(summary_path),
                        "--skip-unico-sync",
                        "--workers",
                        "1",
                        "--delay",
                        "0.0",
                    ]
                )
            with (
                mock.patch.object(
                    fa.InfoantenasCrawler,
                    "crawl",
                    return_value=_make_crawl_ds(crawl_ts),
                ),
                mock.patch(
                    "urllib.request.urlopen",
                    return_value=_FakeResp(ok_html.encode("iso-8859-1")),
                ),
                mock.patch("time.sleep", return_value=None),
            ):
                return fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--preserve-from",
                        str(ant_path),
                        "--fetch-bands",
                        "--scan-mode",
                        "rapido",
                        "--novedades-output",
                        str(nov_path),
                        "--eliminaciones-output",
                        str(elim_path),
                        "--meta-output",
                        str(meta_path),
                        "--summary-output",
                        str(summary_path),
                        "--skip-unico-sync",
                        "--workers",
                        "1",
                        "--delay",
                        "0.0",
                    ]
                )

        # 1) Ambos caminos (--enrich-bands-only y crawl completo) con record_novedades=True por defecto:
        #    antenas.json v2 sin cambios + stillExistsInCensus obsoleto (False) en eliminaciones.json
        #    -> eliminacionesCensusChanged=True, hasDataChanges=True, repara eliminaciones.json y meta.json.
        #    Una segunda ejecución limpia deja todos los archivos intactos byte-a-byte y mtime con hasDataChanges=False.
        for mode_name in ("enrich_bands_only", "full_crawl"):
            with self.subTest(mode=mode_name), tempfile.TemporaryDirectory() as tmpdir:
                tmp = Path(tmpdir)
                ant_path = tmp / "antenas.json"
                nov_path = tmp / "novedades.json"
                elim_path = tmp / "eliminaciones.json"
                meta_path = tmp / "meta.json"
                summary_path = tmp / "scan-summary.json"

                v2_ds = _make_v2_antenas()
                fa.write_compact_dataset(v2_ds, ant_path)
                fa.write_novedades_dataset(
                    fa.build_novedades_dataset([], scan_id="scan-prev", updated_at=base_ts),
                    nov_path,
                )
                _write_stale_eliminaciones(elim_path)
                fa.build_and_write_dataset_meta(
                    meta_path,
                    antenas_doc=v2_ds,
                    novedades_path=nov_path,
                    eliminaciones_path=elim_path,
                )

                rc1 = _run_once(
                    mode_name,
                    "2026-12-02T01:00:00Z",
                    ant_path=ant_path,
                    nov_path=nov_path,
                    elim_path=elim_path,
                    meta_path=meta_path,
                    summary_path=summary_path,
                )
                self.assertEqual(rc1, 0)
                sum1 = json.loads(summary_path.read_text(encoding="utf-8"))
                self.assertTrue(sum1["eliminacionesCensusChanged"])
                self.assertTrue(sum1["hasDataChanges"])
                self.assertFalse(sum1["overallNoChanges"])
                repaired_elim = json.loads(elim_path.read_text(encoding="utf-8"))
                self.assertTrue(repaired_elim["eliminaciones"][0]["stillExistsInCensus"])
                meta_after_repair = json.loads(meta_path.read_text(encoding="utf-8"))
                self.assertEqual(meta_after_repair["antenas"]["total"], 1)

                # Segunda ejecución limpia: 0 cambios y 0 escrituras (bytes y mtime intactos)
                tracked = (ant_path, nov_path, elim_path, meta_path)
                bytes_before = {p: p.read_bytes() for p in tracked}
                mtimes_before = {p: p.stat().st_mtime_ns for p in tracked}

                rc2 = _run_once(
                    mode_name,
                    "2026-12-02T02:00:00Z",
                    ant_path=ant_path,
                    nov_path=nov_path,
                    elim_path=elim_path,
                    meta_path=meta_path,
                    summary_path=summary_path,
                )
                self.assertEqual(rc2, 0)
                sum2 = json.loads(summary_path.read_text(encoding="utf-8"))
                self.assertFalse(sum2["eliminacionesCensusChanged"])
                self.assertFalse(sum2["hasDataChanges"])
                self.assertTrue(sum2["overallNoChanges"])
                for p in tracked:
                    self.assertEqual(
                        p.read_bytes(),
                        bytes_before[p],
                        msg=f"{p.name} modificado en 2a ejecución limpia ({mode_name})",
                    )
                    self.assertEqual(
                        p.stat().st_mtime_ns,
                        mtimes_before[p],
                        msg=f"mtime de {p.name} cambió en 2a ejecución limpia ({mode_name})",
                    )

        # 2) Modos --novedades-mode reset y --eliminaciones-mode reset con antenas sin cambios:
        #    si el reset mutó bytes en disco, hasDataChanges DEBE ser True (jamás False).
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            ant_path = tmp / "antenas.json"
            nov_path = tmp / "novedades.json"
            elim_path = tmp / "eliminaciones.json"
            meta_path = tmp / "meta.json"
            summary_path = tmp / "scan-summary.json"

            v2_ds = _make_v2_antenas()
            fa.write_compact_dataset(v2_ds, ant_path)
            fa.write_novedades_dataset(
                fa.build_novedades_dataset(
                    [
                        {
                            "id": "nov-old-1",
                            "tipo": "antena",
                            "op": "movistar",
                            "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                            "codigo": "2800001",
                            "antennaId": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001",
                            "scannedAt": base_ts,
                            "fecha": "01/12/2026 11:00:00",
                            "scanId": "scan-prev",
                        }
                    ],
                    scan_id="scan-prev",
                    updated_at=base_ts,
                ),
                nov_path,
            )
            fa.write_eliminaciones_dataset(
                fa.build_eliminaciones_dataset(
                    [
                        {
                            "id": "elim-old-1",
                            "tipo": "frecuencia",
                            "op": "movistar",
                            "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                            "codigo": "2800001",
                            "antennaId": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001",
                            "scannedAt": base_ts,
                            "fecha": "01/12/2026 11:00:00",
                            "scanId": "scan-prev",
                        }
                    ],
                    scan_id="scan-prev",
                    updated_at=base_ts,
                    census_antenas=v2_ds,
                ),
                elim_path,
            )

            rc_nov_reset = fa.main(
                [
                    "--enrich-bands-only",
                    "--input",
                    str(ant_path),
                    "--output",
                    str(ant_path),
                    "--scan-mode",
                    "rapido",
                    "--novedades-output",
                    str(nov_path),
                    "--novedades-mode",
                    "reset",
                    "--eliminaciones-output",
                    str(elim_path),
                    "--meta-output",
                    str(meta_path),
                    "--summary-output",
                    str(summary_path),
                    "--skip-unico-sync",
                    "--workers",
                    "1",
                    "--delay",
                    "0.0",
                ]
            )
            self.assertEqual(rc_nov_reset, 0)
            self.assertEqual(json.loads(nov_path.read_text(encoding="utf-8"))["novedades"], [])
            sum_nov_reset = json.loads(summary_path.read_text(encoding="utf-8"))
            self.assertTrue(sum_nov_reset["hasDataChanges"])

            rc_elim_reset = fa.main(
                [
                    "--enrich-bands-only",
                    "--input",
                    str(ant_path),
                    "--output",
                    str(ant_path),
                    "--scan-mode",
                    "rapido",
                    "--novedades-output",
                    str(nov_path),
                    "--eliminaciones-output",
                    str(elim_path),
                    "--eliminaciones-mode",
                    "reset",
                    "--meta-output",
                    str(meta_path),
                    "--summary-output",
                    str(summary_path),
                    "--skip-unico-sync",
                    "--workers",
                    "1",
                    "--delay",
                    "0.0",
                ]
            )
            self.assertEqual(rc_elim_reset, 0)
            self.assertEqual(
                json.loads(elim_path.read_text(encoding="utf-8"))["eliminaciones"], []
            )
            sum_elim_reset = json.loads(summary_path.read_text(encoding="utf-8"))
            self.assertTrue(sum_elim_reset["hasDataChanges"])

    def test_publish_scan_status_part1_hard_abort_unscanned_failed_gids(self) -> None:
        self.assertIn("unscanned_failed_gids", pss.HARD_ABORT_STOP_REASONS)
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            status_path = tmp / "scan-status.json"
            ant_path = tmp / "antenas.json"
            ant_path.write_text(
                json.dumps(
                    {
                        "schemaVersion": 2,
                        "updatedAt": "2026-12-01T10:00:00Z",
                        "total": 10,
                        "antenas": [
                            {"id": f"A-{i}", "gid": str(i), "concesiones": []}
                            for i in range(10)
                        ],
                    }
                ),
                encoding="utf-8",
            )
            with mock.patch.object(pss, "push_status_to_branch", return_value=True):
                rc = pss.main(
                    [
                        "--status-file",
                        str(status_path),
                        "--mode",
                        "finalize",
                        "--scan-id",
                        "s-p1-abort",
                        "--part",
                        "1/2",
                        "--scan-mode",
                        "rapido",
                        "--antenas-file",
                        str(ant_path),
                        "--job-status",
                        "success",
                        "--has-more",
                        "false",
                        "--stop-reason",
                        "unscanned_failed_gids",
                        "--failed-gids-count",
                        "1",
                    ]
                )
            self.assertEqual(rc, 0)
            doc = json.loads(status_path.read_text(encoding="utf-8"))
            self.assertEqual(doc["state"], "stopped")
            self.assertEqual(doc["stopReason"], "unscanned_failed_gids")
            self.assertEqual(doc["failedGidsCount"], 1)
            self.assertNotIn("completedDatasetUpdatedAt", doc)
            self.assertNotIn("noChanges", doc)

    def test_cartel_5g_classification_record_entries_and_prior_index(self) -> None:
        def _mov(
            gid: str,
            *,
            bandas: list[str] | None = None,
            frecuencias: list[str] | None = None,
            concesiones: list[dict[str, str]] | None = None,
            op: str | None = "movistar",
            op_raw: str = "TELEFONICA MOVILES ESPAÑA, S.A.U.",
            merged_gids: list[str] | None = None,
        ) -> dict[str, Any]:
            rec: dict[str, Any] = {
                "id": f"{op_raw} - {gid}",
                "gid": gid,
                "op": op,
                "opRaw": op_raw,
                "lat": 40.42,
                "lon": -3.70,
                "dir": "CL TEST 1",
                "mun": "MADRID",
                "prov": "MADRID",
            }
            if bandas is not None:
                rec["bandas"] = bandas
            if frecuencias is not None:
                rec["frecuencias"] = frecuencias
            if concesiones is not None:
                rec["concesiones"] = concesiones
            if merged_gids is not None:
                rec["mergedGids"] = merged_gids
            return rec

        # 1) Casos positivos Cartel 5G: Telefónica exclusivamente N78+B3 o N78+B7
        self.assertTrue(
            fa._record_is_cartel_5g(
                _mov(
                    "C1",
                    bandas=["1800 MHz", "3500 MHz"],
                    frecuencias=["1805.10 - 1825.10", "3460.00 - 3600.00"],
                    concesiones=[
                        {"ref": "M1", "freq": "1805.10 - 1825.10"},
                        {"ref": "M2", "freq": "3460.00 - 3600.00"},
                    ],
                )
            )
        )
        self.assertTrue(
            fa._record_is_cartel_5g(
                _mov(
                    "C2",
                    bandas=["2600 MHz", "3500 MHz"],
                    frecuencias=["2620.00 - 2640.00", "3460.00 - 3600.00"],
                    concesiones=[
                        {"ref": "M1", "freq": "2620.00 - 2640.00"},
                        {"ref": "M2", "freq": "3460.00 - 3600.00"},
                    ],
                )
            )
        )
        # Compacto v2 (solo concesiones, sin bandas/frecuencias)
        self.assertTrue(
            fa._record_is_cartel_5g(
                _mov(
                    "C3",
                    concesiones=[
                        {"ref": "M1", "freq": "1805.10 - 1825.10"},
                        {"ref": "M2", "freq": "3460.00 - 3600.00"},
                    ],
                )
            )
        )
        self.assertTrue(
            fa._record_is_cartel_5g(
                _mov(
                    "C4",
                    concesiones=[
                        {"ref": "M1", "freq": "2620.00 - 2640.00"},
                        {"ref": "M2", "freq": "2620.00 - 2640.00"},
                        {"ref": "M3", "freq": "3460.00 - 3600.00"},
                    ],
                )
            )
        )
        # Códigos directos (incluyendo N78+ y case-insensitive), GHz y op inferido desde opRaw
        self.assertTrue(fa._record_is_cartel_5g(_mov("C5", bandas=["N78", "B3"])))
        self.assertTrue(fa._record_is_cartel_5g(_mov("C6", bandas=["n78+", "b7"])))
        self.assertTrue(
            fa._record_is_cartel_5g(
                _mov(
                    "C7",
                    frecuencias=["3.46 - 3.60 GHz", "1.805 - 1.825 GHz"],
                    op=None,
                )
            )
        )
        self.assertTrue(
            fa._record_is_cartel_5g(_mov("C8", bandas=["2600 MHz", "3500 MHz"]))
        )

        # 2) Operadoras distintas de Telefónica/Movistar: jamás Cartel 5G
        for other_op, other_raw in [
            ("orange", "ORANGE ESPAGNE, S.A.U."),
            ("vodafone", "VODAFONE ESPAÑA, S.A.U."),
            ("digi", "DS MOBILE NETWORKS, S.L."),
            ("otros", "OPERADOR LOCAL, S.L."),
        ]:
            self.assertFalse(
                fa._record_is_cartel_5g(
                    _mov(
                        f"NONMOV_{other_op}",
                        bandas=["2600 MHz", "3500 MHz"],
                        frecuencias=["2620.00 - 2640.00", "3460.00 - 3600.00"],
                        op=other_op,
                        op_raw=other_raw,
                    )
                )
            )

        # 3) Bandas adicionales conocidas o desconocidas -> rechazadas
        rejected_cases = [
            # N78 + B3 + B7
            _mov(
                "R1",
                bandas=["1800 MHz", "2600 MHz", "3500 MHz"],
                frecuencias=[
                    "1805.10 - 1825.10",
                    "2620.00 - 2640.00",
                    "3460.00 - 3600.00",
                ],
            ),
            # N78 + B7 + G9
            _mov(
                "R2",
                bandas=["900 MHz", "2600 MHz", "3500 MHz"],
                frecuencias=[
                    "935.10 - 949.90",
                    "2620.00 - 2640.00",
                    "3460.00 - 3600.00",
                ],
            ),
            # N78 + B3 + N258 (26 GHz)
            _mov(
                "R3",
                concesiones=[
                    {"ref": "M1", "freq": "25.70 - 26.70"},
                    {"ref": "M2", "freq": "1805.10 - 1825.10"},
                    {"ref": "M3", "freq": "3460.00 - 3600.00"},
                ],
            ),
            # N78 + B3 + banda desconocida 1500 MHz (etiqueta comercial)
            _mov("R4", bandas=["1500 MHz", "1800 MHz", "3500 MHz"]),
            # N78 + B3 + rango desconocido 1452-1492 MHz (v2 sin bandas)
            _mov(
                "R5",
                concesiones=[
                    {"ref": "M1", "freq": "1452.00 - 1492.00"},
                    {"ref": "M2", "freq": "1805.10 - 1825.10"},
                    {"ref": "M3", "freq": "3460.00 - 3600.00"},
                ],
            ),
            # N78 + B7 + texto no reconocido
            _mov("R6", bandas=["2600 MHz", "3500 MHz", "banda rara"]),
            # B7+ + N78 (con etiqueta genérica "2600 MHz" que NO debe añadir B7)
            _mov(
                "R7",
                bandas=["2600 MHz", "3500 MHz"],
                frecuencias=["2680.00 - 2690.00", "3460.00 - 3600.00"],
            ),
            # B38 + N78 (con etiqueta genérica "2600 MHz" que NO debe añadir B7)
            _mov(
                "R8",
                bandas=["2600 MHz", "3500 MHz"],
                frecuencias=["2570.00 - 2620.00", "3460.00 - 3600.00"],
            ),
            # Códigos directos B7+ / B38 + N78
            _mov("R9", bandas=["N78", "B7+"]),
            _mov("R10", bandas=["N78", "B38"]),
            # Solo N78, solo B3, solo B7, vacío
            _mov("R11", bandas=["3500 MHz"], frecuencias=["3460.00 - 3600.00"]),
            _mov("R12", bandas=["1800 MHz"], frecuencias=["1805.10 - 1825.10"]),
            _mov("R13", bandas=["2600 MHz"], frecuencias=["2620.00 - 2640.00"]),
            _mov("R14", concesiones=[]),
            # N78 + N28+ (700 MHz)
            _mov(
                "R15",
                bandas=["700 MHz", "3500 MHz"],
                frecuencias=["758.00 - 788.00", "3460.00 - 3600.00"],
            ),
        ]
        for rec_case in rejected_cases:
            self.assertFalse(
                fa._record_is_cartel_5g(rec_case),
                msg=f"Esperado False para {rec_case['gid']}",
            )

        # 4) `_entries_are_cartel_5g` sobre entradas crudas de detalleEstacion.do
        self.assertTrue(
            fa._entries_are_cartel_5g(
                [
                    {
                        "minMhz": 1805.1,
                        "maxMhz": 1825.1,
                        "frecuencia": "1805.10 - 1825.10",
                        "banda": "1800 MHz",
                    },
                    {
                        "minMhz": 3460.0,
                        "maxMhz": 3600.0,
                        "frecuencia": "3460.00 - 3600.00",
                        "banda": "3500 MHz",
                    },
                ]
            )
        )
        self.assertTrue(
            fa._entries_are_cartel_5g(
                [
                    {
                        "minMhz": 2620.0,
                        "maxMhz": 2640.0,
                        "frecuencia": "2620.00 - 2640.00",
                        "banda": "2600 MHz",
                    },
                    {
                        "minMhz": 3460.0,
                        "maxMhz": 3600.0,
                        "frecuencia": "3460.00 - 3600.00",
                        "banda": "3500 MHz",
                    },
                ]
            )
        )
        # B7+ / B38 con etiqueta comercial "2600 MHz" en entries -> NO es Cartel 5G
        self.assertFalse(
            fa._entries_are_cartel_5g(
                [
                    {
                        "minMhz": 2680.0,
                        "maxMhz": 2690.0,
                        "frecuencia": "2680.00 - 2690.00",
                        "banda": "2600 MHz",
                    },
                    {
                        "minMhz": 3460.0,
                        "maxMhz": 3600.0,
                        "frecuencia": "3460.00 - 3600.00",
                        "banda": "3500 MHz",
                    },
                ]
            )
        )
        self.assertFalse(
            fa._entries_are_cartel_5g(
                [
                    {
                        "minMhz": 2570.0,
                        "maxMhz": 2620.0,
                        "frecuencia": "2570.00 - 2620.00",
                        "banda": "2600 MHz",
                    },
                    {
                        "minMhz": 3460.0,
                        "maxMhz": 3600.0,
                        "frecuencia": "3460.00 - 3600.00",
                        "banda": "3500 MHz",
                    },
                ]
            )
        )
        # Banda desconocida 1500 MHz o banda extra -> NO es Cartel 5G
        self.assertFalse(
            fa._entries_are_cartel_5g(
                [
                    {"minMhz": 1452.0, "maxMhz": 1492.0, "banda": "1500 MHz"},
                    {"minMhz": 1805.1, "maxMhz": 1825.1, "banda": "1800 MHz"},
                    {"minMhz": 3460.0, "maxMhz": 3600.0, "banda": "3500 MHz"},
                ]
            )
        )
        self.assertFalse(
            fa._entries_are_cartel_5g(
                [{"minMhz": 3460.0, "maxMhz": 3600.0, "banda": "3500 MHz"}]
            )
        )
        self.assertFalse(fa._entries_are_cartel_5g([]))

        # 5) Respaldo 1-a-1 en `prior_index` cuando el registro de censo no trae RF propio
        prior_cartel = _mov(
            "P_CARTEL",
            concesiones=[
                {"ref": "M1", "freq": "2620.00 - 2640.00"},
                {"ref": "M2", "freq": "3460.00 - 3600.00"},
            ],
        )
        prior_merged = _mov(
            "P_MERGED_1",
            merged_gids=["P_MERGED_1", "P_MERGED_2"],
            concesiones=[
                {"ref": "M1", "freq": "2620.00 - 2640.00"},
                {"ref": "M2", "freq": "3460.00 - 3600.00"},
            ],
        )
        prior_idx = fa.build_prior_antenna_index(
            {"updatedAt": "2026-12-01T00:00:00Z", "antenas": [prior_cartel, prior_merged]}
        )
        # Coincidencia exacta 1-a-1 por id
        self.assertTrue(
            fa._record_is_cartel_5g(_mov("P_CARTEL"), prior_index=prior_idx)
        )
        # Coincidencia exacta 1-a-1 por (movistar, gid) aunque cambie el texto de id
        alt_id_rec = _mov("P_CARTEL")
        alt_id_rec["id"] = "ALT_ID_P_CARTEL"
        self.assertTrue(fa._record_is_cartel_5g(alt_id_rec, prior_index=prior_idx))
        # Si ya tiene RF propio vacío (`concesiones: []`), NO hace fallback a prior_index
        self.assertFalse(
            fa._record_is_cartel_5g(
                _mov("P_CARTEL", concesiones=[]), prior_index=prior_idx
            )
        )
        # Si el prior estaba fusionado con otro GID, NO es coincidencia 1-a-1 -> False
        self.assertFalse(
            fa._record_is_cartel_5g(_mov("P_MERGED_1"), prior_index=prior_idx)
        )

    def test_cartel_5g_exact_coords_non_fusion_partitioning_and_provisional(self) -> None:
        def _rec(
            gid: str,
            lat: float,
            lon: float,
            freqs: list[str],
            bandas: list[str],
            *,
            op: str = "movistar",
            op_raw: str = "TELEFONICA MOVILES ESPAÑA, S.A.U.",
            dir_str: str = "CL MAYOR 1",
        ) -> dict[str, Any]:
            return {
                "id": f"{op_raw} - {gid}",
                "gid": gid,
                "op": op,
                "opRaw": op_raw,
                "lat": lat,
                "lon": lon,
                "dir": dir_str,
                "mun": "MADRID",
                "prov": "MADRID",
                "bandas": bandas,
                "frecuencias": freqs,
                "concesiones": [
                    {"ref": f"REF-{gid}-{i}", "freq": f} for i, f in enumerate(freqs)
                ],
                "bandsScannedAt": "2026-12-01T10:00:00Z",
            }

        # 1) Cartel 5G (N78+B7) + Movistar sin N78 (B20+G9) -> JAMÁS se fusionan
        pair_cartel_legacy = [
            _rec(
                "C_LEG_1",
                40.410000,
                -3.700000,
                ["2620.00 - 2640.00", "3460.00 - 3600.00"],
                ["2600 MHz", "3500 MHz"],
            ),
            _rec(
                "C_LEG_2",
                40.410000,
                -3.700000,
                ["852.00 - 862.00", "935.10 - 949.90"],
                ["800 MHz", "900 MHz"],
            ),
        ]
        self.assertFalse(fa._needs_exact_coord_fusion(pair_cartel_legacy))
        out1, cnt1 = fa.fuse_same_operator_exact_coords(pair_cartel_legacy)
        self.assertEqual(cnt1, 0)
        self.assertEqual([r["gid"] for r in out1], ["C_LEG_1", "C_LEG_2"])
        self.assertNotIn("mergedGids", out1[0])
        self.assertNotIn("mergedGids", out1[1])

        # 2) Cartel 5G (N78+B3) + Cartel 5G (N78+B7) -> JAMÁS se fusionan
        pair_two_cartels = [
            _rec(
                "C_C_1",
                40.420000,
                -3.700000,
                ["1805.10 - 1825.10", "3460.00 - 3600.00"],
                ["1800 MHz", "3500 MHz"],
            ),
            _rec(
                "C_C_2",
                40.420000,
                -3.700000,
                ["2620.00 - 2640.00", "3460.00 - 3600.00"],
                ["2600 MHz", "3500 MHz"],
            ),
        ]
        self.assertFalse(fa._needs_exact_coord_fusion(pair_two_cartels))
        out2, cnt2 = fa.fuse_same_operator_exact_coords(pair_two_cartels)
        self.assertEqual(cnt2, 0)
        self.assertEqual([r["gid"] for r in out2], ["C_C_1", "C_C_2"])

        # 3) Particionamiento 3+ registros: [Cartel 5G, Legacy1(B20), Legacy2(G9)]
        #    Cartel 5G separado; Legacy1 + Legacy2 fusionados preservando orden original
        trio_cartel_first = [
            _rec(
                "T_CARTEL",
                40.430000,
                -3.700000,
                ["1805.10 - 1825.10", "3460.00 - 3600.00"],
                ["1800 MHz", "3500 MHz"],
                dir_str="FAROLA 5G",
            ),
            _rec(
                "T_LEG1",
                40.430000,
                -3.700000,
                ["852.00 - 862.00"],
                ["800 MHz"],
            ),
            _rec(
                "T_LEG2",
                40.430000,
                -3.700000,
                ["935.10 - 949.90"],
                ["900 MHz"],
            ),
        ]
        self.assertTrue(fa._needs_exact_coord_fusion(trio_cartel_first))
        out3, cnt3 = fa.fuse_same_operator_exact_coords(trio_cartel_first)
        self.assertEqual(cnt3, 1)
        self.assertEqual([r["gid"] for r in out3], ["T_CARTEL", "T_LEG1"])
        self.assertNotIn("mergedGids", out3[0])
        self.assertEqual(out3[0]["bandas"], ["1800 MHz", "3500 MHz"])
        self.assertEqual(out3[1]["mergedGids"], ["T_LEG1", "T_LEG2"])
        self.assertEqual(out3[1]["bandas"], ["800 MHz", "900 MHz"])
        self.assertFalse(fa._needs_exact_coord_fusion(out3))

        # Orden con Cartel 5G en medio: [Legacy1, Cartel 5G, Legacy2] -> [Fused(Legacy1+Legacy2), Cartel 5G]
        trio_cartel_middle = [
            trio_cartel_first[1],
            trio_cartel_first[0],
            trio_cartel_first[2],
        ]
        self.assertTrue(fa._needs_exact_coord_fusion(trio_cartel_middle))
        out3_mid, cnt3_mid = fa.fuse_same_operator_exact_coords(trio_cartel_middle)
        self.assertEqual(cnt3_mid, 1)
        self.assertEqual([r["gid"] for r in out3_mid], ["T_LEG1", "T_CARTEL"])
        self.assertEqual(out3_mid[0]["mergedGids"], ["T_LEG1", "T_LEG2"])
        self.assertNotIn("mergedGids", out3_mid[1])

        # 4) [Cartel 5G, MacroN78_A, MacroN78_B] -> 2 no-Cartel con N78 -> los 3 separados
        trio_two_macro_n78 = [
            _rec(
                "M_CARTEL",
                40.440000,
                -3.700000,
                ["2620.00 - 2640.00", "3460.00 - 3600.00"],
                ["2600 MHz", "3500 MHz"],
            ),
            _rec(
                "M_N78_A",
                40.440000,
                -3.700000,
                ["852.00 - 862.00", "3460.00 - 3600.00"],
                ["800 MHz", "3500 MHz"],
            ),
            _rec(
                "M_N78_B",
                40.440000,
                -3.700000,
                ["2155.00 - 2170.00", "3500.00 - 3600.00"],
                ["2100 MHz", "3500 MHz"],
            ),
        ]
        self.assertFalse(fa._needs_exact_coord_fusion(trio_two_macro_n78))
        out4, cnt4 = fa.fuse_same_operator_exact_coords(trio_two_macro_n78)
        self.assertEqual(cnt4, 0)
        self.assertEqual(len(out4), 3)

        # 5) [Cartel 5G, MacroN78(B20+B3+N78), Legacy(G9)] -> Cartel separado; MacroN78 + Legacy fusionan
        trio_macro_plus_legacy = [
            _rec(
                "ML_CARTEL",
                40.445000,
                -3.700000,
                ["2620.00 - 2640.00", "3460.00 - 3600.00"],
                ["2600 MHz", "3500 MHz"],
            ),
            _rec(
                "ML_MACRO",
                40.445000,
                -3.700000,
                ["852.00 - 862.00", "1805.10 - 1825.10", "3460.00 - 3600.00"],
                ["800 MHz", "1800 MHz", "3500 MHz"],
            ),
            _rec(
                "ML_LEG",
                40.445000,
                -3.700000,
                ["935.10 - 949.90"],
                ["900 MHz"],
            ),
        ]
        self.assertTrue(fa._needs_exact_coord_fusion(trio_macro_plus_legacy))
        out5, cnt5 = fa.fuse_same_operator_exact_coords(trio_macro_plus_legacy)
        self.assertEqual(cnt5, 1)
        self.assertEqual([r["gid"] for r in out5], ["ML_CARTEL", "ML_LEG"])
        self.assertNotIn("mergedGids", out5[0])
        self.assertEqual(out5[1]["mergedGids"], ["ML_LEG", "ML_MACRO"])

        # 6) Orange con N78+B7 + Orange sin N78 en misma coordenada exacta -> SÍ se fusionan
        orange_pair = [
            _rec(
                "ORA_1",
                40.450000,
                -3.700000,
                ["2640.00 - 2660.00", "3600.00 - 3700.00"],
                ["2600 MHz", "3500 MHz"],
                op="orange",
                op_raw="ORANGE ESPAGNE, S.A.U.",
            ),
            _rec(
                "ORA_2",
                40.450000,
                -3.700000,
                ["832.00 - 842.00"],
                ["800 MHz"],
                op="orange",
                op_raw="ORANGE ESPAGNE, S.A.U.",
            ),
        ]
        self.assertTrue(fa._needs_exact_coord_fusion(orange_pair))
        out_ora, cnt_ora = fa.fuse_same_operator_exact_coords(orange_pair)
        self.assertEqual(cnt_ora, 1)
        self.assertEqual(len(out_ora), 1)
        self.assertEqual(out_ora[0]["mergedGids"], ["ORA_1", "ORA_2"])

        # 7) Recrawl de censo (sin campos RF) contra prior_index preserva separación del Cartel 5G
        prior_ds = fa.build_dataset(
            pair_cartel_legacy + trio_cartel_first,
            crawl_stats={"requestsCount": 1, "durationSeconds": 0.1},
            updated_at="2026-12-01T12:00:00Z",
        )
        self.assertEqual(prior_ds["total"], 4)
        self.assertEqual(prior_ds["crawlStats"]["exactCoordFusedDuplicates"], 1)
        prior_idx = fa.build_prior_antenna_index(prior_ds)
        census_blank = [
            {
                k: v
                for k, v in r.items()
                if k not in ("bandas", "frecuencias", "concesiones", "bandsScannedAt")
            }
            for r in (pair_cartel_legacy + trio_cartel_first)
        ]
        self.assertTrue(
            fa._needs_exact_coord_fusion(census_blank, prior_index=prior_idx)
        )
        recrawl_ds = fa.build_dataset(
            census_blank,
            crawl_stats={"requestsCount": 1, "durationSeconds": 0.1},
            updated_at="2026-12-02T00:00:00Z",
            preserve_from=prior_idx,
            prior_index=prior_idx,
        )
        self.assertEqual(recrawl_ds["total"], 4)
        self.assertEqual(recrawl_ds["crawlStats"]["exactCoordFusedDuplicates"], 1)
        recrawl_by_gid = {a["gid"]: a for a in recrawl_ds["antenas"]}
        self.assertNotIn("mergedGids", recrawl_by_gid["C_LEG_1"])
        self.assertNotIn("mergedGids", recrawl_by_gid["C_LEG_2"])
        self.assertNotIn("mergedGids", recrawl_by_gid["T_CARTEL"])
        self.assertEqual(recrawl_by_gid["T_LEG1"]["mergedGids"], ["T_LEG1", "T_LEG2"])

        # 8) `_provisional_exact_op_coords` NO suprime altas nuevas sobre un Cartel 5G único en prior
        only_cartel_prior = fa.build_prior_antenna_index(
            {
                "updatedAt": "2026-12-01T00:00:00Z",
                "antenas": [pair_cartel_legacy[0]],
            }
        )
        captured_prov: list[dict[str, Any]] = []

        class _CaptureStream:
            def record_provisional_new_antennas(
                self, ants: list[dict[str, Any]], novs: list[dict[str, Any]]
            ) -> bool:
                captured_prov.extend(ants)
                return True

        crawler = fa.InfoantenasCrawler(
            delay_seconds=0.0,
            prior_index=only_cartel_prior,
            record_novedades=True,
            live_stream=_CaptureStream(),  # type: ignore[arg-type]
        )
        crawler._ingest_features(
            [
                {
                    "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - NEW_COLOCATED",
                    "geometry": {"type": "Point", "coordinates": [-3.700000, 40.410000]},
                    "properties": {
                        "Gis_ID": "NEW_COLOCATED",
                        "Gis_Codigo": "TELEFONICA MOVILES ESPAÑA, S.A.U. - NEW_COLOCATED",
                        "Gis_Latitud": "40.410000",
                        "Gis_Longitud": "-3.700000",
                        "Dirección": "CL MAYOR 1. MADRID, MADRID",
                    },
                }
            ]
        )
        self.assertEqual([a["gid"] for a in captured_prov], ["NEW_COLOCATED"])

    def test_cartel_5g_band_enricher_rescan_split_two_and_three_gids(self) -> None:
        # 1) Caso 2 GIDs previamente fusionados: 1 Cartel 5G (N78+B7) + 1 legacy sin N78 (B20+G9)
        fused_2gid_ds: dict[str, Any] = {
            "updatedAt": "2026-12-01T10:00:00Z",
            "total": 1,
            "crawlStats": {"exactCoordFusedDuplicates": 1, "bandsPopulatedCount": 1},
            "operators": {},
            "provinces": [],
            "antenas": [
                {
                    "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2850001",
                    "gid": "2850001",
                    "op": "movistar",
                    "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                    "lat": 40.415000,
                    "lon": -3.705000,
                    "dir": "CL ALCALA 100",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "mergedGids": ["2850001", "2850002"],
                    "bandas": ["800 MHz", "900 MHz", "2600 MHz", "3500 MHz"],
                    "frecuencias": [
                        "852.00 - 862.00",
                        "935.10 - 949.90",
                        "2620.00 - 2640.00",
                        "3460.00 - 3600.00",
                    ],
                    "concesiones": [
                        {"ref": "M1", "freq": "852.00 - 862.00"},
                        {"ref": "M2", "freq": "935.10 - 949.90"},
                        {"ref": "M3", "freq": "2620.00 - 2640.00"},
                        {"ref": "M4", "freq": "3460.00 - 3600.00"},
                    ],
                    "bandsScannedAt": "2026-12-01T08:00:00Z",
                }
            ],
        }
        raw_lookup_2 = {
            ("movistar", "2850001"): {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2850001",
                "gid": "2850001",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.415000,
                "lon": -3.705000,
                "dir": "CL ALCALA 100 (MACRO)",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            ("movistar", "2850002"): {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2850002",
                "gid": "2850002",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.415000,
                "lon": -3.705000,
                "dir": "CL ALCALA 100 (CARTEL 5G)",
                "mun": "MADRID",
                "prov": "MADRID",
            },
        }
        html_2 = {
            "2850001": """<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M1</td><td>852.00 - 862.00</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M2</td><td>935.10 - 949.90</td></tr>
            </table></body></html>""",
            "2850002": """<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M3</td><td>2620.00 - 2640.00</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M4</td><td>3460.00 - 3600.00</td></tr>
            </table></body></html>""",
        }
        enricher_2 = fa.BandEnricher(
            delay_seconds=0.0,
            workers=1,
            rescan_since="2026-12-01T09:00:00Z",
            raw_records_by_op_gid=raw_lookup_2,
            record_novedades=True,
            fetch_fn=lambda g: html_2[g],
            sleep_fn=lambda _: None,
        )
        enricher_2.enrich_dataset(fused_2gid_ds)
        self.assertEqual(fused_2gid_ds["total"], 2)
        self.assertEqual(fused_2gid_ds["crawlStats"]["exactCoordFusedDuplicates"], 0)
        self.assertEqual(fused_2gid_ds["operators"]["movistar"]["count"], 2)
        self.assertEqual(enricher_2.discovered_eliminaciones, [])
        self.assertEqual(enricher_2.discovered_novedades, [])
        self.assertFalse(fa._needs_exact_coord_fusion(fused_2gid_ds["antenas"]))
        by_gid_2 = {a["gid"]: a for a in fused_2gid_ds["antenas"]}
        self.assertEqual(by_gid_2["2850001"]["bandas"], ["800 MHz", "900 MHz"])
        self.assertEqual(by_gid_2["2850001"]["dir"], "CL ALCALA 100 (MACRO)")
        self.assertNotIn("mergedGids", by_gid_2["2850001"])
        self.assertEqual(by_gid_2["2850002"]["bandas"], ["2600 MHz", "3500 MHz"])
        self.assertEqual(by_gid_2["2850002"]["dir"], "CL ALCALA 100 (CARTEL 5G)")
        self.assertNotIn("mergedGids", by_gid_2["2850002"])

        # Si más adelante el Cartel 5G añade una 3.ª banda (deja de ser Cartel 5G) y la otra sigue sin N78,
        # se re-fusionan automáticamente
        html_2_refuse = {
            "2850001": html_2["2850001"],
            "2850002": """<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M3</td><td>2620.00 - 2640.00</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M4</td><td>3460.00 - 3600.00</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>M5</td><td>2155.00 - 2170.00</td></tr>
            </table></body></html>""",
        }
        enricher_2_refuse = fa.BandEnricher(
            delay_seconds=0.0,
            workers=1,
            rescan_since="2099-01-01T00:00:00Z",
            record_novedades=False,
            fetch_fn=lambda g: html_2_refuse[g],
            sleep_fn=lambda _: None,
        )
        enricher_2_refuse.enrich_dataset(fused_2gid_ds)
        self.assertEqual(fused_2gid_ds["total"], 1)
        self.assertEqual(fused_2gid_ds["crawlStats"]["exactCoordFusedDuplicates"], 1)
        self.assertEqual(
            fused_2gid_ds["antenas"][0]["mergedGids"], ["2850001", "2850002"]
        )

        # 2) Caso 3 GIDs previamente fusionados: 1 Cartel 5G (N78+B3) + 2 legacy sin N78 (B20 y G9)
        #    Debe separar el Cartel 5G y re-fusionar limpiamente los 2 GIDs legacy entre sí
        fused_3gid_ds: dict[str, Any] = {
            "updatedAt": "2026-12-01T10:00:00Z",
            "total": 1,
            "crawlStats": {"exactCoordFusedDuplicates": 2, "bandsPopulatedCount": 1},
            "operators": {},
            "provinces": [],
            "antenas": [
                {
                    "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2860001",
                    "gid": "2860001",
                    "op": "movistar",
                    "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                    "lat": 40.425000,
                    "lon": -3.695000,
                    "dir": "CL GOYA 50",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "mergedGids": ["2860001", "2860002", "2860003"],
                    "bandas": ["800 MHz", "900 MHz", "1800 MHz", "3500 MHz"],
                    "frecuencias": [
                        "852.00 - 862.00",
                        "935.10 - 949.90",
                        "1805.10 - 1825.10",
                        "3460.00 - 3600.00",
                    ],
                    "concesiones": [
                        {"ref": "T1", "freq": "852.00 - 862.00"},
                        {"ref": "T2", "freq": "1805.10 - 1825.10"},
                        {"ref": "T3", "freq": "3460.00 - 3600.00"},
                        {"ref": "T4", "freq": "935.10 - 949.90"},
                    ],
                    "bandsScannedAt": "2026-12-01T08:00:00Z",
                }
            ],
        }
        raw_lookup_3 = {
            ("movistar", "2860001"): {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2860001",
                "gid": "2860001",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.425000,
                "lon": -3.695000,
                "dir": "CL GOYA 50 (LEG1)",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            ("movistar", "2860002"): {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2860002",
                "gid": "2860002",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.425000,
                "lon": -3.695000,
                "dir": "CL GOYA 50 (CARTEL 5G)",
                "mun": "MADRID",
                "prov": "MADRID",
            },
            ("movistar", "2860003"): {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2860003",
                "gid": "2860003",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.425000,
                "lon": -3.695000,
                "dir": "CL GOYA 50 (LEG2)",
                "mun": "MADRID",
                "prov": "MADRID",
            },
        }
        html_3 = {
            "2860001": """<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>T1</td><td>852.00 - 862.00</td></tr>
            </table></body></html>""",
            "2860002": """<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>T2</td><td>1805.10 - 1825.10</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>T3</td><td>3460.00 - 3600.00</td></tr>
            </table></body></html>""",
            "2860003": """<html><body><h2>CARACTERISTICAS TECNICAS</h2><table>
                <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>T4</td><td>935.10 - 949.90</td></tr>
            </table></body></html>""",
        }
        enricher_3 = fa.BandEnricher(
            delay_seconds=0.0,
            workers=1,
            rescan_since="2026-12-01T09:00:00Z",
            raw_records_by_op_gid=raw_lookup_3,
            record_novedades=True,
            fetch_fn=lambda g: html_3[g],
            sleep_fn=lambda _: None,
        )
        enricher_3.enrich_dataset(fused_3gid_ds)
        self.assertEqual(fused_3gid_ds["total"], 2)
        self.assertEqual(fused_3gid_ds["crawlStats"]["exactCoordFusedDuplicates"], 1)
        self.assertEqual(fused_3gid_ds["crawlStats"]["bandsPopulatedCount"], 2)
        self.assertEqual(fused_3gid_ds["operators"]["movistar"]["count"], 2)
        self.assertEqual(enricher_3.discovered_eliminaciones, [])
        self.assertEqual(enricher_3.discovered_novedades, [])
        self.assertFalse(fa._needs_exact_coord_fusion(fused_3gid_ds["antenas"]))
        by_gid_3 = {a["gid"]: a for a in fused_3gid_ds["antenas"]}
        self.assertIn("2860002", by_gid_3)
        self.assertNotIn("mergedGids", by_gid_3["2860002"])
        self.assertEqual(by_gid_3["2860002"]["bandas"], ["1800 MHz", "3500 MHz"])
        self.assertEqual(by_gid_3["2860002"]["dir"], "CL GOYA 50 (CARTEL 5G)")
        self.assertIn("2860001", by_gid_3)
        self.assertEqual(by_gid_3["2860001"]["mergedGids"], ["2860001", "2860003"])
        self.assertEqual(by_gid_3["2860001"]["bandas"], ["800 MHz", "900 MHz"])

    def test_live_scan_status_preserves_census_counts_during_frecuencias_phase(
        self,
    ) -> None:
        class _FakeResp:
            def __init__(self, payload: bytes) -> None:
                self._payload = payload

            def read(self) -> bytes:
                return self._payload

            def __enter__(self) -> "_FakeResp":
                return self

            def __exit__(self, *args: object) -> None:
                return None

        def _fake_urlopen(req: object, timeout: float = 30.0) -> _FakeResp:
            url = req.full_url if hasattr(req, "full_url") else str(req)
            if "infoantenasGeoJSON" in url:
                # Dos registros Vodafone equivalentes (144693 y 0144693) que se fusionan en 1 antena canónica
                fc = {
                    "type": "FeatureCollection",
                    "features": [
                        {
                            "type": "Feature",
                            "geometry": {
                                "type": "Point",
                                "coordinates": [-3.642914, 40.434322],
                            },
                            "properties": {
                                "Gis_ID": "144693",
                                "Operador": "VODAFONE ESPAÑA, S.A.U. - 144693",
                                "Direccion": "CL ALCALA, 100. MADRID, MADRID",
                            },
                        },
                        {
                            "type": "Feature",
                            "geometry": {
                                "type": "Point",
                                "coordinates": [-3.642914, 40.434322],
                            },
                            "properties": {
                                "Gis_ID": "0144693",
                                "Operador": "VODAFONE ESPAÑA, S.A.U. - 0144693",
                                "Direccion": "CL ALCALA, 100. MADRID, MADRID",
                            },
                        },
                    ],
                }
                return _FakeResp(json.dumps(fc).encode("utf-8"))
            html = """
                <h2>CARACTERISTICAS TÉCNICAS</h2>
                <table>
                    <tr><td>Operador</td><td>Referencia</td><td>Banda Asignada (MHz)</td></tr>
                    <tr><td>VODAFONE ESPAÑA, S.A.U.</td><td>M M -2200490</td><td>935.10 - 949.90</td></tr>
                </table>
            """
            return _FakeResp(html.encode("iso-8859-1"))

        orig_write_status = fa.write_scan_status_file

        # 1) Parte 1/2 (censo + frecuencias): no debe resetear a 0 ni quedarse en conteo pre-fusión (2)
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            ant_path = tmp / "antenas.json"
            status_path = tmp / "scan-status.json"
            recorded_part1: list[dict[str, object]] = []

            def _capture_status(payload: dict[str, object], path: Path) -> None:
                recorded_part1.append(dict(payload))
                orig_write_status(payload, path)

            with (
                mock.patch("urllib.request.urlopen", side_effect=_fake_urlopen),
                mock.patch("time.sleep", return_value=None),
                mock.patch.object(fa, "write_scan_status_file", side_effect=_capture_status),
            ):
                rc = fa.main(
                    [
                        "--region",
                        "sample",
                        "--output",
                        str(ant_path),
                        "--delay",
                        "0.0",
                        "--workers",
                        "1",
                        "--fetch-bands",
                        "--scan-id",
                        "live-census-keep-1",
                        "--scan-part",
                        "1/2",
                        "--skip-novedades",
                        "--skip-unico-sync",
                        "--skip-redes-muy-rurales-sync",
                        "--status-output",
                        str(status_path),
                    ]
                )
            self.assertEqual(rc, 0)
            ant_doc = json.loads(ant_path.read_text(encoding="utf-8"))
            expected_boxes = ant_doc["crawlStats"]["gridBoxesVisited"]
            self.assertGreaterEqual(expected_boxes, 1)
            self.assertEqual(ant_doc["total"], 1)

            running_freq_p1 = [
                p
                for p in recorded_part1
                if p.get("state") == "running" and p.get("phase") == "frecuencias"
            ]
            self.assertGreaterEqual(len(running_freq_p1), 1)
            for p in running_freq_p1:
                self.assertEqual(p["censusBoxesVisited"], expected_boxes)
                self.assertEqual(p["discoveredAntennas"], 1)
            self.assertEqual(recorded_part1[-1]["state"], "completed")
            self.assertEqual(recorded_part1[-1]["censusBoxesVisited"], expected_boxes)
            self.assertEqual(recorded_part1[-1]["discoveredAntennas"], 1)

            # 2a) Parte 2/2 (--enrich-bands-only) leyendo gridBoxesVisited de crawlStats
            p2a_ant = tmp / "p2a_antenas.json"
            p2a_status = tmp / "p2a_status.json"
            seed_ds = {
                "schemaVersion": fa.ANTENAS_SCHEMA_VERSION,
                "updatedAt": "2026-12-07T23:00:00Z",
                "total": 1,
                "crawlStats": {"gridBoxesVisited": 196},
                "operators": {"vodafone": {"count": 1}},
                "antenas": [
                    {
                        "id": "VODAFONE ESPAÑA, S.A.U. - 144693",
                        "gid": "144693",
                        "op": "vodafone",
                        "opRaw": "VODAFONE ESPAÑA, S.A.U.",
                        "lat": 40.434322,
                        "lon": -3.642914,
                        "dir": "CL ALCALA, 100. MADRID, MADRID",
                        "mun": "MADRID",
                        "prov": "MADRID",
                    }
                ],
            }
            p2a_ant.write_text(json.dumps(seed_ds), encoding="utf-8")
            recorded_p2a: list[dict[str, object]] = []

            def _capture_p2a(payload: dict[str, object], path: Path) -> None:
                recorded_p2a.append(dict(payload))
                orig_write_status(payload, path)

            with (
                mock.patch("urllib.request.urlopen", side_effect=_fake_urlopen),
                mock.patch("time.sleep", return_value=None),
                mock.patch.object(fa, "write_scan_status_file", side_effect=_capture_p2a),
            ):
                rc2a = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(p2a_ant),
                        "--output",
                        str(p2a_ant),
                        "--delay",
                        "0.0",
                        "--workers",
                        "1",
                        "--scan-id",
                        "live-census-keep-2a",
                        "--scan-part",
                        "2/2",
                        "--skip-novedades",
                        "--skip-unico-sync",
                        "--skip-redes-muy-rurales-sync",
                        "--status-output",
                        str(p2a_status),
                    ]
                )
            self.assertEqual(rc2a, 0)
            p2a_out_doc = json.loads(p2a_ant.read_text(encoding="utf-8"))
            self.assertEqual(p2a_out_doc["crawlStats"]["bandRequestsCount"], 1)
            running_freq_p2a = [
                p
                for p in recorded_p2a
                if p.get("state") == "running" and p.get("phase") == "frecuencias"
            ]
            self.assertGreaterEqual(len(running_freq_p2a), 2)
            for p in running_freq_p2a:
                self.assertEqual(p["censusBoxesVisited"], 196)
                self.assertEqual(p["discoveredAntennas"], 1)
            self.assertEqual(recorded_p2a[-1]["state"], "completed")
            self.assertEqual(recorded_p2a[-1]["censusBoxesVisited"], 196)
            self.assertEqual(recorded_p2a[-1]["discoveredAntennas"], 1)

            # 2b) Parte 2/2 (--enrich-bands-only) con respaldo en scan-status.json restaurado si falta gridBoxesVisited
            p2b_ant = tmp / "p2b_antenas.json"
            p2b_status = tmp / "p2b_status.json"
            seed_ds_no_boxes = dict(seed_ds)
            seed_ds_no_boxes["crawlStats"] = {}
            p2b_ant.write_text(json.dumps(seed_ds_no_boxes), encoding="utf-8")
            p2b_status.write_text(
                json.dumps(
                    {
                        "schemaVersion": 2,
                        "state": "handoff",
                        "scanId": "live-census-keep-2b",
                        "censusBoxesVisited": 196,
                        "discoveredAntennas": 1,
                    }
                ),
                encoding="utf-8",
            )
            recorded_p2b: list[dict[str, object]] = []

            def _capture_p2b(payload: dict[str, object], path: Path) -> None:
                recorded_p2b.append(dict(payload))
                orig_write_status(payload, path)

            with (
                mock.patch("urllib.request.urlopen", side_effect=_fake_urlopen),
                mock.patch("time.sleep", return_value=None),
                mock.patch.object(fa, "write_scan_status_file", side_effect=_capture_p2b),
            ):
                rc2b = fa.main(
                    [
                        "--enrich-bands-only",
                        "--input",
                        str(p2b_ant),
                        "--output",
                        str(p2b_ant),
                        "--delay",
                        "0.0",
                        "--workers",
                        "1",
                        "--scan-id",
                        "live-census-keep-2b",
                        "--scan-part",
                        "2/2",
                        "--skip-novedades",
                        "--skip-unico-sync",
                        "--skip-redes-muy-rurales-sync",
                        "--status-output",
                        str(p2b_status),
                    ]
                )
            self.assertEqual(rc2b, 0)
            p2b_out_doc = json.loads(p2b_ant.read_text(encoding="utf-8"))
            self.assertEqual(p2b_out_doc["crawlStats"]["bandRequestsCount"], 1)
            running_freq_p2b = [
                p
                for p in recorded_p2b
                if p.get("state") == "running" and p.get("phase") == "frecuencias"
            ]
            self.assertGreaterEqual(len(running_freq_p2b), 2)
            for p in running_freq_p2b:
                self.assertEqual(p["censusBoxesVisited"], 196)
                self.assertEqual(p["discoveredAntennas"], 1)
            self.assertEqual(recorded_p2b[-1]["state"], "completed")
            self.assertEqual(recorded_p2b[-1]["censusBoxesVisited"], 196)
            self.assertEqual(recorded_p2b[-1]["discoveredAntennas"], 1)

    def test_b1_narrowing_1900_1920_cartel_rejection_and_micro_same_op_fusion(
        self,
    ) -> None:
        # 1) Rango 1900-1920 MHz separado de B1 (1920-2170 MHz) y rangos que cruzan fronteras
        self.assertEqual(fa._RF_BIT_HAS_UNRECOGNIZED_1900, 1 << 15)
        self.assertEqual(
            fa._RF_BIT_HAS_ANY_UNKNOWN_BAND,
            fa._RF_BIT_HAS_UNKNOWN_BAND | fa._RF_BIT_HAS_UNRECOGNIZED_1900,
        )
        self.assertEqual(fa._RF_BAND_RAW_BITS_MASK, 0xC7FF)

        for lo, hi in (
            (1900.0, 1905.0),
            (1910.0, 1915.0),
            (1915.0, 1920.0),
            (1919.6, 1920.0),
            (1900.0, 1920.0),
        ):
            with self.subTest(range_1900=(lo, hi)):
                self.assertEqual(
                    fa._classify_rf_numeric_range_bits(lo, hi, has_range_end=True),
                    fa._RF_BIT_HAS_UNRECOGNIZED_1900,
                )
                self.assertEqual(fa.classify_frequency_band(lo, hi), "1900 MHz")

        for lo, hi in (
            (1920.0, 1920.0),
            (1920.0, 1935.0),
            (1920.0, 1980.0),
            (2110.0, 2170.0),
            (2155.0, 2170.0),
        ):
            with self.subTest(range_b1=(lo, hi)):
                self.assertEqual(
                    fa._classify_rf_numeric_range_bits(lo, hi, has_range_end=(lo != hi)),
                    fa._RF_BIT_B1,
                )
                self.assertEqual(fa.classify_frequency_band(lo, hi), "2100 MHz")

        for lo, hi, expected_label in (
            (1915.0, 1925.0, "1915-1925 MHz"),
            (1895.0, 1905.0, "1895-1905 MHz"),
            (1899.6, 1900.2, "1899-1901 MHz"),
            (1919.6, 1920.4, "1919-1921 MHz"),
        ):
            with self.subTest(straddle=(lo, hi)):
                self.assertEqual(
                    fa._classify_rf_numeric_range_bits(lo, hi, has_range_end=True),
                    fa._RF_BIT_HAS_UNKNOWN_BAND,
                )
                label = fa.classify_frequency_band(lo, hi)
                self.assertEqual(label, expected_label)
                # Hidratar de vuelta como etiqueta comercial nunca inyecta B1 ni 1900-1920
                self.assertEqual(
                    fa._classify_rf_commercial_band_label_bits(label, False, False),
                    fa._RF_BIT_HAS_UNKNOWN_BAND,
                )

        # Puntos degenerados lo == hi en la frontera 1899.5..1920.0 y paridad exacta con validate_dataset
        from scripts import validate_dataset as vd

        for point_mhz, expected_label, expected_bits in (
            (1899.5, "1899 MHz", fa._RF_BIT_HAS_UNKNOWN_BAND),
            (1899.6, "1899 MHz", fa._RF_BIT_HAS_UNKNOWN_BAND),
            (1899.9, "1899 MHz", fa._RF_BIT_HAS_UNKNOWN_BAND),
            (1900.0, "1900 MHz", fa._RF_BIT_HAS_UNRECOGNIZED_1900),
            (1919.9, "1900 MHz", fa._RF_BIT_HAS_UNRECOGNIZED_1900),
            (1920.0, "2100 MHz", fa._RF_BIT_B1),
        ):
            with self.subTest(point_mhz=point_mhz):
                label_fa = fa.classify_frequency_band(point_mhz, point_mhz)
                label_vd = vd.classify_frequency_band(point_mhz, point_mhz)
                self.assertEqual(label_fa, expected_label)
                self.assertEqual(label_vd, label_fa)
                self.assertEqual(
                    fa._classify_rf_numeric_range_bits(
                        point_mhz, point_mhz, has_range_end=False
                    ),
                    expected_bits,
                )
                self.assertEqual(
                    fa._classify_rf_commercial_band_label_bits(label_fa, False, False),
                    expected_bits,
                )

        # Etiquetas comerciales directas y GHz
        self.assertEqual(
            fa._classify_rf_commercial_band_label_bits("1900 MHz", False, False),
            fa._RF_BIT_HAS_UNRECOGNIZED_1900,
        )
        self.assertEqual(
            fa._classify_rf_commercial_band_label_bits("1919.9 MHz", False, False),
            fa._RF_BIT_HAS_UNRECOGNIZED_1900,
        )
        self.assertEqual(
            fa._classify_rf_commercial_band_label_bits("1920 MHz", False, False),
            fa._RF_BIT_B1,
        )
        self.assertEqual(
            fa._classify_rf_commercial_band_label_bits("1910-1915 MHz", False, False),
            fa._RF_BIT_HAS_UNRECOGNIZED_1900,
        )
        self.assertEqual(
            fa._classify_rf_frequency_range_bits("1.905 - 1.915 GHz"),
            fa._RF_BIT_HAS_UNRECOGNIZED_1900,
        )

        # 2) Cartel 5G rechaza cualquier presencia de 1900-1920 MHz
        self.assertFalse(
            fa._is_cartel_5g_band_mask(
                fa._RF_BIT_N78 | fa._RF_BIT_B3 | fa._RF_BIT_HAS_UNRECOGNIZED_1900
            )
        )
        self.assertFalse(
            fa._entries_are_cartel_5g(
                [
                    {"minMhz": 1805.1, "maxMhz": 1825.1, "banda": "1800 MHz"},
                    {"minMhz": 1910.0, "maxMhz": 1915.0, "banda": "1900 MHz"},
                    {"minMhz": 3460.0, "maxMhz": 3600.0, "banda": "3500 MHz"},
                ]
            )
        )
        self.assertFalse(
            fa._record_own_rf_is_cartel_5g(
                {
                    "op": "movistar",
                    "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                    "concesiones": [
                        {"ref": "C1", "freq": "1805.10 - 1825.10"},
                        {"ref": "C2", "freq": "1910.00 - 1915.00"},
                        {"ref": "C3", "freq": "3460.00 - 3600.00"},
                    ],
                }
            )
        )

        # 3) La fusión de misma operadora NO bloquea Micros (se fusionan primero y se clasifican después)
        exact_records = [
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2890001",
                "gid": "2890001",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.416800,
                "lon": -3.703800,
                "dir": "CL TEST MICRO 1",
                "mun": "MADRID",
                "prov": "MADRID",
                "concesiones": [{"ref": "M-B3", "freq": "1805.10 - 1825.10"}],
            },
            {
                "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - 2890002",
                "gid": "2890002",
                "op": "movistar",
                "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
                "lat": 40.416800,
                "lon": -3.703800,
                "dir": "CL TEST MICRO 1",
                "mun": "MADRID",
                "prov": "MADRID",
                "concesiones": [{"ref": "M-B20", "freq": "852.00 - 862.00"}],
            },
        ]
        fused_exact, fused_exact_count = fa.fuse_same_operator_exact_coords(exact_records)
        self.assertEqual(fused_exact_count, 1)
        self.assertEqual(len(fused_exact), 1)
        self.assertEqual(fused_exact[0]["mergedGids"], ["2890001", "2890002"])

        nearby_records = [
            {
                "id": "ORANGE ESPAGNE, S.A.U. - OR90001",
                "gid": "OR90001",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.420000,
                "lon": -3.700000,
                "dir": "CL TEST NEARBY 1",
                "mun": "MADRID",
                "prov": "MADRID",
                "concesiones": [
                    {"ref": "O-B3", "freq": "1825.10 - 1845.10"},
                    {"ref": "O-N78", "freq": "3600.00 - 3710.00"},
                ],
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - OR90002",
                "gid": "OR90002",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.420050,  # ~5.5 m (< 18 m)
                "lon": -3.700000,
                "dir": "CL TEST NEARBY 1",
                "mun": "MADRID",
                "prov": "MADRID",
                "concesiones": [{"ref": "O-B20", "freq": "832.00 - 842.00"}],
            },
        ]
        fused_nearby, fused_nearby_count = fa.fuse_same_operator_nearby(nearby_records)
        self.assertEqual(fused_nearby_count, 1)
        self.assertEqual(len(fused_nearby), 1)
        self.assertEqual(fused_nearby[0]["mergedGids"], ["OR90001", "OR90002"])

    def test_ghz_frequency_scaling_in_summary_and_html_parsers(self) -> None:
        # 1) summarize_frequency_ranges escala sub-6 GHz y 26 GHz preservando el sufijo ' GHz'
        #    solo cuando la cadena declara unidad GHz y hi < 1000 (dejando unitless intacto).
        summary_cases = [
            ("1.905 - 1.915 GHz", ["1900 MHz"], ["1.905 - 1.915 GHz"]),
            ("1.905 - 1.915 ghz", ["1900 MHz"], ["1.905 - 1.915 GHz"]),
            ("1.92 - 1.98 GHz", ["2100 MHz"], ["1.92 - 1.98 GHz"]),
            ("1.805 - 1.825 GHz", ["1800 MHz"], ["1.805 - 1.825 GHz"]),
            ("3.50 - 3.60 GHz", ["3500 MHz"], ["3.50 - 3.60 GHz"]),
            ("25.70 - 26.70 GHz", ["26 GHz"], ["25.70 - 26.70 GHz"]),
            ("25.70 - 26.70", ["26 GHz"], ["25.70 - 26.70"]),
            ("1.905 - 1.915 MHz", ["2 MHz"], ["1.905 - 1.915"]),
            ("1000.00 - 1100.00 GHz", ["1050 MHz"], ["1000.00 - 1100.00"]),
            ("1.915 - 1.925 GHz", ["1915-1925 MHz"], ["1.915 - 1.925 GHz"]),
        ]
        for raw_range, exp_bandas, exp_freqs in summary_cases:
            with self.subTest(raw_range=raw_range):
                bandas, freqs = fa.summarize_frequency_ranges([raw_range])
                self.assertEqual(bandas, exp_bandas)
                self.assertEqual(freqs, exp_freqs)

        # Rango combinado ordenado comercialmente (1800 -> 3500 -> 26 GHz)
        combo_bandas, combo_freqs = fa.summarize_frequency_ranges(
            ["25.70 - 26.70 GHz", "3.50 - 3.60 GHz", "1.805 - 1.825 GHz"]
        )
        self.assertEqual(combo_bandas, ["1800 MHz", "3500 MHz", "26 GHz"])
        self.assertEqual(
            combo_freqs,
            ["1.805 - 1.825 GHz", "3.50 - 3.60 GHz", "25.70 - 26.70 GHz"],
        )
        # Mismo rango numérico en GHz y MHz en la misma estación: cero colisión en frecuencias
        mixed_bandas, mixed_freqs = fa.summarize_frequency_ranges(
            ["1.905 - 1.915 GHz", "1.905 - 1.915 MHz"]
        )
        self.assertEqual(mixed_bandas, ["2 MHz", "1900 MHz"])
        self.assertEqual(mixed_freqs, ["1.905 - 1.915", "1.905 - 1.915 GHz"])
        self.assertEqual(fa.classify_frequency_band(25700.0, 26700.0), "26 GHz")

        # _norm_freq_str preserva ' GHz' de forma canónica y distingue MHz vs GHz
        self.assertEqual(fa._norm_freq_str("1.905 - 1.915 ghz"), "1.905 - 1.915 GHz")
        self.assertEqual(fa._norm_freq_str("1.905 - 1.915 MHz"), "1.905 - 1.915")
        self.assertEqual(fa._norm_freq_str("25.70 - 26.70"), "25.70 - 26.70")
        self.assertEqual(fa._norm_freq_str("25.70 - 26.70 GHz"), "25.70 - 26.70 GHz")

        # _entries_have_n78 reconoce rangos N78 en GHz incluso sin clave 'banda'
        self.assertTrue(
            fa._entries_have_n78(
                [
                    {
                        "minMhz": 3.5,
                        "maxMhz": 3.6,
                        "frecuenciaDeclarada": "3.50 - 3.60 GHz",
                        "frecuencia": "3.50 - 3.60 GHz",
                    }
                ]
            )
        )

        # 2) HTML fast-path y fallback parser: Cartel 5G en GHz (N78 + B3) + 1900 MHz + 26 GHz
        fast_cartel_html = """<html><body><h2>CARACTERISTICAS TÉCNICAS</h2><table>
        <tr><th>Operador</th><th>Referencia</th><th>Banda asignada</th></tr>
        <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>MM-2500001</td><td>1.805 - 1.825 GHz</td></tr>
        <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>MM-2500002</td><td>3.50 - 3.60 GHz</td></tr>
        </table></body></html>"""

        fast_inspected = fa._fast_inspect_detalle_estacion_html(fast_cartel_html)
        self.assertIsNotNone(fast_inspected)
        assert fast_inspected is not None
        fast_entries, has_nonempty = fast_inspected
        self.assertTrue(has_nonempty)
        self.assertEqual([e["banda"] for e in fast_entries], ["1800 MHz", "3500 MHz"])
        self.assertEqual(
            [e["frecuencia"] for e in fast_entries],
            ["1.805 - 1.825 GHz", "3.50 - 3.60 GHz"],
        )
        self.assertTrue(fa._entries_are_cartel_5g(fast_entries))

        inspected_entries, status = fa.inspect_detalle_estacion_html(fast_cartel_html)
        self.assertEqual(status, "ok")
        self.assertEqual(inspected_entries, fast_entries)
        parsed_entries = fa.parse_detalle_estacion_html(fast_cartel_html)
        self.assertEqual(parsed_entries, fast_entries)

        # Forzar ruta fallback (_DetalleEstacionHTMLParser) usando tabla anidada que _fast_inspect delega
        fallback_cartel_html = """<html><body><h2>CARACTERISTICAS TÉCNICAS</h2>
        <table><tr><td>
          <table>
            <tr><th>Operador</th><th>Referencia</th><th>Banda asignada</th></tr>
            <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>MM-2500001</td><td>1.805 - 1.825 GHz</td></tr>
            <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>MM-2500002</td><td>3.50 - 3.60 GHz</td></tr>
          </table>
        </td></tr></table></body></html>"""
        self.assertIsNone(fa._fast_inspect_detalle_estacion_html(fallback_cartel_html))
        fb_inspected, fb_status = fa.inspect_detalle_estacion_html(fallback_cartel_html)
        self.assertEqual(fb_status, "ok")
        self.assertEqual([e["banda"] for e in fb_inspected], ["1800 MHz", "3500 MHz"])
        self.assertEqual(
            [e["frecuencia"] for e in fb_inspected],
            ["1.805 - 1.825 GHz", "3.50 - 3.60 GHz"],
        )
        self.assertTrue(fa._entries_are_cartel_5g(fb_inspected))
        fb_parsed = fa.parse_detalle_estacion_html(fallback_cartel_html)
        self.assertEqual([e["banda"] for e in fb_parsed], ["1800 MHz", "3500 MHz"])
        self.assertEqual(
            [e["frecuencia"] for e in fb_parsed],
            ["1.805 - 1.825 GHz", "3.50 - 3.60 GHz"],
        )
        self.assertTrue(fa._entries_are_cartel_5g(fb_parsed))

        # 1.905 - 1.915 GHz -> "1900 MHz" y 25.70 - 26.70 GHz / unitless 25.70 - 26.70 -> "26 GHz"
        ghz_1900_html = """<html><body><h2>CARACTERISTICAS TÉCNICAS</h2><table>
        <tr><th>Operador</th><th>Referencia</th><th>Banda asignada</th></tr>
        <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>OR-1900001</td><td>1.905 - 1.915 GHz</td></tr>
        <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>OR-2600001</td><td>25.70 - 26.70 GHz</td></tr>
        <tr><td>ORANGE ESPAGNE, S.A.U.</td><td>OR-2600002</td><td>25.70 - 26.70</td></tr>
        </table></body></html>"""
        entries_1900 = fa.parse_detalle_estacion_html(ghz_1900_html)
        self.assertEqual(
            [e["banda"] for e in entries_1900], ["1900 MHz", "26 GHz", "26 GHz"]
        )
        self.assertEqual(
            [e["frecuencia"] for e in entries_1900],
            ["1.905 - 1.915 GHz", "25.70 - 26.70 GHz", "25.70 - 26.70"],
        )

        # Fallback parser con 1.905 - 1.915 GHz + N78 + B3 -> NO es Cartel 5G
        fallback_1900_html = """<html><body><h2>CARACTERISTICAS TÉCNICAS</h2>
        <table><tr><td>
          <table>
            <tr><th>Operador</th><th>Referencia</th><th>Banda asignada</th></tr>
            <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>MM-1</td><td>1.805 - 1.825 GHz</td></tr>
            <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>MM-2</td><td>1.905 - 1.915 GHz</td></tr>
            <tr><td>TELEFONICA MOVILES ESPAÑA, S.A.U.</td><td>MM-3</td><td>3.50 - 3.60 GHz</td></tr>
          </table>
        </td></tr></table></body></html>"""
        self.assertIsNone(fa._fast_inspect_detalle_estacion_html(fallback_1900_html))
        fb_1900 = fa.parse_detalle_estacion_html(fallback_1900_html)
        self.assertEqual(
            [e["banda"] for e in fb_1900], ["1800 MHz", "1900 MHz", "3500 MHz"]
        )
        self.assertEqual(
            [e["frecuencia"] for e in fb_1900],
            ["1.805 - 1.825 GHz", "1.905 - 1.915 GHz", "3.50 - 3.60 GHz"],
        )
        self.assertFalse(fa._entries_are_cartel_5g(fb_1900))

    def test_ghz_hydrate_micro_cartel5g_and_exact_coord_fusion_separation(self) -> None:
        # Reproducer 1 (REAL_BUG-R2-1):
        # 1) Todas las frecuencias Micro sub-6 GHz preservan su máscara RF exacta (cero deriva
        #    BIT_HAS_UNKNOWN_BAND) e `is_micro_antenna == True` tras `hydrate_dataset_records`.
        micro_ghz_cases = [
            ("OR1900", ["1.905 - 1.915 GHz"], ["1900 MHz"], ["1.905 - 1.915 GHz"]),
            ("ORB1", ["1.92 - 1.98 GHz"], ["2100 MHz"], ["1.92 - 1.98 GHz"]),
            ("ORB3", ["1.805 - 1.825 GHz"], ["1800 MHz"], ["1.805 - 1.825 GHz"]),
            ("ORN78", ["3.50 - 3.60 GHz"], ["3500 MHz"], ["3.50 - 3.60 GHz"]),
            ("ORB7", ["2.62 - 2.64 GHz"], ["2600 MHz"], ["2.62 - 2.64 GHz"]),
            (
                "ORMICROCOMBO",
                ["0.925 - 0.935 GHz", "1.805 - 1.825 GHz", "1.92 - 1.98 GHz"],
                ["900 MHz", "1800 MHz", "2100 MHz"],
                ["0.925 - 0.935 GHz", "1.805 - 1.825 GHz", "1.92 - 1.98 GHz"],
            ),
        ]
        for gid, raw_freqs, exp_bandas, exp_freqs in micro_ghz_cases:
            with self.subTest(gid=gid, raw_freqs=raw_freqs):
                rec = {
                    "id": f"ORANGE ESPAGNE, S.A.U. - {gid}",
                    "gid": gid,
                    "op": "orange",
                    "opRaw": "ORANGE ESPAGNE, S.A.U.",
                    "lat": 40.42,
                    "lon": -3.70,
                    "dir": "CL TEST",
                    "mun": "MADRID",
                    "prov": "MADRID",
                    "concesiones": [
                        {"ref": f"OR-{i}", "freq": f} for i, f in enumerate(raw_freqs, 1)
                    ],
                }
                mask_before = bu.compute_antenna_rf_band_mask_raw(rec)
                self.assertEqual(mask_before & bu.BIT_HAS_UNKNOWN_BAND, 0)
                self.assertTrue(bu.is_micro_antenna(rec))

                ds_micro = {"schemaVersion": 2, "antenas": [rec]}
                fa.hydrate_dataset_records(ds_micro)
                hydrated = ds_micro["antenas"][0]
                self.assertEqual(hydrated["bandas"], exp_bandas)
                self.assertEqual(hydrated["frecuencias"], exp_freqs)
                mask_after = bu.compute_antenna_rf_band_mask_raw(hydrated)
                self.assertEqual(mask_after, mask_before)
                self.assertEqual(mask_after & bu.BIT_HAS_UNKNOWN_BAND, 0)
                self.assertTrue(bu.is_micro_antenna(hydrated))

        # 2) Cartel 5G en GHz (1.805-1.825 GHz + 3.50-3.60 GHz) mantiene _record_own_rf_is_cartel_5g == True
        #    tras hydrate_dataset_records y NO se fusiona con una estación Movistar a 0 m.
        s1 = {
            "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - C1",
            "gid": "C1",
            "op": "movistar",
            "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
            "lat": 40.42,
            "lon": -3.70,
            "dir": "CL TEST",
            "mun": "MADRID",
            "prov": "MADRID",
            "concesiones": [
                {"ref": "MM-1", "freq": "1.805 - 1.825 GHz"},
                {"ref": "MM-2", "freq": "3.50 - 3.60 GHz"},
            ],
        }
        s2 = {
            "id": "TELEFONICA MOVILES ESPAÑA, S.A.U. - M1",
            "gid": "M1",
            "op": "movistar",
            "opRaw": "TELEFONICA MOVILES ESPAÑA, S.A.U.",
            "lat": 40.42,
            "lon": -3.70,
            "dir": "CL TEST",
            "mun": "MADRID",
            "prov": "MADRID",
            "concesiones": [{"ref": "MM-3", "freq": "1805.00 - 1825.00"}],
        }
        self.assertTrue(fa._record_own_rf_is_cartel_5g(s1))
        self.assertFalse(bu.is_micro_antenna(s1))

        ds = {"schemaVersion": 2, "antenas": [s1, s2]}
        fa.hydrate_dataset_records(ds)
        self.assertEqual(ds["antenas"][0]["bandas"], ["1800 MHz", "3500 MHz"])
        self.assertEqual(
            ds["antenas"][0]["frecuencias"], ["1.805 - 1.825 GHz", "3.50 - 3.60 GHz"]
        )
        self.assertTrue(fa._record_own_rf_is_cartel_5g(ds["antenas"][0]))
        self.assertFalse(bu.is_micro_antenna(ds["antenas"][0]))

        fused, fused_count = fa.fuse_same_operator_exact_coords(ds["antenas"])
        self.assertEqual(fused_count, 0)
        self.assertEqual(len(fused), 2)
        by_gid = {r["gid"]: r for r in fused}
        self.assertEqual(by_gid["C1"]["bandas"], ["1800 MHz", "3500 MHz"])
        self.assertEqual(
            by_gid["C1"]["frecuencias"], ["1.805 - 1.825 GHz", "3.50 - 3.60 GHz"]
        )
        self.assertTrue(fa._record_own_rf_is_cartel_5g(by_gid["C1"]))
        self.assertNotIn("mergedGids", by_gid["C1"])

        # 3) Fusión misma operadora de dos Micros GHz preserva ' GHz' y cero bandas fantasma ('2 MHz')
        micro_pair = [
            {
                "id": "ORANGE ESPAGNE, S.A.U. - OG1",
                "gid": "OG1",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.425,
                "lon": -3.705,
                "dir": "CL MICRO GHZ",
                "mun": "MADRID",
                "prov": "MADRID",
                "concesiones": [{"ref": "OG-1", "freq": "1.905 - 1.915 GHz"}],
            },
            {
                "id": "ORANGE ESPAGNE, S.A.U. - OG2",
                "gid": "OG2",
                "op": "orange",
                "opRaw": "ORANGE ESPAGNE, S.A.U.",
                "lat": 40.425,
                "lon": -3.705,
                "dir": "CL MICRO GHZ",
                "mun": "MADRID",
                "prov": "MADRID",
                "concesiones": [{"ref": "OG-2", "freq": "1.805 - 1.825 GHz"}],
            },
        ]
        fused_micro, fused_micro_cnt = fa.fuse_same_operator_exact_coords(micro_pair)
        self.assertEqual(fused_micro_cnt, 1)
        self.assertEqual(len(fused_micro), 1)
        self.assertEqual(fused_micro[0]["bandas"], ["1800 MHz", "1900 MHz"])
        self.assertEqual(
            fused_micro[0]["frecuencias"], ["1.805 - 1.825 GHz", "1.905 - 1.915 GHz"]
        )
        self.assertTrue(bu.is_micro_antenna(fused_micro[0]))

    def test_band_enricher_ghz_html_preserves_micro_cartel5g_and_live_patches(self) -> None:
        # Reproducer 2 (REAL_BUG-R2-1):
        # BandEnricher.enrich_dataset sobre HTML en GHz preserva bandas comerciales, sufijo ' GHz',
        # clasificación Micro/Cartel 5G, separación Movistar C1 vs M1 y bandPatches en live-stream.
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
        dataset = fa.build_dataset(raw_records, crawl_stats={"totalRaw": 3})
        # Antes del escaneo, C1 y M1 arrancan fusionadas (0 m, misma op, sin RF aún)
        self.assertEqual(len(dataset["antenas"]), 2)

        with tempfile.TemporaryDirectory() as td:
            live_dir = Path(td) / "live"
            live_writer = fa.LiveDeltaStreamWriter(
                live_dir,
                scan_id="scan-ghz-r2",
                mode="reset",
                record_novedades=False,
                chunk_capacity=50,
                flush_interval_seconds=0.0,
            )
            enricher = fa.BandEnricher(
                delay_seconds=0.0,
                checkpoint_path=Path(td) / "antenas.json",
                checkpoint_every=10,
                fail_fast=True,
                record_novedades=False,
                live_stream=live_writer,
                fetch_fn=lambda gid: html_by_gid[gid],
                sleep_fn=lambda _s: None,
                clock_fn=lambda: 1000.0,
            )
            enricher.enrich_dataset(dataset)

            # Verificar separación estricta de C1 y M1 tras enriquecimiento + refusión
            antenas = dataset["antenas"]
            self.assertEqual(len(antenas), 3)
            by_gid = {r["gid"]: r for r in antenas}
            self.assertEqual(set(by_gid.keys()), {"OR1900", "C1", "M1"})

            or1900 = by_gid["OR1900"]
            self.assertEqual(or1900["bandas"], ["1900 MHz"])
            self.assertEqual(or1900["frecuencias"], ["1.905 - 1.915 GHz"])
            self.assertEqual(
                or1900["concesiones"], [{"ref": "OR-1", "freq": "1.905 - 1.915 GHz"}]
            )
            self.assertTrue(bu.is_micro_antenna(or1900))

            c1 = by_gid["C1"]
            self.assertEqual(c1["bandas"], ["1800 MHz", "3500 MHz"])
            self.assertEqual(
                c1["frecuencias"], ["1.805 - 1.825 GHz", "3.50 - 3.60 GHz"]
            )
            self.assertNotIn("mergedGids", c1)
            self.assertTrue(fa._record_own_rf_is_cartel_5g(c1))
            self.assertFalse(bu.is_micro_antenna(c1))

            m1 = by_gid["M1"]
            self.assertEqual(m1["bandas"], ["1800 MHz"])
            self.assertEqual(m1["frecuencias"], ["1805.00 - 1825.00"])
            self.assertNotIn("mergedGids", m1)
            self.assertFalse(fa._record_own_rf_is_cartel_5g(m1))

            # Verificar que los bandPatches emitidos al live-stream tampoco pierden el escalado GHz
            patches_by_gid: dict[str, dict] = {}
            for p_file in sorted(live_dir.glob("*.json")):
                doc = json.loads(p_file.read_text(encoding="utf-8"))
                for patch in doc.get("bandPatches") or []:
                    patches_by_gid[patch["gid"]] = patch
            self.assertIn("OR1900", patches_by_gid)
            self.assertEqual(patches_by_gid["OR1900"]["bandas"], ["1900 MHz"])
            self.assertEqual(
                patches_by_gid["OR1900"]["frecuencias"], ["1.905 - 1.915 GHz"]
            )
            self.assertIn("C1", patches_by_gid)
            self.assertEqual(patches_by_gid["C1"]["bandas"], ["1800 MHz", "3500 MHz"])
            self.assertEqual(
                patches_by_gid["C1"]["frecuencias"],
                ["1.805 - 1.825 GHz", "3.50 - 3.60 GHz"],
            )


if __name__ == "__main__":
    unittest.main()
