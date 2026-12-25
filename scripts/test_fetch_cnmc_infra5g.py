#!/usr/bin/env python3
"""Pruebas unitarias para el generador CNMC Infraestructuras 5G (scripts/fetch_cnmc_infra5g.py)."""

from __future__ import annotations

import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_cnmc_infra5g as infra5g


class TestFetchCnmcInfra5g(unittest.TestCase):
    def test_two_step_discovery_selects_published_package_and_active_datastore(self) -> None:
        calls: list[str] = []

        def fake_fetch(url: str) -> dict:
            calls.append(url)
            if "package_search" in url:
                return {
                    "success": True,
                    "result": {
                        "count": 2,
                        "results": [
                            {
                                "name": "ds_old",
                                "title": "Indicadores trimestrales de red móvil por tecnología",
                                "version": "18.0",
                                "metadata_modified": "2026-09-01T00:00:00",
                                "extras": [
                                    {"key": "estado", "value": "borrador"},
                                    {"key": "idTipoDataSetBD", "value": "285"},
                                ],
                                "resources": [
                                    {"id": "old-res", "format": "CSV", "datastore_active": True}
                                ],
                            },
                            {
                                "name": "ds_24559_1",
                                "title": "Indicadores trimestrales de red móvil por tecnología",
                                "version": "19.0",
                                "metadata_modified": "2026-12-14T10:00:00",
                                "license_title": "CC-BY-SA-4.0",
                                "extras": [
                                    {"key": "estado", "value": "publicado"},
                                    {"key": "idTipoDataSetBD", "value": "285"},
                                    {"key": "periodo", "value": "2022T3 - 2026T3"},
                                    {"key": "modified", "value": "2026-12-14"},
                                    {"key": "frecuenciaActualizacion", "value": "Trimestral"},
                                ],
                                "resources": [
                                    {"id": "xml-res", "format": "XML", "datastore_active": False},
                                    {
                                        "id": "active-infra5g-uuid",
                                        "format": "CSV",
                                        "datastore_active": True,
                                        "url": "https://catalogodatos.cnmc.es/datastore/dump/active-infra5g-uuid",
                                    },
                                ],
                            },
                        ],
                    },
                }
            raise AssertionError(f"URL inesperada: {url}")

        meta = infra5g.resolve_cnmc_infra5g_resource(fetch_json=fake_fetch)
        self.assertEqual(len(calls), 1)
        self.assertIn("idTipoDataSetBD%3A285", calls[0])
        self.assertEqual(meta["resourceId"], "active-infra5g-uuid")
        self.assertEqual(meta["version"], "19.0")
        self.assertEqual(meta["periodo"], "2022T3 - 2026T3")
        self.assertEqual(meta["frecuencia"], "Trimestral")

    def test_datastore_pagination_and_compaction(self) -> None:
        calls: list[str] = []

        def fake_fetch(url: str) -> dict:
            calls.append(url)
            if "offset=0" in url:
                return {
                    "success": True,
                    "result": {
                        "total": 3,
                        "records": [
                            {
                                "_id": 1,
                                "trimestre": "2026T3",
                                "servicio": "Red de distribución",
                                "concepto": "Estaciones Base",
                                "operador": "Movistar",
                                "tipo_de_trafico": "N/A",
                                "tipo_de_contrato": "N/A",
                                "tecnologia_de_acceso": "5G",
                                "frecuencia": "N/A",
                                "lineas_o_accesos": None,
                                "estaciones_base": 17477.0,
                                "trafico_de_datos": None,
                                "nodos_radio": None,
                            },
                            {
                                "_id": 2,
                                "trimestre": "2026T3",
                                "servicio": "Red de distribución",
                                "concepto": "Nodos",
                                "operador": "Orange España",
                                "tipo_de_trafico": "N/A",
                                "tipo_de_contrato": "N/A",
                                "tecnologia_de_acceso": "5G",
                                "frecuencia": "3,5 GHz",
                                "lineas_o_accesos": None,
                                "estaciones_base": None,
                                "trafico_de_datos": None,
                                "nodos_radio": 6769.0,
                            },
                        ],
                    },
                }
            if "offset=2" in url:
                return {
                    "success": True,
                    "result": {
                        "total": 3,
                        "records": [
                            {
                                "_id": 3,
                                "trimestre": "2026T3",
                                "servicio": "Banda Ancha móvil",
                                "concepto": "Tráfico - datos",
                                "operador": "DIGI",
                                "tipo_de_trafico": "Nacional",
                                "tipo_de_contrato": "N/A",
                                "tecnologia_de_acceso": "5G",
                                "frecuencia": "N/A",
                                "lineas_o_accesos": None,
                                "estaciones_base": None,
                                "trafico_de_datos": "129411,91",
                                "nodos_radio": None,
                            },
                            {
                                "_id": 4,
                                "trimestre": "INVALID",
                                "estaciones_base": 99,
                            },
                        ],
                    },
                }
            raise AssertionError(f"URL inesperada: {url}")

        rows, total = infra5g.fetch_cnmc_infra5g_datastore_records(
            "res-infra-1",
            fetch_json=fake_fetch,
            page_limit=2,
        )
        self.assertEqual(len(calls), 2)
        self.assertEqual(total, 3)
        self.assertEqual(len(rows), 3)
        self.assertEqual(
            rows[0],
            {
                "t": "2026T3",
                "s": "Red de distribución",
                "c": "Estaciones Base",
                "o": "Movistar",
                "ta": "5G",
                "estaciones_base": 17477,
            },
        )
        self.assertEqual(rows[1]["o"], "Orange España")
        self.assertEqual(rows[1]["f"], "3,5 GHz")
        self.assertEqual(rows[1]["nodos_radio"], 6769)
        self.assertEqual(rows[2]["tt"], "Nacional")
        self.assertEqual(rows[2]["trafico_de_datos"], 129411.91)


if __name__ == "__main__":
    unittest.main()
