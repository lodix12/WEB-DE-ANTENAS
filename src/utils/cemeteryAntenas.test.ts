import { describe, expect, it } from 'vitest';
import {
  OPERATOR_META,
  OPERATOR_ORDER,
  type AntenasDataset,
  type AntennaRecord,
  type EliminacionRecord,
  type EliminacionesDataset,
  type OperatorKey,
  type OperatorSummary,
} from '../types/antena';
import {
  buildDerivedAntenasStructures,
  computeMapFilterFacetCounts,
  filterAntenas,
  findAntennasByCode,
} from '../hooks/useAntenasData';
import {
  groupColocatedAntennasForMap,
  MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
} from './geo';
import {
  ALL_RF_BAND_CODES,
  BIT_B1,
  BIT_B3,
  BIT_G9,
  BIT_N258,
  BIT_N28,
  BIT_N28_PLUS,
  BIT_N78,
} from './rfBands';
import {
  buildCemeteryAntenasDataset,
  buildDerivedCemeteryAntenas,
} from './cemeteryAntenas';

function defaultOpRaw(op: OperatorKey): string {
  switch (op) {
    case 'movistar':
      return 'TELEFONICA MOVILES ESPAÑA, S.A.U.';
    case 'orange':
      return 'ORANGE ESPAGNE, S.A.U.';
    case 'vodafone':
      return 'VODAFONE ESPAÑA, S.A.U.';
    case 'digi':
      return 'DS MOBILE NETWORKS, S.L.';
    default:
      return 'OPERADOR REGIONAL, S.L.';
  }
}

function makeEliminacion(
  overrides: Partial<EliminacionRecord> = {},
): EliminacionRecord {
  const op = overrides.op ?? 'vodafone';
  const opRaw = overrides.opRaw ?? defaultOpRaw(op);
  const codigo = overrides.codigo ?? '150761';
  const tipo = overrides.tipo ?? 'antena';
  const antennaId =
    overrides.antennaId !== undefined
      ? overrides.antennaId
      : `${opRaw} - ${codigo}`;

  return {
    id:
      overrides.id ??
      (tipo === 'antena'
        ? `del-ant:${antennaId}`
        : `del-freq:${antennaId}:${overrides.codigoBanda ?? 'REF-1'}:${overrides.frecuencia ?? '842.00 - 852.00 MHz'}`),
    tipo,
    op,
    opRaw,
    codigo,
    antennaId,
    codigoBanda:
      overrides.codigoBanda ?? (tipo === 'frecuencia' ? 'BABA-2200819' : ''),
    frecuencia:
      overrides.frecuencia ??
      (tipo === 'frecuencia' ? '842.00 - 852.00 MHz' : ''),
    ubicacion: overrides.ubicacion ?? 'ALMENDRALEJO',
    prov: 'prov' in overrides ? overrides.prov : 'BADAJOZ',
    lat: 'lat' in overrides ? overrides.lat : 38.683611,
    lon: 'lon' in overrides ? overrides.lon : -6.413917,
    scanId: overrides.scanId ?? '48670057094',
    scannedAt: overrides.scannedAt ?? '2026-12-10T23:12:49Z',
    fecha: overrides.fecha ?? '11/12/2026 00:12:49',
    stillExistsInCensus:
      'stillExistsInCensus' in overrides
        ? overrides.stillExistsInCensus
        : false,
  };
}

function makeEliminacionesDataset(
  eliminaciones: EliminacionRecord[],
  overrides: Partial<EliminacionesDataset> = {},
): EliminacionesDataset {
  const antenasEliminadas = eliminaciones.filter(
    (r) => r.tipo === 'antena',
  ).length;
  const frecuenciasEliminadas = eliminaciones.filter(
    (r) => r.tipo === 'frecuencia',
  ).length;

  return {
    updatedAt: overrides.updatedAt ?? '2026-12-10T23:28:22Z',
    scanId: overrides.scanId ?? '48670057094',
    previousScanAt:
      'previousScanAt' in overrides
        ? (overrides.previousScanAt ?? null)
        : '2026-12-09T23:41:03Z',
    isBaselineScan: overrides.isBaselineScan ?? false,
    total: overrides.total ?? eliminaciones.length,
    antenasEliminadas: overrides.antenasEliminadas ?? antenasEliminadas,
    frecuenciasEliminadas:
      overrides.frecuenciasEliminadas ?? frecuenciasEliminadas,
    eliminaciones,
  };
}

function makeActiveAntenna(
  overrides: Partial<AntennaRecord> = {},
): AntennaRecord {
  const op = overrides.op ?? 'movistar';
  const opRaw = overrides.opRaw ?? defaultOpRaw(op);
  const gid = overrides.gid ?? '2800001';
  return {
    id: overrides.id ?? `${opRaw} - ${gid}`,
    gid,
    op,
    opRaw,
    lat: overrides.lat ?? 40.4168,
    lon: overrides.lon ?? -3.7038,
    dir: overrides.dir ?? 'CL MAYOR, 1',
    mun: overrides.mun ?? 'MADRID',
    prov: overrides.prov ?? 'MADRID',
    concesiones: overrides.concesiones ?? [
      { ref: 'M M -2200001', freq: '778.00 - 788.00' },
    ],
    ...overrides,
  };
}

function makeActiveDataset(antenas: AntennaRecord[]): AntenasDataset {
  const operators = {} as Record<OperatorKey, OperatorSummary>;
  for (const opKey of OPERATOR_ORDER) {
    const matching = antenas.filter((a) => a.op === opKey);
    operators[opKey] = {
      key: opKey,
      name: OPERATOR_META[opKey].name,
      count: matching.length,
      legalEntities: Array.from(new Set(matching.map((a) => a.opRaw))),
    };
  }
  return {
    schemaVersion: 2,
    updatedAt: '2026-12-10T23:28:16Z',
    sourceUrl: 'https://geoportal.minetur.gob.es/VCTEL/vcne.do',
    total: antenas.length,
    crawlStats: {
      requestsCount: 10,
      durationSeconds: 1,
      gridBoxesVisited: 1,
      subdividedBoxes: 0,
      zoomParam: 7,
      delaySeconds: 0,
    },
    operators,
    provinces: [],
    antenas,
  };
}

describe('cemeteryAntenas', () => {
  describe('null, undefined and empty datasets', () => {
    it('returns null when eliminacionesDataset is null or undefined', () => {
      expect(buildCemeteryAntenasDataset(null)).toBeNull();
      expect(buildCemeteryAntenasDataset(undefined)).toBeNull();
      expect(buildDerivedCemeteryAntenas(null)).toBeNull();
      expect(buildDerivedCemeteryAntenas(undefined)).toBeNull();
    });

    it('returns a valid empty dataset and DerivedAntenasStructures when 0 stations are completely eliminated', () => {
      const partialOnly = makeEliminacionesDataset([
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'movistar',
          codigo: '2800003',
          frecuencia: '935.10 - 949.90 MHz',
          stillExistsInCensus: true,
        }),
      ]);

      const derived = buildDerivedCemeteryAntenas(partialOnly);
      expect(derived).not.toBeNull();
      expect(derived!.dataset.total).toBe(0);
      expect(derived!.dataset.antenas).toEqual([]);
      expect(derived!.availableBands).toEqual([]);
      expect(derived!.bandsPopulatedCount).toBe(0);
      expect(derived!.bandCodeMasks.length).toBe(0);
      expect(derived!.cartel5gMask.length).toBe(0);
      expect(derived!.microMask.length).toBe(0);
      expect(derived!.microIds.size).toBe(0);
      expect(derived!.bandCodeMasksById.size).toBe(0);
      expect(derived!.comunidadesByAlpha).toEqual([]);
      expect(derived!.provincesByAlpha).toEqual([]);
      expect(derived!.provincesByCount).toEqual([]);
      expect(derived!.totalUniqueMunicipalities).toBe(0);
      expect(derived!.operatorCounts).toEqual({
        movistar: 0,
        orange: 0,
        vodafone: 0,
        digi: 0,
        otros: 0,
      });
      expect(derived!.colocatedSiteIndex.fullSites).toEqual([]);
      expect(derived!.searchIndex).toEqual([]);
      expect(
        filterAntenas({
          derived,
          searchQuery: '',
          selectedProvince: '',
          activeOperators: OPERATOR_ORDER,
        }),
      ).toEqual([]);
      expect(findAntennasByCode(derived, '2800003')).toEqual([]);
    });
  });

  describe('selection, deduplication, and active census exclusion', () => {
    it('includes fully deleted stations, excludes partial band-only deletions, missing coords, and stations still in activeDerived', () => {
      const activeDerived = buildDerivedAntenasStructures(
        makeActiveDataset([
          // Reappeared with exact same ID
          makeActiveAntenna({
            op: 'vodafone',
            gid: '197054',
            mun: 'CÁDIZ',
            prov: 'CÁDIZ',
            lat: 36.530153,
            lon: -6.296028,
          }),
          // Reappeared with same normalized gid + operator under slightly different legal entity
          makeActiveAntenna({
            op: 'vodafone',
            opRaw: 'VODAFONE ESPAÑA, S.A.U.',
            gid: '100963',
            mun: 'MORERA (LA)',
            prov: 'BADAJOZ',
            lat: 38.538936,
            lon: -6.650531,
          }),
          // Active Movistar sharing numeric code 2800240 while DIGI 2800240 was deleted
          makeActiveAntenna({
            op: 'movistar',
            gid: '2800240',
            mun: 'MADRID',
            prov: 'MADRID',
            lat: 40.368736,
            lon: -3.714533,
          }),
        ]),
      );

      const eliminacionesDataset = makeEliminacionesDataset([
        // 1. Valid completely deleted Vodafone station
        makeEliminacion({
          tipo: 'antena',
          op: 'vodafone',
          codigo: '150761',
          ubicacion: 'ALMENDRALEJO',
          prov: 'BADAJOZ',
          lat: 38.683611,
          lon: -6.413917,
          scannedAt: '2026-12-10T23:12:49Z',
          fecha: '11/12/2026 00:12:49',
          stillExistsInCensus: false,
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'vodafone',
          codigo: '150761',
          codigoBanda: 'BABA-2500881',
          frecuencia: '768.00 - 778.00 MHz',
          stillExistsInCensus: false,
        }),
        // 2. Partial band-only deletion (still active) -> MUST be excluded
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'movistar',
          codigo: '2800003',
          codigoBanda: 'M M -0432415',
          frecuencia: '935.10 - 949.90 MHz',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          lat: 40.428114,
          lon: -3.674156,
          stillExistsInCensus: true,
        }),
        // 3. Station flagged stillExistsInCensus: true -> MUST be excluded
        makeEliminacion({
          tipo: 'antena',
          op: 'orange',
          codigo: 'ANDR7104D',
          ubicacion: 'BELALCÁZAR',
          prov: 'CÓRDOBA',
          lat: 38.575492,
          lon: -5.159472,
          stillExistsInCensus: true,
        }),
        // 4. Station missing coordinates -> MUST be excluded
        makeEliminacion({
          tipo: 'antena',
          op: 'orange',
          codigo: 'NOCORDS1',
          lat: undefined,
          lon: undefined,
          stillExistsInCensus: false,
        }),
        // 5. Station with stillExistsInCensus: false in JSON, but reappeared in activeDerived by exact id -> MUST be excluded
        makeEliminacion({
          tipo: 'antena',
          op: 'vodafone',
          codigo: '197054',
          ubicacion: 'CÁDIZ',
          prov: 'CÁDIZ',
          lat: 36.530153,
          lon: -6.296028,
          stillExistsInCensus: false,
        }),
        // 6. Station reappeared in activeDerived by normalized gid + matching op -> MUST be excluded
        makeEliminacion({
          tipo: 'antena',
          op: 'vodafone',
          opRaw: 'VODAFONE ESPAÑA, S.A.',
          codigo: '100963',
          antennaId: 'VODAFONE ESPAÑA, S.A. - 100963',
          ubicacion: 'MORERA (LA)',
          prov: 'BADAJOZ',
          lat: 38.538936,
          lon: -6.650531,
          stillExistsInCensus: false,
        }),
        // 7. Deleted DIGI sharing numeric gid 2800240 with active Movistar -> MUST be INCLUDED (different op)
        makeEliminacion({
          tipo: 'antena',
          op: 'digi',
          codigo: '2800240',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          lat: 40.368736,
          lon: -3.714533,
          stillExistsInCensus: false,
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'digi',
          codigo: '2800240',
          codigoBanda: 'M M -2503705',
          frecuencia: '1845.10 - 1855.10 MHz',
          stillExistsInCensus: false,
        }),
        // 8. Station without prov & without antennaId -> fallback id & SIN PROVINCIA
        makeEliminacion({
          tipo: 'antena',
          op: 'orange',
          opRaw: 'ORANGE ESPAGNE, S.A.U.',
          codigo: '  catr4583a  ',
          antennaId: '   ',
          ubicacion: 'TARRAGONA',
          prov: '   ',
          lat: 41.1189,
          lon: 1.2445,
          stillExistsInCensus: false,
        }),
      ]);

      const dataset = buildCemeteryAntenasDataset(
        eliminacionesDataset,
        activeDerived,
      );
      expect(dataset).not.toBeNull();
      expect(dataset!.total).toBe(3);
      expect(dataset!.antenas.map((a) => a.id)).toEqual([
        'VODAFONE ESPAÑA, S.A.U. - 150761',
        'DS MOBILE NETWORKS, S.L. - 2800240',
        'ORANGE ESPAGNE, S.A.U. - catr4583a',
      ]);

      const vodafone = dataset!.antenas[0];
      expect(vodafone).toMatchObject({
        id: 'VODAFONE ESPAÑA, S.A.U. - 150761',
        gid: '150761',
        op: 'vodafone',
        opRaw: 'VODAFONE ESPAÑA, S.A.U.',
        lat: 38.683611,
        lon: -6.413917,
        dir: '',
        mun: 'ALMENDRALEJO',
        prov: 'BADAJOZ',
        concesiones: [],
        bandas: ['700 MHz'],
        frecuencias: ['768.00 - 778.00'],
        eliminated: true,
        eliminatedFecha: '11/12/2026 00:12:49',
        eliminatedScannedAt: '2026-12-10T23:12:49Z',
      });

      const orangeFallback = dataset!.antenas[2];
      expect(orangeFallback.gid).toBe('catr4583a');
      expect(orangeFallback.prov).toBe('SIN PROVINCIA');
      expect(orangeFallback.eliminated).toBe(true);
    });

    it('deduplicates repeated station deletions keeping the latest scannedAt / fecha record', () => {
      const ds = makeEliminacionesDataset([
        makeEliminacion({
          id: 'del-ant:old',
          tipo: 'antena',
          op: 'vodafone',
          codigo: '17229',
          ubicacion: 'SERRADILLA',
          prov: 'CÁCERES',
          lat: 39.834,
          lon: -6.139,
          scannedAt: '2026-12-01T23:10:00Z',
          fecha: '02/12/2026 00:10:00',
        }),
        makeEliminacion({
          id: 'del-ant:new',
          tipo: 'antena',
          op: 'vodafone',
          codigo: '17229',
          ubicacion: 'SERRADILLA',
          prov: 'CÁCERES',
          lat: 39.834081,
          lon: -6.139194,
          scannedAt: '2026-12-10T23:12:49Z',
          fecha: '11/12/2026 00:12:49',
        }),
        // Missing antennaId + missing scannedAt: dedup by op::normCodigo and compare Spanish DMY fecha
        makeEliminacion({
          id: 'del-ant:dmy-new',
          tipo: 'antena',
          op: 'orange',
          codigo: 'andr001',
          antennaId: '',
          lat: 37.5,
          lon: -5.5,
          scannedAt: '',
          fecha: '10/12/2026 08:00:00',
        }),
        makeEliminacion({
          id: 'del-ant:dmy-old',
          tipo: 'antena',
          op: 'orange',
          codigo: 'ANDR001',
          antennaId: '',
          lat: 37.1,
          lon: -5.1,
          scannedAt: '',
          fecha: '29/11/2026 23:00:00',
        }),
      ]);

      const dataset = buildCemeteryAntenasDataset(ds)!;
      expect(dataset.total).toBe(2);
      expect(dataset.antenas[0].lat).toBe(39.834081);
      expect(dataset.antenas[0].eliminatedFecha).toBe('11/12/2026 00:12:49');
      expect(dataset.antenas[0].eliminatedScannedAt).toBe(
        '2026-12-10T23:12:49Z',
      );
      expect(dataset.antenas[1].lat).toBe(37.5);
      expect(dataset.antenas[1].eliminatedFecha).toBe('10/12/2026 08:00:00');
    });
  });

  describe('multi-scan frequency history and RF band masks', () => {
    it('collects frequencies across all scans, deduplicates/sorts them, and computes bandCodeMasks and bandCodeMasksById', () => {
      const ds = makeEliminacionesDataset([
        // Earlier scan: partial band deletion before full station removal
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'movistar',
          codigo: '3800418',
          codigoBanda: 'TF-2100001',
          frecuencia: '2155.00 - 2170.00 MHz',
          ubicacion: 'SANTA CRUZ DE TENERIFE',
          prov: 'SANTA CRUZ DE TENERIFE',
          lat: 28.4636,
          lon: -16.2518,
          scanId: '46766853191',
          scannedAt: '2026-12-01T23:15:00Z',
          fecha: '02/12/2026 00:15:00',
          stillExistsInCensus: true,
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'movistar',
          codigo: '3800418',
          codigoBanda: 'TF-2400001',
          frecuencia: '25.70 - 26.70 GHz',
          ubicacion: 'SANTA CRUZ DE TENERIFE',
          prov: 'SANTA CRUZ DE TENERIFE',
          lat: 28.4636,
          lon: -16.2518,
          scanId: '46766853191',
          scannedAt: '2026-12-01T23:15:00Z',
          fecha: '02/12/2026 00:15:00',
          stillExistsInCensus: true,
        }),
        // Later scan: full station deletion + remaining bands (including duplicate range with different ref + N28+ range)
        makeEliminacion({
          tipo: 'antena',
          op: 'movistar',
          codigo: '3800418',
          ubicacion: 'SANTA CRUZ DE TENERIFE',
          prov: 'SANTA CRUZ DE TENERIFE',
          lat: 28.4636,
          lon: -16.2518,
          scanId: '46997996276',
          scannedAt: '2026-12-02T23:20:00Z',
          fecha: '03/12/2026 00:20:00',
          stillExistsInCensus: false,
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'movistar',
          codigo: '3800418',
          codigoBanda: 'TF-2300001',
          frecuencia: '758.00 - 788.00 MHz',
          scanId: '46997996276',
          scannedAt: '2026-12-02T23:20:00Z',
          fecha: '03/12/2026 00:20:00',
          stillExistsInCensus: false,
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'movistar',
          codigo: '3800418',
          codigoBanda: 'TF-0400001',
          frecuencia: '935.10 - 949.90 MHz',
          scanId: '46997996276',
          scannedAt: '2026-12-02T23:20:00Z',
          fecha: '03/12/2026 00:20:00',
          stillExistsInCensus: false,
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'movistar',
          codigo: '3800418',
          codigoBanda: 'TF-1500001',
          frecuencia: '935.10 - 949.90 MHz',
          scanId: '46997996276',
          scannedAt: '2026-12-02T23:20:00Z',
          fecha: '03/12/2026 00:20:00',
          stillExistsInCensus: false,
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'movistar',
          codigo: '3800418',
          // Different antennaId spelling, matched via normalized codigo + same op
          antennaId: 'TELEFONICA MOVILES ESPAÑA, S.A. - 3800418',
          codigoBanda: 'TF-2300009',
          frecuencia: '3460.00 - 3600.00 MHz',
          scanId: '46997996276',
          scannedAt: '2026-12-02T23:20:00Z',
          fecha: '03/12/2026 00:20:00',
          stillExistsInCensus: false,
        }),
      ]);

      const derived = buildDerivedCemeteryAntenas(ds)!;
      expect(derived.dataset.total).toBe(1);
      const station = derived.dataset.antenas[0];

      expect(station.frecuencias).toEqual([
        '758.00 - 788.00',
        '935.10 - 949.90',
        '2155.00 - 2170.00',
        '3460.00 - 3600.00',
        '25.70 - 26.70 GHz',
      ]);
      expect(station.bandas).toEqual([
        '700 MHz',
        '900 MHz',
        '2100 MHz',
        '3500 MHz',
        '26 GHz',
      ]);

      const expectedMask = BIT_N28_PLUS | BIT_G9 | BIT_B1 | BIT_N78 | BIT_N258;
      expect(derived.bandCodeMasks[0]).toBe(expectedMask);
      expect(derived.bandCodeMasksById.get(station.id)).toBe(expectedMask);

      // N28 filter option counts stations with N28 OR N28+
      const bandCountByCode = new Map(
        derived.availableBands.map((b) => [b.band, b.count]),
      );
      expect(derived.availableBands.map((b) => b.band)).toEqual([
        ...ALL_RF_BAND_CODES,
      ]);
      expect(bandCountByCode.get('N28')).toBe(1);
      expect(bandCountByCode.get('N28+')).toBe(1);
      expect(bandCountByCode.get('G9')).toBe(1);
      expect(bandCountByCode.get('B1')).toBe(1);
      expect(bandCountByCode.get('N78')).toBe(1);
      expect(bandCountByCode.get('N258')).toBe(1);
      expect(bandCountByCode.get('B3')).toBe(0);

      // Lazy getters memoize their computed structures
      expect(derived.colocatedSiteIndex).toBe(derived.colocatedSiteIndex);
      expect(derived.searchIndex).toBe(derived.searchIndex);
    });

    it('omits stations with unrecognized frequencies (e.g. 1900 MHz) from bandCodeMasksById without marking them as Micro', () => {
      const ds = makeEliminacionesDataset([
        makeEliminacion({
          tipo: 'antena',
          op: 'orange',
          codigo: 'OR1900',
          ubicacion: 'VALENCIA',
          prov: 'VALENCIA',
          lat: 39.4699,
          lon: -0.3763,
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'orange',
          codigo: 'OR1900',
          codigoBanda: 'VV-0500001',
          frecuencia: '1905.00 - 1915.00 MHz',
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'orange',
          codigo: 'OR1900',
          codigoBanda: 'VV-1900001',
          frecuencia: '1855.10 - 1879.90 MHz',
        }),
      ]);

      const derived = buildDerivedCemeteryAntenas(ds)!;
      const station = derived.dataset.antenas[0];
      expect(station.bandas).toEqual(['1800 MHz', '1900 MHz']);
      expect(derived.bandCodeMasks[0]).toBe(BIT_B3);
      expect(derived.bandCodeMasksById.has(station.id)).toBe(false);
      expect(derived.microMask[0]).toBe(0);
      expect(derived.microIds.size).toBe(0);
    });
  });

  describe('exact-coordinate shared deleted site & no same-operator fusion', () => {
    it('preserves DIGI + Movistar sharing codigo 2800240 at exact coords, groups them in colocatedSiteIndex, and finds both via findAntennasByCode', () => {
      const ds = makeEliminacionesDataset([
        makeEliminacion({
          tipo: 'antena',
          op: 'digi',
          codigo: '2800240',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          lat: 40.368736,
          lon: -3.714533,
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'digi',
          codigo: '2800240',
          codigoBanda: 'M M -2503705',
          frecuencia: '1845.10 - 1855.10 MHz',
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'digi',
          codigo: '2800240',
          codigoBanda: 'M M -2503706',
          frecuencia: '2110.00 - 2120.00 MHz',
        }),
        makeEliminacion({
          tipo: 'antena',
          op: 'movistar',
          codigo: '2800240',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          lat: 40.368736,
          lon: -3.714533,
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'movistar',
          codigo: '2800240',
          codigoBanda: 'M M -2302481',
          frecuencia: '778.00 - 788.00 MHz',
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'movistar',
          codigo: '2800240',
          codigoBanda: 'M M -2302479',
          frecuencia: '3460.00 - 3600.00 MHz',
        }),
        // Two distinct deleted Vodafone codes within 10 m must NOT be fused together
        makeEliminacion({
          tipo: 'antena',
          op: 'vodafone',
          codigo: '199001',
          ubicacion: 'ELCHE/ELX',
          prov: 'ALICANTE',
          lat: 38.269269,
          lon: -0.684625,
        }),
        makeEliminacion({
          tipo: 'antena',
          op: 'vodafone',
          codigo: '199002',
          ubicacion: 'ELCHE/ELX',
          prov: 'ALICANTE',
          lat: 38.26931,
          lon: -0.684625,
        }),
      ]);

      const derived = buildDerivedCemeteryAntenas(ds)!;
      expect(derived.dataset.total).toBe(4);

      const digiId = 'DS MOBILE NETWORKS, S.L. - 2800240';
      const movId = 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800240';
      expect(derived.byId.get(digiId)?.bandas).toEqual([
        '1800 MHz',
        '2100 MHz',
      ]);
      expect(derived.byId.get(movId)?.bandas).toEqual(['700 MHz', '3500 MHz']);
      expect(derived.bandCodeMasksById.get(digiId)).toBe(BIT_B3 | BIT_B1);
      expect(derived.bandCodeMasksById.get(movId)).toBe(BIT_N28 | BIT_N78);

      // Both Vodafone codes preserved individually without same-operator fusion
      expect(derived.byId.has('VODAFONE ESPAÑA, S.A.U. - 199001')).toBe(true);
      expect(derived.byId.has('VODAFONE ESPAÑA, S.A.U. - 199002')).toBe(true);
      expect(
        derived.byId.get('VODAFONE ESPAÑA, S.A.U. - 199001')?.eliminated,
      ).toBe(true);
      expect(
        derived.byId.get('VODAFONE ESPAÑA, S.A.U. - 199002')?.eliminated,
      ).toBe(true);

      // Shared deleted site grouped in colocatedSiteIndex & groupColocatedAntennasForMap
      const sites = groupColocatedAntennasForMap(
        derived.dataset.antenas,
        MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
        derived.colocatedSiteIndex,
      );
      const sharedSite = sites.find((s) => s.isMultiOperator);
      expect(sharedSite).toBeDefined();
      expect(sharedSite!.operators).toEqual(['movistar', 'digi']);
      expect(sharedSite!.members.map((m) => m.id)).toEqual([movId, digiId]);
      expect(sharedSite!.isMicro).toBe(false);
      // Distinct Vodafone stations stayed separate (3 total sites: 1 shared + 2 single Vodafone)
      expect(sites.length).toBe(3);

      // findAntennasByCode finds both stations sharing "2800240"
      const matches = findAntennasByCode(derived, '2800240');
      expect(matches).toHaveLength(2);
      expect(matches.map((m) => m.antenna.id)).toEqual([movId, digiId]);
      expect(matches.every((m) => m.matchType === 'exact')).toBe(true);
    });
  });

  describe('cartel5gMask, microMask, and microIds remain empty', () => {
    it('never classifies eliminated stations as Cartel 5G or Micro even with concesiones: [] or matching RF masks', () => {
      const ds = makeEliminacionesDataset([
        // 1. Station with 0 historical frequencies -> concesiones: [], bandas: [], frecuencias: []
        makeEliminacion({
          tipo: 'antena',
          op: 'vodafone',
          codigo: '000111',
          ubicacion: 'SEVILLA',
          prov: 'SEVILLA',
          lat: 37.3891,
          lon: -5.9845,
        }),
        // 2. Movistar in Madrid with only G9 (normally classified as Micro)
        makeEliminacion({
          tipo: 'antena',
          op: 'movistar',
          codigo: '2803146',
          ubicacion: 'VILLALBILLA',
          prov: 'MADRID',
          lat: 40.441336,
          lon: -3.283194,
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'movistar',
          codigo: '2803146',
          codigoBanda: 'M M -1801527',
          frecuencia: '935.10 - 949.90 MHz',
        }),
        // 3. Movistar with exclusively N78 + B3 (normally classified as Cartel 5G)
        makeEliminacion({
          tipo: 'antena',
          op: 'movistar',
          codigo: '2899999',
          ubicacion: 'MADRID',
          prov: 'MADRID',
          lat: 40.42,
          lon: -3.7,
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'movistar',
          codigo: '2899999',
          codigoBanda: 'M M -2300001',
          frecuencia: '1805.10 - 1825.10 MHz',
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'movistar',
          codigo: '2899999',
          codigoBanda: 'M M -2300002',
          frecuencia: '3460.00 - 3600.00 MHz',
        }),
      ]);

      const derived = buildDerivedCemeteryAntenas(ds)!;
      expect(derived.dataset.total).toBe(3);
      expect(Array.from(derived.cartel5gMask)).toEqual([0, 0, 0]);
      expect(Array.from(derived.microMask)).toEqual([0, 0, 0]);
      expect(derived.microIds.size).toBe(0);
      expect(
        derived.colocatedSiteIndex.fullSites.every((site) => !site.isMicro),
      ).toBe(true);

      // Hiding small cells in filterAntenas must NOT hide any eliminated station
      const afterHidingSmallCells = filterAntenas({
        derived,
        searchQuery: '',
        selectedProvince: '',
        activeOperators: OPERATOR_ORDER,
        carteles5gMode: 'hide',
        microsMode: 'hide',
      });
      expect(afterHidingSmallCells).toHaveLength(3);

      // Exclusive small cell modes must match 0 eliminated stations
      expect(
        filterAntenas({
          derived,
          searchQuery: '',
          selectedProvince: '',
          activeOperators: OPERATOR_ORDER,
          microsMode: 'exclusive',
        }),
      ).toHaveLength(0);
      expect(
        filterAntenas({
          derived,
          searchQuery: '',
          selectedProvince: '',
          activeOperators: OPERATOR_ORDER,
          carteles5gMode: 'exclusive',
        }),
      ).toHaveLength(0);
    });
  });

  describe('integration with filterAntenas, computeMapFilterFacetCounts, and findAntennasByCode', () => {
    it('supports territorial, operator, RF band, text search, facet counts, and code lookup', () => {
      const ds = makeEliminacionesDataset([
        makeEliminacion({
          tipo: 'antena',
          op: 'movistar',
          codigo: '2800631',
          ubicacion: 'GETAFE',
          prov: 'MADRID',
          lat: 40.298311,
          lon: -3.702375,
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'movistar',
          codigo: '2800631',
          codigoBanda: 'M M -2201708',
          frecuencia: '778.00 - 788.00 MHz',
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'movistar',
          codigo: '2800631',
          codigoBanda: 'M M -1902672',
          frecuencia: '2620.00 - 2640.00 MHz',
        }),
        makeEliminacion({
          tipo: 'antena',
          op: 'orange',
          codigo: 'ANDR7104D',
          ubicacion: 'BELALCÁZAR',
          prov: 'CÓRDOBA',
          lat: 38.575492,
          lon: -5.159472,
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'orange',
          codigo: 'ANDR7104D',
          codigoBanda: 'COCO-2400145',
          frecuencia: '758.00 - 768.00 MHz',
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'orange',
          codigo: 'ANDR7104D',
          codigoBanda: 'COCO-1900281',
          frecuencia: '1855.10 - 1879.90 MHz',
        }),
        makeEliminacion({
          tipo: 'antena',
          op: 'vodafone',
          codigo: '197054',
          ubicacion: 'CÁDIZ',
          prov: 'CÁDIZ',
          lat: 36.530153,
          lon: -6.296028,
        }),
        makeEliminacion({
          tipo: 'frecuencia',
          op: 'vodafone',
          codigo: '197054',
          codigoBanda: 'CACA-2301176',
          frecuencia: '3710.00 - 3800.00 MHz',
        }),
      ]);

      const derived = buildDerivedCemeteryAntenas(ds)!;

      // Territorial aggregations and centroids
      expect(derived.comunidadesByAlpha.map((c) => c.comunidad)).toEqual([
        'Andalucía',
        'Comunidad de Madrid',
      ]);
      expect(derived.comunidadesByAlpha[0].count).toBe(2);
      expect(derived.provincesByAlpha.map((p) => p.provincia)).toEqual([
        'CÁDIZ',
        'CÓRDOBA',
        'MADRID',
      ]);
      expect(derived.totalUniqueMunicipalities).toBe(3);
      expect(derived.provinceCentroids.get('MADRID')).toEqual({
        lat: 40.298311,
        lon: -3.702375,
      });
      expect(derived.comunidadCentroids.get('Andalucía')).toEqual({
        lat: (38.575492 + 36.530153) / 2,
        lon: (-5.159472 + -6.296028) / 2,
      });

      // filterAntenas by Comunidad Autónoma
      expect(
        filterAntenas({
          derived,
          searchQuery: '',
          selectedComunidad: 'Andalucía',
          selectedProvince: '',
          activeOperators: OPERATOR_ORDER,
        }).map((a) => a.gid),
      ).toEqual(['ANDR7104D', '197054']);

      // filterAntenas by RF band
      expect(
        filterAntenas({
          derived,
          searchQuery: '',
          selectedProvince: '',
          activeOperators: OPERATOR_ORDER,
          selectedBands: ['N78'],
        }).map((a) => a.gid),
      ).toEqual(['197054']);

      // filterAntenas by accent-insensitive search query and band code search
      expect(
        filterAntenas({
          derived,
          searchQuery: 'belalcazar',
          selectedProvince: '',
          activeOperators: OPERATOR_ORDER,
        }).map((a) => a.gid),
      ).toEqual(['ANDR7104D']);

      expect(
        filterAntenas({
          derived,
          searchQuery: 'cadiz n78',
          selectedProvince: '',
          activeOperators: OPERATOR_ORDER,
        }).map((a) => a.gid),
      ).toEqual(['197054']);

      // computeMapFilterFacetCounts cross-filtering
      const andaluciaFacets = computeMapFilterFacetCounts({
        derived,
        searchQuery: '',
        selectedComunidad: 'Andalucía',
        selectedProvince: '',
        activeOperators: OPERATOR_ORDER,
      });
      expect(andaluciaFacets.operatorCounts).toEqual({
        movistar: 0,
        orange: 1,
        vodafone: 1,
        digi: 0,
        otros: 0,
      });
      const andaluciaBandMap = new Map(
        andaluciaFacets.availableBands.map((b) => [b.band, b.count]),
      );
      expect(andaluciaBandMap.get('N28')).toBe(1);
      expect(andaluciaBandMap.get('B3')).toBe(1);
      expect(andaluciaBandMap.get('N78')).toBe(1);
      expect(andaluciaBandMap.get('B7')).toBe(0);
      expect(andaluciaFacets.comunidadCounts.get('Andalucía')).toBe(2);
      expect(andaluciaFacets.provinceCounts.get('CÁDIZ')).toBe(1);

      // findAntennasByCode case-insensitive with # prefix
      const orangeMatch = findAntennasByCode(derived, '#andr7104d');
      expect(orangeMatch).toHaveLength(1);
      expect(orangeMatch[0].antenna.id).toBe(
        'ORANGE ESPAGNE, S.A.U. - ANDR7104D',
      );
      expect(orangeMatch[0].antenna.eliminated).toBe(true);
    });
  });
});
