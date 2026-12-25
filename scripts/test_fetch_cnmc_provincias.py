#!/usr/bin/env python3
"""Pruebas unitarias para el generador CNMC Datos Provinciales (scripts/fetch_cnmc_provincias.py)."""

from __future__ import annotations

import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_cnmc_provincias as prov


class TestFetchCnmcProvincias(unittest.TestCase):
    def test_two_step_discovery_selects_published_package_and_active_datastore(self) -> None:
        calls: list[str] = []

        def fake_fetch(url: str) -> dict:
            calls.append(url)
            if "package_search" in url:
                return {
                    "success": True,
                    "result": {
                        "count": 1,
                        "results": [
                            {
                                "name": "ds_24375_1",
                                "title": "Telecomunicaciones Geográfico",
                                "version": "11.0",
                                "metadata_modified": "2026-09-10T08:00:00",
                                "extras": [
                                    {"key": "estado", "value": "publicado"},
                                    {"key": "idTipoDataSetBD", "value": "199"},
                                    {"key": "periodo", "value": "2007 - 2025"},
                                    {"key": "modified", "value": "2026-09-10"},
                                    {"key": "frecuenciaActualizacion", "value": "Anual"},
                                ],
                                "resources": [
                                    {
                                        "id": "active-prov-uuid",
                                        "format": "CSV",
                                        "datastore_active": True,
                                    }
                                ],
                            }
                        ],
                    },
                }
            raise AssertionError(f"URL inesperada: {url}")

        meta = prov.resolve_cnmc_provincias_resource(fetch_json=fake_fetch)
        self.assertEqual(len(calls), 1)
        self.assertIn("idTipoDataSetBD%3A199", calls[0])
        self.assertEqual(meta["resourceId"], "active-prov-uuid")
        self.assertEqual(meta["periodo"], "2007 - 2025")

    def test_datastore_pagination_and_dictionary_encoding(self) -> None:
        calls: list[str] = []

        def fake_fetch(url: str) -> dict:
            calls.append(url)
            if "offset=0" in url:
                return {
                    "success": True,
                    "result": {
                        "total": 4,
                        "records": [
                            {
                                "anno": "2025",
                                "provincia": "Madrid",
                                "ccaa": "Madrid, Comunidad de",
                                "servicio": "Estaciones Base",
                                "operador": "N/A",
                                "tecnologia_de_acceso_baf": "N/A",
                                "tecnologia_de_acceso": "N/A",
                                "tipo_de_estaciones_base": "Estaciones base 5G SA",
                                "tipo_de_ba_mayorista": "N/A",
                                "lineas_o_accesos": None,
                                "estaciones_base": 1862.0,
                                "tasa_de_penetracion": None,
                            },
                            {
                                "anno": "2025",
                                "provincia": "Albacete",
                                "ccaa": "Castilla - La Mancha",
                                "servicio": "Banda ancha fija",
                                "operador": "DIGI",
                                "tecnologia_de_acceso_baf": "Líneas banda ancha FTTH",
                                "tecnologia_de_acceso": "N/A",
                                "tipo_de_estaciones_base": "N/A",
                                "tipo_de_ba_mayorista": "N/A",
                                "lineas_o_accesos": 23655.0,
                                "estaciones_base": None,
                                "tasa_de_penetracion": "6,1",
                            },
                        ],
                    },
                }
            if "offset=2" in url:
                return {
                    "success": True,
                    "result": {
                        "total": 4,
                        "records": [
                            {
                                "anno": "2025",
                                "provincia": "Madrid",
                                "ccaa": "Madrid, Comunidad de",
                                "servicio": "Servicios audiovisuales",
                                "operador": "N/A",
                                "tecnologia_de_acceso_baf": "N/A",
                                "tecnologia_de_acceso": "N/A",
                                "tipo_de_estaciones_base": "N/A",
                                "tipo_de_ba_mayorista": "N/A",
                                "lineas_o_accesos": 1231532,
                                "estaciones_base": None,
                                "tasa_de_penetracion": 17.3,
                            },
                            {
                                "anno": "bad",
                                "provincia": "Madrid",
                                "ccaa": "Madrid, Comunidad de",
                                "servicio": "Telefonía fija",
                                "lineas_o_accesos": 10,
                            },
                        ],
                    },
                }
            raise AssertionError(f"URL inesperada: {url}")

        tables, rows, total = prov.fetch_cnmc_provincias_datastore_records(
            "res-prov-1",
            fetch_json=fake_fetch,
            page_limit=2,
        )
        self.assertEqual(len(calls), 2)
        self.assertEqual(total, 4)
        self.assertEqual(len(rows), 3)
        self.assertEqual(tables["p"], ["Albacete", "Madrid"])
        self.assertEqual(tables["eb"], ["Estaciones base 5G SA"])
        self.assertEqual(tables["tb"], ["Líneas banda ancha FTTH"])
        # Row 0: Estaciones Base Madrid 2025 (no pen element)
        self.assertEqual(len(rows[0]), 7)
        self.assertEqual(rows[0][0], 2025)
        self.assertEqual(tables["p"][rows[0][1]], "Madrid")
        self.assertEqual(rows[0][4], -1)
        self.assertEqual(tables["eb"][rows[0][5]], "Estaciones base 5G SA")
        self.assertEqual(rows[0][6], 1862)
        # Row 1: BAF Albacete DIGI FTTH with penetration
        self.assertEqual(len(rows[1]), 8)
        self.assertEqual(tables["o"][rows[1][4]], "DIGI")
        self.assertEqual(tables["tb"][rows[1][5]], "Líneas banda ancha FTTH")
        self.assertEqual(rows[1][6], 23655)
        self.assertEqual(rows[1][7], 6.1)
        # Row 2: TV Madrid
        self.assertEqual(len(rows[2]), 8)
        self.assertEqual(rows[2][4], -1)
        self.assertEqual(rows[2][5], -1)
        self.assertEqual(rows[2][7], 17.3)


if __name__ == "__main__":
    unittest.main()
