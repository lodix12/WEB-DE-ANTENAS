import { describe, expect, it } from 'vitest';
import {
  getDetalleEstacionUrl,
  type AntennaRecord,
  type EliminacionRecord,
  type NovedadRecord,
} from '../types/antena';
import type { RedesMuyRuralesDeclaredRealAntennaMatch } from '../types/redesMuyRurales5g';
import type { UnicoDeclaredRealAntennaMatch } from '../types/unico5g';
import {
  buildColocatedSiteIndex,
  MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
} from './geo';
import {
  buildAntennaCardViewModel,
  extractDeclarationYear,
  formatFrequencyDisplay,
  formatSpanishDateDDMMYYYY,
  formatStationAddress,
  getAntenasMovilesBetaUrl,
  getAntenasMovilesMapUrl,
  getAntennaShareUrl,
  getFrequencySortMhz,
  getGoogleMapsPinUrl,
  getStreetViewUrl,
  isCollisionProneAntenasMovilesCode,
  isMmWave26GhzRange,
  normalizeBandCode,
  normalizeFrequencyRange,
  selectAntenasMovilesSiteCode,
  SHARED_SITE_OPERATOR_ORDER,
  sortSharedSiteMembers,
  type OperatorSectionViewModel,
} from './antennaCardData';

function makeAntenna(overrides: Partial<AntennaRecord> = {}): AntennaRecord {
  const gid = overrides.gid ?? '2800001';
  const op = overrides.op ?? 'movistar';
  const opRaw =
    overrides.opRaw ??
    (op === 'movistar'
      ? 'TELEFONICA MOVILES ESPAÑA, S.A.U.'
      : op === 'digi'
        ? 'DS MOBILE NETWORKS, S.L.'
        : op === 'orange'
          ? 'ORANGE ESPAGNE, S.A.U.'
          : op === 'vodafone'
            ? 'VODAFONE ESPAÑA, S.A.U.'
            : 'OPERADOR REGIONAL, S.L.');

  return {
    id: overrides.id ?? `${opRaw} - ${gid}`,
    gid,
    op,
    opRaw,
    lat: overrides.lat ?? 40.416775,
    lon: overrides.lon ?? -3.70379,
    dir: overrides.dir ?? 'CL MAYOR, 1',
    mun: overrides.mun ?? 'MADRID',
    prov: overrides.prov ?? 'MADRID',
    ...overrides,
  };
}

function makeNovedad(overrides: Partial<NovedadRecord> = {}): NovedadRecord {
  const op = overrides.op ?? 'movistar';
  const opRaw =
    overrides.opRaw ??
    (op === 'movistar'
      ? 'TELEFONICA MOVILES ESPAÑA, S.A.U.'
      : op === 'digi'
        ? 'DS MOBILE NETWORKS, S.L.'
        : op === 'orange'
          ? 'ORANGE ESPAGNE, S.A.U.'
          : op === 'vodafone'
            ? 'VODAFONE ESPAÑA, S.A.U.'
            : 'OPERADOR REGIONAL, S.L.');
  const codigo = overrides.codigo ?? '2800001';
  return {
    id: overrides.id ?? `nov-${codigo}-${overrides.codigoBanda ?? 'band'}`,
    tipo: overrides.tipo ?? 'frecuencia',
    op,
    opRaw,
    codigo,
    antennaId: overrides.antennaId ?? `${opRaw} - ${codigo}`,
    codigoBanda: overrides.codigoBanda ?? 'M M -2500568',
    frecuencia: overrides.frecuencia ?? '935.10 - 949.90 MHz',
    ubicacion: overrides.ubicacion ?? 'MADRID',
    scannedAt: overrides.scannedAt ?? '2026-12-06T23:39:36Z',
    fecha: overrides.fecha ?? '07/12/2026 00:39:36',
    ...overrides,
  };
}

function makeEliminacion(
  overrides: Partial<EliminacionRecord> = {},
): EliminacionRecord {
  const op = overrides.op ?? 'vodafone';
  const opRaw =
    overrides.opRaw ??
    (op === 'vodafone'
      ? 'VODAFONE ESPAÑA, S.A.U.'
      : op === 'movistar'
        ? 'TELEFONICA MOVILES ESPAÑA, S.A.U.'
        : op === 'digi'
          ? 'DS MOBILE NETWORKS, S.L.'
          : op === 'orange'
            ? 'ORANGE ESPAGNE, S.A.U.'
            : 'OPERADOR REGIONAL, S.L.');
  const codigo = overrides.codigo ?? '214722';
  return {
    id: overrides.id ?? `elim-${codigo}-${overrides.codigoBanda ?? 'band'}`,
    tipo: overrides.tipo ?? 'frecuencia',
    op,
    opRaw,
    codigo,
    antennaId: overrides.antennaId ?? `${opRaw} - ${codigo}`,
    codigoBanda: overrides.codigoBanda ?? 'MAMA-1601080',
    frecuencia: overrides.frecuencia ?? '842.00 - 852.00 MHz',
    ubicacion: overrides.ubicacion ?? 'MADRID',
    scannedAt: overrides.scannedAt ?? '2026-12-04T23:27:04Z',
    fecha: overrides.fecha ?? '05/12/2026 00:27:04',
    stillExistsInCensus: overrides.stillExistsInCensus ?? true,
    ...overrides,
  };
}

describe('antennaCardData — helpers de normalización y formato', () => {
  it('normalizeBandCode elimina todos los espacios internos y exteriores', () => {
    expect(normalizeBandCode('M M -2500568')).toBe('MM-2500568');
    expect(normalizeBandCode(' C C -0430417 ')).toBe('CC-0430417');
    expect(normalizeBandCode('Z Z -2600014')).toBe('ZZ-2600014');
    expect(normalizeBandCode('B-2400123')).toBe('B-2400123');
    expect(normalizeBandCode('')).toBe('');
  });

  it('extractDeclarationYear extrae los 4 dígitos del año según los 2 primeros números tras el guion', () => {
    expect(extractDeclarationYear('MM-0436756')).toBe(2004);
    expect(extractDeclarationYear('M M -2500568')).toBe(2025);
    expect(extractDeclarationYear('MM-2600001')).toBe(2026);
    expect(extractDeclarationYear('XX-0012345')).toBe(2000);
    expect(extractDeclarationYear('XX-8000001')).toBe(1980);
    expect(extractDeclarationYear('XX-9900001')).toBe(1999);
    expect(extractDeclarationYear('XX-7900001')).toBe(2079);
    expect(extractDeclarationYear('A-B-1912345')).toBe(2019);
    expect(extractDeclarationYear('')).toBeNull();
    expect(extractDeclarationYear('ABC')).toBeNull();
    expect(extractDeclarationYear('MM-1')).toBeNull();
    expect(extractDeclarationYear('MM-25A')).toBeNull();
  });

  it('normalizeFrequencyRange, isMmWave26GhzRange, formatFrequencyDisplay y getFrequencySortMhz gestionan sub-6 GHz y 26 GHz mmWave', () => {
    expect(normalizeFrequencyRange('935.10-949.90 MHz')).toBe('935.10 - 949.90');
    expect(normalizeFrequencyRange('935.10 MHz – 949.90 MHz')).toBe(
      '935.10 - 949.90',
    );
    expect(normalizeFrequencyRange('  25.70  —  26.70   GHz  ')).toBe(
      '25.70 - 26.70',
    );
    expect(normalizeFrequencyRange('25.70GHz - 26.70GHz')).toBe('25.70 - 26.70');

    expect(isMmWave26GhzRange('25.70 - 26.70')).toBe(true);
    expect(isMmWave26GhzRange('26.70 - 27.10')).toBe(true);
    expect(isMmWave26GhzRange('26.5')).toBe(true);
    expect(isMmWave26GhzRange('25,70 - 26,70')).toBe(true);
    expect(isMmWave26GhzRange('758.00 - 768.00')).toBe(false);
    expect(isMmWave26GhzRange('3460.00 - 3600.00')).toBe(false);
    expect(isMmWave26GhzRange('')).toBe(false);

    // Idempotencia de formatFrequencyDisplay (nunca "GHz GHz")
    expect(formatFrequencyDisplay('25.70 - 26.70')).toBe('25.70 - 26.70 GHz');
    expect(formatFrequencyDisplay('25.70 - 26.70 GHz')).toBe(
      '25.70 - 26.70 GHz',
    );
    expect(formatFrequencyDisplay('935.10 - 949.90')).toBe('935.10 - 949.90');
    expect(formatFrequencyDisplay('935.10 - 949.90 MHz')).toBe(
      '935.10 - 949.90',
    );

    expect(getFrequencySortMhz('758.00 - 768.00')).toBe(758);
    expect(getFrequencySortMhz('3460.00 - 3600.00')).toBe(3460);
    expect(getFrequencySortMhz('25.70 - 26.70')).toBe(25700);
    expect(getFrequencySortMhz('26.70 - 27.10')).toBe(26700);
    expect(getFrequencySortMhz('758.00 - 768.00')).toBeLessThan(
      getFrequencySortMhz('3460.00 - 3600.00'),
    );
    expect(getFrequencySortMhz('3460.00 - 3600.00')).toBeLessThan(
      getFrequencySortMhz('25.70 - 26.70'),
    );
    expect(getFrequencySortMhz('sin datos')).toBe(Number.POSITIVE_INFINITY);
  });

  it('formatSpanishDateDDMMYYYY formatea fechas Europe/Madrid sin desfases', () => {
    expect(formatSpanishDateDDMMYYYY('05/12/2026 00:27:05')).toBe('05/12/2026');
    expect(formatSpanishDateDDMMYYYY('07/12/2026')).toBe('07/12/2026');
    expect(formatSpanishDateDDMMYYYY('2026-11-16')).toBe('16/11/2026');
    // Invierno UTC+1 (cruce de medianoche en Madrid)
    expect(formatSpanishDateDDMMYYYY('2026-12-06T23:52:15Z')).toBe(
      '07/12/2026',
    );
    // Verano CEST UTC+2 (cruce de medianoche en Madrid)
    expect(formatSpanishDateDDMMYYYY('2026-07-17T22:30:00Z')).toBe(
      '18/07/2026',
    );
    expect(formatSpanishDateDDMMYYYY(null)).toBe('—');
    expect(formatSpanishDateDDMMYYYY(undefined)).toBe('—');
    expect(formatSpanishDateDDMMYYYY('')).toBe('—');
    expect(formatSpanishDateDDMMYYYY('no-es-fecha')).toBe('—');
  });

  it('formatStationAddress incluye municipio y provincia con fallbacks limpios', () => {
    expect(
      formatStationAddress({
        dir: 'CL MAYOR, 1',
        mun: 'MADRID',
        prov: 'MADRID',
      }),
    ).toBe('CL MAYOR, 1 · MADRID (MADRID)');
    // Caso real EXTR0568A (dir vacía)
    expect(
      formatStationAddress({
        dir: '',
        mun: 'CALERA DE LEÓN',
        prov: 'BADAJOZ',
      }),
    ).toBe('CALERA DE LEÓN (BADAJOZ)');
    expect(
      formatStationAddress({
        dir: 'CL MAYOR, 1',
        mun: 'MADRID',
        prov: '',
      }),
    ).toBe('CL MAYOR, 1 · MADRID');
    expect(
      formatStationAddress({
        dir: 'CL MAYOR, 1',
        mun: 'MADRID',
        prov: 'Sin Provincia',
      }),
    ).toBe('CL MAYOR, 1 · MADRID');
    expect(
      formatStationAddress({
        dir: 'CL MAYOR, 1',
        mun: '',
        prov: 'MADRID',
      }),
    ).toBe('CL MAYOR, 1 · MADRID');
    expect(
      formatStationAddress({
        dir: '',
        mun: '',
        prov: 'MADRID',
      }),
    ).toBe('MADRID');
    expect(
      formatStationAddress({
        dir: 'CL MAYOR, 1',
        mun: '',
        prov: '',
      }),
    ).toBe('CL MAYOR, 1');
    expect(
      formatStationAddress({
        dir: '',
        mun: '',
        prov: 'SIN PROVINCIA',
      }),
    ).toBe('Dirección sin especificar');
  });

  it('construye URLs de Google Maps, Street View y enlace compartido preservando subrutas y acentos', () => {
    expect(getGoogleMapsPinUrl(40.416775, -3.70379)).toBe(
      'https://www.google.com/maps/search/?api=1&query=40.416775,-3.70379',
    );
    expect(getStreetViewUrl(40.416775, -3.70379)).toBe(
      'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=40.416775,-3.70379',
    );

    const ant = {
      gid: '2800001',
      id: 'TELEFONICA MOVILES ESPAÑA, S.A.U. - 2800001',
    };
    expect(
      getAntennaShareUrl(
        ant,
        'https://lodix12.github.io/WEB-DE-ANTENAS/?foo=1#/novedades',
      ),
    ).toBe(
      'https://lodix12.github.io/WEB-DE-ANTENAS/#/?gid=2800001&id=TELEFONICA%20MOVILES%20ESPA%C3%91A%2C%20S.A.U.%20-%202800001',
    );
    expect(getAntennaShareUrl(ant, '')).toBe(
      '#/?gid=2800001&id=TELEFONICA%20MOVILES%20ESPA%C3%91A%2C%20S.A.U.%20-%202800001',
    );
    expect(getAntennaShareUrl(ant, 'not-a-valid-url')).toBe(
      '#/?gid=2800001&id=TELEFONICA%20MOVILES%20ESPA%C3%91A%2C%20S.A.U.%20-%202800001',
    );
  });

  it('sortSharedSiteMembers ordena estrictamente Telefónica → DIGI → Orange → Vodafone → Otros sin mutar la entrada', () => {
    expect(SHARED_SITE_OPERATOR_ORDER).toEqual([
      'movistar',
      'digi',
      'orange',
      'vodafone',
      'otros',
    ]);

    const otrosB = makeAntenna({ op: 'otros', gid: '9002', opRaw: 'OTRA B' });
    const otrosA = makeAntenna({ op: 'otros', gid: '9001', opRaw: 'OTRA A' });
    const vodafone = makeAntenna({ op: 'vodafone', gid: '78534' });
    const orange = makeAntenna({ op: 'orange', gid: 'GALR0403B' });
    const digi = makeAntenna({ op: 'digi', gid: '1500042' });
    const movistar = makeAntenna({ op: 'movistar', gid: '1500042' });

    const original = [otrosB, vodafone, orange, digi, movistar, otrosA];
    const snapshot = [...original];
    const sorted = sortSharedSiteMembers(original);

    expect(original).toEqual(snapshot);
    expect(sorted.map((item) => `${item.op}:${item.gid}`)).toEqual([
      'movistar:1500042',
      'digi:1500042',
      'orange:GALR0403B',
      'vodafone:78534',
      'otros:9001',
      'otros:9002',
    ]);
  });
});

describe('buildAntennaCardViewModel — operadoras, códigos, Cartel 5G, agrupación +N y ordenación', () => {
  it('resuelve nombres de operadora, colores de marca, Cartel 5G, enlaces MINETUR de fusionadas y estados empty/pending/v1', () => {
    // Cartel 5G real (anchor 1500555: N78 + B3)
    const cartel5g = makeAntenna({
      op: 'movistar',
      gid: '1500555',
      lat: 43.362343,
      lon: -8.41154,
      concesiones: [
        { ref: 'C C -2400865', freq: '3460.00 - 3600.00' },
        { ref: 'C C -1700566', freq: '1805.10 - 1825.10' },
      ],
    });
    const cartelVm = buildAntennaCardViewModel({
      antenna: cartel5g,
      antenasUpdatedAt: '2026-12-06T23:52:15Z',
    });
    expect(cartelVm.sections).toHaveLength(1);
    expect(cartelVm.sections[0].displayName).toBe('TELEFÓNICA');
    expect(cartelVm.sections[0].brandColor).toBe('#0066CC');
    expect(cartelVm.sections[0].isCartel5g).toBe(true);
    expect(cartelVm.sections[0].formattedCoords).toBe('43.362343, -8.411540');
    expect(cartelVm.sections[0].antennaCodes).toEqual([
      {
        gid: '1500555',
        mineturUrl: getDetalleEstacionUrl({ gid: '1500555' }),
      },
    ]);
    expect(cartelVm.sections[0].frequencyRows.map((r) => r.oldestYear)).toEqual(
      [2017, 2024],
    );
    expect(
      cartelVm.sections[0].frequencyRows[0].declarations[0].code,
    ).toBe('CC-1700566');
    expect(
      cartelVm.sections[0].frequencyRows[0].declarations[0].lastSeen,
    ).toBe('07/12/2026');

    // Estación fusionada de 6 GIDs (anchor PVAR0006I)
    const mergedOrange = makeAntenna({
      op: 'orange',
      gid: 'PVAR0006I',
      mergedGids: [
        'PVAR0006I',
        'PVAR0006A',
        'PVAR0006B',
        'PVAR0006C',
        'PVAR0006D',
        'PVAR0006E',
        'PVAR0006I', // duplicado defensivo
      ],
      concesiones: [{ ref: 'B I -2100100', freq: '1855.10 - 1879.90' }],
    });
    const mergedVm = buildAntennaCardViewModel({ antenna: mergedOrange });
    expect(mergedVm.sections[0].displayName).toBe('ORANGE');
    expect(mergedVm.sections[0].brandColor).toBe('#EA580C');
    expect(mergedVm.sections[0].antennaCodes).toHaveLength(6);
    expect(mergedVm.sections[0].antennaCodes[1]).toEqual({
      gid: 'PVAR0006A',
      mineturUrl: getDetalleEstacionUrl({ gid: 'PVAR0006A' }),
    });
    expect(
      mergedVm.sections[0].frequencyRows[0].declarations[0]
        .antennaCorrespondence,
    ).toBe('PVAR0006I, PVAR0006A, PVAR0006B, PVAR0006C, PVAR0006D, PVAR0006E');

    // Estación otros con razón social y sin razón social
    const otrosNamed = buildAntennaCardViewModel({
      antenna: makeAntenna({
        op: 'otros',
        gid: 'TABALL1',
        opRaw: 'UTE AIRE-ALVI-TVHORADADA',
        concesiones: [],
      }),
    });
    expect(otrosNamed.sections[0].displayName).toBe('UTE AIRE-ALVI-TVHORADADA');
    expect(otrosNamed.sections[0].brandColor).toBe('#64748B');
    expect(otrosNamed.sections[0].concesionesState).toBe('empty');

    const otrosFallback = buildAntennaCardViewModel({
      antenna: makeAntenna({
        op: 'otros',
        gid: 'OTR1',
        opRaw: '   ',
      }),
    });
    expect(otrosFallback.sections[0].displayName).toBe('OTROS');
    expect(otrosFallback.sections[0].concesionesState).toBe('pending');

    // Legacy v1 (sin concesiones, solo frecuencias)
    const legacyV1 = buildAntennaCardViewModel({
      antenna: makeAntenna({
        op: 'digi',
        gid: 'DG001',
        frecuencias: ['1805.10 - 1825.10', '3460.00 - 3600.00'],
      }),
      antenasUpdatedAt: '2026-12-06T23:52:15Z',
    });
    expect(legacyV1.sections[0].displayName).toBe('DIGI');
    expect(legacyV1.sections[0].brandColor).toBe('#7C3AED');
    expect(legacyV1.sections[0].concesionesState).toBe('ready');
    expect(legacyV1.sections[0].frequencyRows).toHaveLength(2);
    expect(legacyV1.sections[0].frequencyRows[0].oldestYear).toBeNull();
    expect(legacyV1.sections[0].frequencyRows[0].declarations[0].code).toBe(
      '—',
    );
  });

  it('agrupa repeticiones extremas (+62 como VALR5333A) y ordena por año más antiguo con desempate por MHz y 26 GHz al final del mismo año', () => {
    const dasConcessions = Array.from({ length: 63 }, (_, i) => ({
      ref: `V V -${String(14 + (i % 10)).padStart(2, '0')}${String(i + 1).padStart(5, '0')}`,
      freq: '925.10 - 935.10',
    }));
    const ant = makeAntenna({
      op: 'orange',
      gid: 'VALR5333A',
      concesiones: [
        ...dasConcessions,
        // Mismo año 2024 con distintos rangos, incluyendo 26 GHz y mismo inicio 758.00
        { ref: 'V V -2400900', freq: '25.70 - 26.70' },
        { ref: 'V V -2400800', freq: '3460.00 - 3600.00' },
        { ref: 'V V -2400700', freq: '758.00 - 788.00' },
        { ref: 'V V -2400600', freq: '758.00 - 768.00' },
        // Código sin año parseable (debe ir al final)
        { ref: 'SIN-ANO', freq: '800.00 - 810.00' },
      ],
    });

    const vm = buildAntennaCardViewModel({ antenna: ant });
    const rows = vm.sections[0].frequencyRows;

    expect(rows.map((r) => r.displayFreq)).toEqual([
      '925.10 - 935.10',
      '758.00 - 768.00',
      '758.00 - 788.00',
      '3460.00 - 3600.00',
      '25.70 - 26.70 GHz',
      '800.00 - 810.00',
    ]);
    expect(rows[0].oldestYear).toBe(2014);
    expect(rows[0].extraCount).toBe(62);
    expect(rows[0].declarations).toHaveLength(63);
    expect(rows[4].sortFreqMhz).toBe(25700);
    expect(rows[5].oldestYear).toBeNull();
  });
});

describe('buildAntennaCardViewModel — cruce histórico con novedades y eliminaciones', () => {
  it('cruza novedades (incluyendo fusionadas como CATR2772AI → CATR2772A), elige fecha más temprana y respeta bandsScannedAt', () => {
    const orangeMerged = makeAntenna({
      op: 'orange',
      gid: 'CATR2772A',
      mergedGids: ['CATR2772A', 'CATR2772AI'],
      bandsScannedAt: '2026-12-06T23:55:00Z',
      concesiones: [
        { ref: 'B B -2600854', freq: '1855.10 - 1879.90' },
        { ref: 'B B -2200100', freq: '925.10 - 935.10' },
      ],
    });

    const novedades: NovedadRecord[] = [
      // Fila tipo 'antena' debe ignorarse
      makeNovedad({
        id: 'nov-ant',
        tipo: 'antena',
        op: 'orange',
        codigo: 'CATR2772AI',
        antennaId: 'ORANGE ESPAGNE, S.A.U. - CATR2772AI',
        codigoBanda: '',
        frecuencia: '',
        scannedAt: '2026-12-01T10:00:00Z',
        fecha: '01/12/2026 11:00:00',
      }),
      // Dos entradas para la misma referencia: debe ganar la más antigua (03/12/2026)
      makeNovedad({
        id: 'nov-later',
        tipo: 'frecuencia',
        op: 'orange',
        codigo: 'CATR2772AI',
        antennaId: 'ORANGE ESPAGNE, S.A.U. - CATR2772AI',
        codigoBanda: 'B B -2600854',
        frecuencia: '1855.10 - 1879.90 MHz',
        scannedAt: '2026-12-06T10:00:00Z',
        fecha: '06/12/2026 11:00:00',
      }),
      makeNovedad({
        id: 'nov-earlier',
        tipo: 'frecuencia',
        op: 'orange',
        codigo: 'CATR2772AI',
        antennaId: 'ORANGE ESPAGNE, S.A.U. - CATR2772AI',
        codigoBanda: 'BB-2600854',
        frecuencia: '1855.10 - 1879.90 MHz',
        scannedAt: '2026-12-03T10:00:00Z',
        fecha: '03/12/2026 11:00:00',
      }),
    ];

    const vm = buildAntennaCardViewModel({
      antenna: orangeMerged,
      antenasUpdatedAt: '2026-12-04T10:00:00Z',
      novedades,
    });

    const rows = vm.sections[0].frequencyRows;
    expect(rows[0].normalizedFreq).toBe('925.10 - 935.10');
    expect(rows[0].declarations[0].firstSeen).toBe('—');
    expect(rows[0].declarations[0].lastUpdated).toBe('—');
    // Prefiere bandsScannedAt (07/12/2026 en Madrid) sobre antenasUpdatedAt (04/12/2026)
    expect(rows[0].declarations[0].lastSeen).toBe('07/12/2026');

    expect(rows[1].normalizedFreq).toBe('1855.10 - 1879.90');
    expect(rows[1].declarations[0].code).toBe('BB-2600854');
    expect(rows[1].declarations[0].firstSeen).toBe('03/12/2026');
    expect(rows[1].declarations[0].lastSeen).toBe('07/12/2026');
  });

  it('maneja mezcla activa+eliminada (214722), todas eliminadas en negro (214723), supresión de reaparecidas y duplicados en eliminaciones', () => {
    // Caso 1: Mezcla activa + eliminada en misma frecuencia donde la eliminada es MÁS ANTIGUA
    const vodafoneMixed = makeAntenna({
      op: 'vodafone',
      gid: '214722',
      mergedGids: ['214722', '097663'],
      concesiones: [
        { ref: 'MAMA-2000002', freq: '842.00 - 852.00' },
        { ref: 'MAMA-2400100', freq: '3710.00 - 3800.00' },
      ],
    });
    const mixedEliminaciones: EliminacionRecord[] = [
      // Eliminada más antigua (2016) en 842.00 - 852.00 -> fila sigue activa (roja), +1, año por defecto 2016!
      makeEliminacion({
        id: 'elim-older-dup',
        op: 'vodafone',
        codigo: '214722',
        antennaId: vodafoneMixed.id,
        codigoBanda: 'M A M A -1601080',
        frecuencia: '842.00 - 852.00 MHz',
        scannedAt: '2026-12-01T23:00:00Z',
        fecha: '02/12/2026 00:00:00',
      }),
      // Misma referencia eliminada más tarde -> debe conservar la fecha más reciente (05/12/2026)
      makeEliminacion({
        id: 'elim-newer-dup',
        op: 'vodafone',
        codigo: '214722',
        antennaId: vodafoneMixed.id,
        codigoBanda: 'MAMA-1601080',
        frecuencia: '842.00 - 852.00 MHz',
        scannedAt: '2026-12-04T23:27:04Z',
        fecha: '05/12/2026 00:27:04',
      }),
      // Referencia reaparecida activa (MAMA-2400100) -> DEBE suprimirse
      makeEliminacion({
        id: 'elim-reappeared',
        op: 'vodafone',
        codigo: '214722',
        antennaId: vodafoneMixed.id,
        codigoBanda: 'M A M A -2400100',
        frecuencia: '3710.00 - 3800.00 MHz',
        scannedAt: '2026-12-02T23:27:04Z',
        fecha: '03/12/2026 00:27:04',
      }),
    ];
    const mixedNovedades: NovedadRecord[] = [
      makeNovedad({
        op: 'vodafone',
        codigo: '214722',
        antennaId: vodafoneMixed.id,
        codigoBanda: 'MAMA-1601080',
        frecuencia: '842.00 - 852.00 MHz',
        scannedAt: '2026-11-10T10:00:00Z',
        fecha: '10/11/2026 11:00:00',
      }),
    ];

    const mixedVm = buildAntennaCardViewModel({
      antenna: vodafoneMixed,
      antenasUpdatedAt: '2026-12-06T23:52:15Z',
      novedades: mixedNovedades,
      eliminaciones: mixedEliminaciones,
    });
    const mixedRows = mixedVm.sections[0].frequencyRows;
    expect(mixedRows).toHaveLength(2);

    const row800 = mixedRows[0];
    expect(row800.normalizedFreq).toBe('842.00 - 852.00');
    expect(row800.oldestYear).toBe(2016); // más antiguo de TODAS (activas + eliminadas)
    expect(row800.extraCount).toBe(1); // +1 cuenta activas + eliminadas
    expect(row800.hasActive).toBe(true); // sigue roja porque hay >= 1 activa
    expect(row800.defaultSelectedIndex).toBe(0);
    expect(row800.declarations).toHaveLength(2);
    // Activas primero, eliminadas después
    expect(row800.declarations[0].isActive).toBe(true);
    expect(row800.declarations[0].code).toBe('MAMA-2000002');
    expect(row800.declarations[1].isActive).toBe(false);
    expect(row800.declarations[1].code).toBe('MAMA-1601080');
    expect(row800.declarations[1].firstSeen).toBe('10/11/2026');
    expect(row800.declarations[1].lastSeen).toBe('05/12/2026'); // fecha más reciente de eliminación

    // Reaparecida suprimida: solo 1 declaración activa en 3710.00 - 3800.00
    expect(mixedRows[1].normalizedFreq).toBe('3710.00 - 3800.00');
    expect(mixedRows[1].extraCount).toBe(0);
    expect(mixedRows[1].declarations).toHaveLength(1);
    expect(mixedRows[1].declarations[0].isActive).toBe(true);

    // Caso 2: 214723 (5 eliminadas de 2023 en negro intercaladas entre 2022 activa y 2026 activa)
    const vodafoneBlackRows = makeAntenna({
      op: 'vodafone',
      gid: '214723',
      mergedGids: ['214723', '40440'],
      concesiones: [
        { ref: 'MAMA-2200100', freq: '2140.00 - 2155.00' },
        { ref: 'MAMA-2600200', freq: '3710.00 - 3800.00' },
      ],
    });
    const blackElims = [
      { ref: 'MAMA-2300005', freq: '2660.00 - 2680.00 MHz' },
      { ref: 'MAMA-2300004', freq: '1825.10 - 1845.10 MHz' },
      { ref: 'MAMA-2300003', freq: '949.90 - 959.90 MHz' },
      { ref: 'MAMA-2300002', freq: '842.00 - 852.00 MHz' },
      { ref: 'MAMA-2300001', freq: '768.00 - 778.00 MHz' },
    ].map((item, idx) =>
      makeEliminacion({
        id: `elim-214723-${idx}`,
        op: 'vodafone',
        codigo: '214723',
        antennaId: vodafoneBlackRows.id,
        codigoBanda: item.ref,
        frecuencia: item.freq,
        fecha: '05/12/2026 00:27:05',
      }),
    );

    const blackVm = buildAntennaCardViewModel({
      antenna: vodafoneBlackRows,
      antenasUpdatedAt: '2026-12-06T23:52:15Z',
      eliminaciones: blackElims,
    });
    const rows214723 = blackVm.sections[0].frequencyRows;
    expect(
      rows214723.map((r) => `${r.oldestYear}:${r.hasActive ? 'A' : 'D'}:${r.normalizedFreq}`),
    ).toEqual([
      '2022:A:2140.00 - 2155.00',
      '2023:D:768.00 - 778.00',
      '2023:D:842.00 - 852.00',
      '2023:D:949.90 - 959.90',
      '2023:D:1825.10 - 1845.10',
      '2023:D:2660.00 - 2680.00',
      '2026:A:3710.00 - 3800.00',
    ]);
    expect(rows214723[1].declarations[0].lastSeen).toBe('05/12/2026');

    // Caso 3: Estación con concesiones: [] activas PERO con filas eliminadas -> concesionesState === 'ready'
    const onlyDeletedAntenna = makeAntenna({
      op: 'movistar',
      gid: '1502999',
      concesiones: [],
    });
    const onlyDeletedVm = buildAntennaCardViewModel({
      antenna: onlyDeletedAntenna,
      eliminaciones: [
        makeEliminacion({
          op: 'movistar',
          codigo: '1502999',
          antennaId: onlyDeletedAntenna.id,
          codigoBanda: 'C C -0900111',
          frecuencia: '935.10 - 949.90 MHz',
          fecha: '05/12/2026 00:27:05',
        }),
      ],
    });
    expect(onlyDeletedVm.sections[0].concesionesState).toBe('ready');
    expect(onlyDeletedVm.sections[0].frequencyRows).toHaveLength(1);
    expect(onlyDeletedVm.sections[0].frequencyRows[0].hasActive).toBe(false);
  });

  it('previene colisiones de historial entre operadoras que comparten el mismo GID (sitio real 5-operador 4900019)', () => {
    const lat = 42.002058;
    const lon = -5.675561;
    const mov = makeAntenna({
      op: 'movistar',
      gid: '4900019',
      lat,
      lon,
      concesiones: [{ ref: 'ZA-2100001', freq: '778.00 - 788.00' }],
    });
    const digi = makeAntenna({
      op: 'digi',
      gid: '4900019',
      lat,
      lon,
      concesiones: [{ ref: 'ZA-2500002', freq: '3500.00 - 3520.00' }],
    });
    const orange = makeAntenna({
      op: 'orange',
      gid: 'CYLR7018H',
      lat,
      lon,
      concesiones: [
        { ref: 'ZA-2200006', freq: '801.00 - 811.00' },
        { ref: 'ZA-2200003', freq: '1855.10 - 1879.90' },
      ],
    });
    const vodafone = makeAntenna({
      op: 'vodafone',
      gid: '93693',
      lat,
      lon,
      concesiones: [{ ref: 'ZA-2000004', freq: '842.00 - 852.00' }],
    });
    const otros = makeAntenna({
      op: 'otros',
      gid: '4900019',
      opRaw: 'DESARROLLOS URBANOS LAURENTINO CORDERO SL',
      lat,
      lon,
      concesiones: [{ ref: 'ZA-1900005', freq: '2575.00 - 2585.00' }],
    });

    const allAntenas = [vodafone, otros, orange, digi, mov];
    const colocatedSiteIndex = buildColocatedSiteIndex(
      allAntenas,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );

    // Novedad y eliminación exclusivamente para DIGI 4900019 (con antennaId vacío para forzar el fallback por codigo)
    const novedades: NovedadRecord[] = [
      makeNovedad({
        op: 'digi',
        opRaw: 'DS MOBILE NETWORKS, S.L.',
        codigo: '4900019',
        antennaId: '',
        codigoBanda: 'ZA-2500002',
        frecuencia: '3500.00 - 3520.00 MHz',
        fecha: '06/12/2026 09:00:00',
      }),
    ];
    const eliminaciones: EliminacionRecord[] = [
      makeEliminacion({
        op: 'otros',
        opRaw: 'DESARROLLOS URBANOS LAURENTINO CORDERO SL',
        codigo: '4900019',
        antennaId: '',
        codigoBanda: 'ZA-1800099',
        frecuencia: '2575.00 - 2595.00 MHz',
        fecha: '05/12/2026 00:27:05',
      }),
    ];

    const unicoDeclaredById = new Map<string, UnicoDeclaredRealAntennaMatch>([
      [
        mov.id,
        {
          antennaId: mov.id,
          op: 'movistar',
          declaredBits: 1,
          fases: [1],
          minDistanceKm: 0.012,
          entries: [],
        },
      ],
    ]);
    const rmrDeclaredById = new Map<
      string,
      RedesMuyRuralesDeclaredRealAntennaMatch
    >([
      [
        orange.id,
        {
          antennaId: orange.id,
          op: 'orange',
          declaredBits: 1,
          minDistanceKm: 0.035,
          entries: [],
        },
      ],
    ]);

    // Ruta rápida con colocatedSiteIndex (clicando en Vodafone)
    const vmIndexed = buildAntennaCardViewModel({
      antenna: vodafone,
      allAntenas,
      colocatedSiteIndex,
      novedades,
      eliminaciones,
      unicoDeclaredById,
      rmrDeclaredById,
      baseHref: 'https://lodix12.github.io/WEB-DE-ANTENAS/',
    });

    // Ruta fallback sin colocatedSiteIndex (solo allAntenas)
    const vmFallback = buildAntennaCardViewModel({
      antenna: vodafone,
      allAntenas,
      novedades,
      eliminaciones,
      unicoDeclaredById,
      rmrDeclaredById,
      baseHref: 'https://lodix12.github.io/WEB-DE-ANTENAS/',
    });

    for (const vm of [vmIndexed, vmFallback]) {
      expect(vm.primaryAntenna.id).toBe(vodafone.id);
      expect(vm.shareUrl).toContain('gid=93693');
      expect(vm.siteMemberIds).toHaveLength(5);
      expect(vm.sections.map((s) => s.operatorKey)).toEqual([
        'movistar',
        'digi',
        'orange',
        'vodafone',
        'otros',
      ]);

      const [secMov, secDigi, secOrange, secVoda, secOtros] = vm.sections;
      // Movistar NO recibió la novedad de DIGI ni la eliminación de Otros
      expect(secMov.frequencyRows).toHaveLength(1);
      expect(secMov.frequencyRows[0].declarations[0].firstSeen).toBe('—');
      expect(secMov.unicoMatch?.fases).toEqual([1]);
      expect(secMov.rmrMatch).toBeNull();

      // DIGI SÍ recibió su novedad y NO recibió la eliminación de Otros
      expect(secDigi.frequencyRows).toHaveLength(1);
      expect(secDigi.frequencyRows[0].declarations[0].firstSeen).toBe(
        '06/12/2026',
      );
      expect(secDigi.unicoMatch).toBeNull();

      // Orange SÍ tiene su RMR independiente
      expect(secOrange.rmrMatch?.minDistanceKm).toBe(0.035);
      expect(secOrange.unicoMatch).toBeNull();

      // Vodafone limpio
      expect(secVoda.frequencyRows).toHaveLength(1);

      // Otros SÍ recibió su eliminación y NO la novedad de DIGI
      expect(secOtros.frequencyRows).toHaveLength(2);
      expect(secOtros.frequencyRows[0].hasActive).toBe(false);
      expect(secOtros.frequencyRows[0].declarations[0].code).toBe('ZA-1800099');
      expect(secOtros.frequencyRows[1].hasActive).toBe(true);
    }
  });

  it('mantiene aislados los Carteles 5G de macros cercanos < 18 m y resuelve objetos clonados con colocatedSiteIndex', () => {
    const cartel5g = makeAntenna({
      op: 'movistar',
      gid: '1500555',
      lat: 43.362343,
      lon: -8.41154,
      concesiones: [
        { ref: 'C C -1700566', freq: '1805.10 - 1825.10' },
        { ref: 'C C -2400865', freq: '3460.00 - 3600.00' },
      ],
    });
    const orangeNearby = makeAntenna({
      op: 'orange',
      gid: 'GALR9001A',
      lat: 43.362343,
      lon: -8.41154,
      concesiones: [{ ref: 'C C -2300100', freq: '1855.10 - 1879.90' }],
    });
    const allAntenas = [cartel5g, orangeNearby];
    const colocatedSiteIndex = buildColocatedSiteIndex(
      allAntenas,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );

    const cartelVm = buildAntennaCardViewModel({
      antenna: { ...cartel5g }, // objeto clonado para ejercitar el fallback por id en fullSites
      allAntenas,
      colocatedSiteIndex,
    });
    expect(cartelVm.sections).toHaveLength(1);
    expect(cartelVm.sections[0].isCartel5g).toBe(true);
    expect(cartelVm.sections[0].antenna.gid).toBe('1500555');
  });
});

describe('antennaCardData — regresiones y casos límite (Ronda 2)', () => {
  it('usa clave compuesta (código, frecuencia): un mismo código activo en freq A NO suprime su eliminación en freq B y preserva múltiples frecuencias eliminadas con el mismo código', () => {
    // Subcaso A: mismo código activo en 935.10 - 949.90 y eliminado en 1805.10 - 1825.10
    const antMixed = makeAntenna({
      op: 'movistar',
      gid: '2809901',
      concesiones: [{ ref: 'MM-2000001', freq: '935.10 - 949.90' }],
    });
    const vmMixed = buildAntennaCardViewModel({
      antenna: antMixed,
      antenasUpdatedAt: '2026-12-06T23:52:15Z',
      novedades: [
        // Novedad explícita para 1805.10 - 1825.10 NO debe contaminar la fila activa 935.10 - 949.90
        makeNovedad({
          op: 'movistar',
          codigo: '2809901',
          antennaId: antMixed.id,
          codigoBanda: 'MM-2000001',
          frecuencia: '1805.10 - 1825.10 MHz',
          scannedAt: '2026-11-20T10:00:00Z',
          fecha: '20/11/2026 11:00:00',
        }),
      ],
      eliminaciones: [
        makeEliminacion({
          op: 'movistar',
          codigo: '2809901',
          antennaId: antMixed.id,
          codigoBanda: 'MM-2000001',
          frecuencia: '1805.10 - 1825.10 MHz',
          scannedAt: '2026-12-05T00:00:00Z',
          fecha: '05/12/2026 01:00:00',
        }),
      ],
    });
    const mixedRows = vmMixed.sections[0].frequencyRows;
    expect(mixedRows).toHaveLength(2);
    expect(mixedRows[0].normalizedFreq).toBe('935.10 - 949.90');
    expect(mixedRows[0].hasActive).toBe(true);
    expect(mixedRows[0].declarations[0].firstSeen).toBe('—');
    expect(mixedRows[1].normalizedFreq).toBe('1805.10 - 1825.10');
    expect(mixedRows[1].hasActive).toBe(false);
    expect(mixedRows[1].declarations[0].firstSeen).toBe('20/11/2026');
    expect(mixedRows[1].declarations[0].lastSeen).toBe('05/12/2026');

    // Subcaso B: dos frecuencias eliminadas distintas con idéntico código deben sobrevivir ambas en negro
    const antTwoDeleted = makeAntenna({
      op: 'movistar',
      gid: '2809902',
      concesiones: [],
    });
    const vmTwoDeleted = buildAntennaCardViewModel({
      antenna: antTwoDeleted,
      novedades: [
        // Novedad sin frecuencia explícita sigue haciendo fallback por código
        makeNovedad({
          op: 'movistar',
          codigo: '2809902',
          antennaId: antTwoDeleted.id,
          codigoBanda: 'MM-2000001',
          frecuencia: '',
          scannedAt: '2026-11-15T10:00:00Z',
          fecha: '15/11/2026 11:00:00',
        }),
      ],
      eliminaciones: [
        makeEliminacion({
          id: 'elim-f1',
          op: 'movistar',
          codigo: '2809902',
          antennaId: antTwoDeleted.id,
          codigoBanda: 'MM-2000001',
          frecuencia: '935.10 - 949.90 MHz',
          scannedAt: '2026-12-04T00:00:00Z',
          fecha: '04/12/2026 01:00:00',
        }),
        makeEliminacion({
          id: 'elim-f2',
          op: 'movistar',
          codigo: '2809902',
          antennaId: antTwoDeleted.id,
          codigoBanda: 'MM-2000001',
          frecuencia: '1805.10 - 1825.10 MHz',
          scannedAt: '2026-12-05T00:00:00Z',
          fecha: '05/12/2026 01:00:00',
        }),
      ],
    });
    const delRows = vmTwoDeleted.sections[0].frequencyRows;
    expect(delRows).toHaveLength(2);
    expect(delRows.map((r) => `${r.normalizedFreq}:${r.hasActive}`)).toEqual([
      '935.10 - 949.90:false',
      '1805.10 - 1825.10:false',
    ]);
    expect(delRows[0].declarations[0].firstSeen).toBe('15/11/2026');
    expect(delRows[0].declarations[0].lastSeen).toBe('04/12/2026');
    expect(delRows[1].declarations[0].lastSeen).toBe('05/12/2026');
  });

  it('deduplica cronológicamente usando fecha cuando scannedAt está vacío y hace fallback a scannedAt si fecha solo tiene espacios', () => {
    const ant = makeAntenna({
      op: 'movistar',
      gid: '2809903',
      concesiones: [
        { ref: 'MM-2500002', freq: '1805.10 - 1825.10' },
        { ref: 'MM-2500003', freq: '2110.00 - 2125.00' },
      ],
    });
    const vm = buildAntennaCardViewModel({
      antenna: ant,
      antenasUpdatedAt: '2026-12-06T23:52:15Z',
      novedades: [
        // Sin scannedAt: debe ganar la fecha más temprana (01/12/2026 < 06/12/2026)
        makeNovedad({
          id: 'nov-fecha-later',
          op: 'movistar',
          codigo: '2809903',
          antennaId: ant.id,
          codigoBanda: 'MM-2500002',
          frecuencia: '1805.10 - 1825.10 MHz',
          scannedAt: '',
          fecha: '06/12/2026 10:00:00',
        }),
        makeNovedad({
          id: 'nov-fecha-earlier',
          op: 'movistar',
          codigo: '2809903',
          antennaId: ant.id,
          codigoBanda: 'MM-2500002',
          frecuencia: '1805.10 - 1825.10 MHz',
          scannedAt: '',
          fecha: '01/12/2026 10:00:00',
        }),
        // fecha con espacios en blanco debe caer a scannedAt
        makeNovedad({
          id: 'nov-blank-fecha',
          op: 'movistar',
          codigo: '2809903',
          antennaId: ant.id,
          codigoBanda: 'MM-2500003',
          frecuencia: '2110.00 - 2125.00 MHz',
          scannedAt: '2026-12-04T12:00:00Z',
          fecha: '   ',
        }),
      ],
      eliminaciones: [
        // Sin scannedAt: debe ganar la fecha de eliminación más reciente (05/12/2026 > 02/12/2026)
        makeEliminacion({
          id: 'elim-fecha-earlier',
          op: 'movistar',
          codigo: '2809903',
          antennaId: ant.id,
          codigoBanda: 'MM-2100001',
          frecuencia: '768.00 - 778.00 MHz',
          scannedAt: '',
          fecha: '02/12/2026 10:00:00',
        }),
        makeEliminacion({
          id: 'elim-fecha-later',
          op: 'movistar',
          codigo: '2809903',
          antennaId: ant.id,
          codigoBanda: 'MM-2100001',
          frecuencia: '768.00 - 778.00 MHz',
          scannedAt: '',
          fecha: '05/12/2026 10:00:00',
        }),
        // fecha solo espacios debe caer a scannedAt
        makeEliminacion({
          id: 'elim-blank-fecha',
          op: 'movistar',
          codigo: '2809903',
          antennaId: ant.id,
          codigoBanda: 'MM-2200001',
          frecuencia: '800.00 - 810.00 MHz',
          scannedAt: '2026-12-03T12:00:00Z',
          fecha: '   ',
        }),
      ],
    });

    const rows = vm.sections[0].frequencyRows;
    expect(rows.map((r) => r.normalizedFreq)).toEqual([
      '768.00 - 778.00',
      '800.00 - 810.00',
      '1805.10 - 1825.10',
      '2110.00 - 2125.00',
    ]);
    expect(rows[0].declarations[0].lastSeen).toBe('05/12/2026');
    expect(rows[0].declarations[0].sortTimestamp).toBe(
      '2026-12-05T09:00:00.000Z',
    );
    expect(rows[1].declarations[0].lastSeen).toBe('03/12/2026');
    expect(rows[2].declarations[0].firstSeen).toBe('01/12/2026');
    expect(rows[2].declarations[0].sortTimestamp).toBe(
      '2026-12-01T09:00:00.000Z',
    );
    expect(rows[3].declarations[0].firstSeen).toBe('04/12/2026');
  });

  it('formatSpanishDateDDMMYYYY rechaza fechas de calendario imposibles y parsea días/meses españoles de 1 dígito sin inversión US', () => {
    expect(formatSpanishDateDDMMYYYY('99/99/2026')).toBe('—');
    expect(formatSpanishDateDDMMYYYY('31/02/2026')).toBe('—');
    expect(formatSpanishDateDDMMYYYY('29/02/2025')).toBe('—');
    expect(formatSpanishDateDDMMYYYY('29/02/2024')).toBe('29/02/2024');
    expect(formatSpanishDateDDMMYYYY('2026-99-99')).toBe('—');
    expect(formatSpanishDateDDMMYYYY('2026-02-31')).toBe('—');
    expect(formatSpanishDateDDMMYYYY('2026-02-31T00:00:00Z')).toBe('—');
    expect(formatSpanishDateDDMMYYYY('5/12/2026')).toBe('05/12/2026');
    expect(formatSpanishDateDDMMYYYY('5/2/2026 9:05:00')).toBe('05/02/2026');
  });

  it('tolera opRaw/gid/id ausentes en runtime sin lanzar excepciones', () => {
    const otrosMissingRaw = makeAntenna({
      op: 'otros',
      gid: 'OTR-UNDEF',
      opRaw: undefined as unknown as string,
      concesiones: [],
    });
    const vm = buildAntennaCardViewModel({ antenna: otrosMissingRaw });
    expect(vm.sections[0].displayName).toBe('OTROS');

    const sorted = sortSharedSiteMembers([
      makeAntenna({
        op: 'otros',
        gid: undefined as unknown as string,
        id: undefined as unknown as string,
      }),
      makeAntenna({ op: 'movistar', gid: '1001' }),
    ]);
    expect(sorted[0].op).toBe('movistar');

    expect(
      getAntennaShareUrl(
        {
          gid: undefined as unknown as string,
          id: undefined as unknown as string,
        },
        '',
      ),
    ).toBe('#/?gid=&id=');
  });

  it('deduplica concesiones activas con variantes de espacios en el código y unifica comas decimales, negativos, GHz no-26GHz y coordenadas no finitas', () => {
    // Variantes de espacios en código activo + coma decimal en frecuencia
    expect(normalizeFrequencyRange('935,10 - 949,90 MHz')).toBe(
      '935.10 - 949.90',
    );
    expect(normalizeFrequencyRange('-100 - 200')).toBe('-100 - 200');
    expect(getFrequencySortMhz('-100 - 200')).toBe(Number.POSITIVE_INFINITY);
    expect(getFrequencySortMhz('100 - -200')).toBe(Number.POSITIVE_INFINITY);
    expect(isMmWave26GhzRange('-26.5 GHz')).toBe(false);
    expect(getFrequencySortMhz('3.50 - 3.60 GHz')).toBe(3500);
    expect(getFrequencySortMhz('25.70 - 26.70')).toBe(25700);

    expect(getGoogleMapsPinUrl(Number.NaN, -3.7)).toBe('');
    expect(getGoogleMapsPinUrl(40.4, Number.POSITIVE_INFINITY)).toBe('');
    expect(getStreetViewUrl(Number.NaN, Number.NaN)).toBe('');

    const ant = makeAntenna({
      op: 'movistar',
      gid: '2809904',
      lat: Number.NaN,
      lon: Number.NaN,
      concesiones: [
        { ref: 'MM-2000001', freq: '935.10 - 949.90' },
        { ref: 'M M -2000001', freq: '935,10 - 949,90' },
        // Mismo año 2024: 3.50 - 3.60 GHz debe ordenar DESPUÉS de 700 MHz (3500 > 758)
        { ref: 'MM-2400001', freq: '3.50 - 3.60 GHz' },
        { ref: 'MM-2400002', freq: '758.00 - 768.00 MHz' },
      ],
    });
    const vm = buildAntennaCardViewModel({ antenna: ant });
    expect(vm.googleMapsUrl).toBe('');
    expect(vm.streetViewUrl).toBe('');
    expect(vm.sections[0].formattedCoords).toBe('—');

    const rows = vm.sections[0].frequencyRows;
    expect(rows).toHaveLength(3);
    expect(rows[0].normalizedFreq).toBe('935.10 - 949.90');
    expect(rows[0].extraCount).toBe(0);
    expect(rows[0].declarations).toHaveLength(1);
    expect(rows[1].normalizedFreq).toBe('758.00 - 768.00');
    expect(rows[1].sortFreqMhz).toBe(758);
    expect(rows[2].normalizedFreq).toBe('3.50 - 3.60');
    expect(rows[2].sortFreqMhz).toBe(3500);
  });
});

describe('antennaCardData — regresiones y casos límite (Ronda 3)', () => {
  it('convierte fechas Europe/Madrid (invierno CET y verano CEST) a UTC real al comparar scannedAt frente a fecha', () => {
    const ant = makeAntenna({
      op: 'movistar',
      gid: '2809910',
      concesiones: [
        { ref: 'MM-2500101', freq: '758.00 - 768.00' },
        { ref: 'MM-2500102', freq: '1805.10 - 1825.10' },
      ],
    });

    // Invierno CET (UTC+1):
    // A: 05/12/2026 00:10:00 CET = 2026-12-04T23:10:00Z
    // B: 04/12/2026 23:40:00 CET = 2026-12-04T22:40:00Z (30 min ANTES)
    const winterNovA = makeNovedad({
      id: 'w-nov-a',
      op: 'movistar',
      codigo: '2809910',
      antennaId: ant.id,
      codigoBanda: 'MM-2500101',
      frecuencia: '758.00 - 768.00 MHz',
      scannedAt: '2026-12-04T23:10:00Z',
      fecha: '05/12/2026 00:10:00',
    });
    const winterNovB = makeNovedad({
      id: 'w-nov-b',
      op: 'movistar',
      codigo: '2809910',
      antennaId: ant.id,
      codigoBanda: 'MM-2500101',
      frecuencia: '758.00 - 768.00 MHz',
      scannedAt: '',
      fecha: '04/12/2026 23:40:00',
    });
    const winterElimA = makeEliminacion({
      id: 'w-elim-a',
      op: 'movistar',
      codigo: '2809910',
      antennaId: ant.id,
      codigoBanda: 'MM-2100101',
      frecuencia: '935.10 - 949.90 MHz',
      scannedAt: '2026-12-04T23:10:00Z',
      fecha: '05/12/2026 00:10:00',
    });
    const winterElimB = makeEliminacion({
      id: 'w-elim-b',
      op: 'movistar',
      codigo: '2809910',
      antennaId: ant.id,
      codigoBanda: 'MM-2100101',
      frecuencia: '935.10 - 949.90 MHz',
      scannedAt: '',
      fecha: '04/12/2026 23:40:00',
    });

    // Verano CEST (UTC+2):
    // A: 18/07/2026 00:15:00 CEST = 2026-07-17T22:15:00Z
    // B: 17/07/2026 23:30:00 CEST = 2026-07-17T21:30:00Z (45 min ANTES)
    const summerNovA = makeNovedad({
      id: 's-nov-a',
      op: 'movistar',
      codigo: '2809910',
      antennaId: ant.id,
      codigoBanda: 'MM-2500102',
      frecuencia: '1805.10 - 1825.10 MHz',
      scannedAt: '2026-07-17T22:15:00Z',
      fecha: '18/07/2026 00:15:00',
    });
    const summerNovB = makeNovedad({
      id: 's-nov-b',
      op: 'movistar',
      codigo: '2809910',
      antennaId: ant.id,
      codigoBanda: 'MM-2500102',
      frecuencia: '1805.10 - 1825.10 MHz',
      scannedAt: '',
      fecha: '17/07/2026 23:30:00',
    });
    const summerElimA = makeEliminacion({
      id: 's-elim-a',
      op: 'movistar',
      codigo: '2809910',
      antennaId: ant.id,
      codigoBanda: 'MM-2200102',
      frecuencia: '2110.00 - 2125.00 MHz',
      scannedAt: '2026-07-17T22:15:00Z',
      fecha: '18/07/2026 00:15:00',
    });
    const summerElimB = makeEliminacion({
      id: 's-elim-b',
      op: 'movistar',
      codigo: '2809910',
      antennaId: ant.id,
      codigoBanda: 'MM-2200102',
      frecuencia: '2110.00 - 2125.00 MHz',
      scannedAt: '',
      fecha: '17/07/2026 23:30:00',
    });

    // Probar ambos órdenes de entrada para garantizar simetría determinista
    for (const [novs, elims] of [
      [
        [winterNovA, winterNovB, summerNovA, summerNovB],
        [winterElimA, winterElimB, summerElimA, summerElimB],
      ],
      [
        [winterNovB, winterNovA, summerNovB, summerNovA],
        [winterElimB, winterElimA, summerElimB, summerElimA],
      ],
    ] as const) {
      const vm = buildAntennaCardViewModel({
        antenna: ant,
        antenasUpdatedAt: '2026-12-06T23:52:15Z',
        novedades: novs,
        eliminaciones: elims,
      });

      const byFreq = new Map(
        vm.sections[0].frequencyRows.map((row) => [row.normalizedFreq, row]),
      );

      // Invierno CET: novedades elige la más antigua (04/12/2026), eliminaciones la más reciente (05/12/2026)
      const winterActive = byFreq.get('758.00 - 768.00')!.declarations[0];
      expect(winterActive.firstSeen).toBe('04/12/2026');
      expect(winterActive.sortTimestamp).toBe('2026-12-04T22:40:00.000Z');

      const winterDeleted = byFreq.get('935.10 - 949.90')!.declarations[0];
      expect(winterDeleted.lastSeen).toBe('05/12/2026');
      expect(winterDeleted.sortTimestamp).toBe('2026-12-04T23:10:00.000Z');

      // Verano CEST: novedades elige la más antigua (17/07/2026), eliminaciones la más reciente (18/07/2026)
      const summerActive = byFreq.get('1805.10 - 1825.10')!.declarations[0];
      expect(summerActive.firstSeen).toBe('17/07/2026');
      expect(summerActive.sortTimestamp).toBe('2026-07-17T21:30:00.000Z');

      const summerDeleted = byFreq.get('2110.00 - 2125.00')!.declarations[0];
      expect(summerDeleted.lastSeen).toBe('18/07/2026');
      expect(summerDeleted.sortTimestamp).toBe('2026-07-17T22:15:00.000Z');
    }
  });

  it('valida estrictamente segmentos numéricos en parseRangeNumericBounds rechazando NaN, signos Unicode, -0 y prosa', () => {
    expect(getFrequencySortMhz('NaN - 100')).toBe(Number.POSITIVE_INFINITY);
    expect(getFrequencySortMhz('100 - NaN')).toBe(Number.POSITIVE_INFINITY);
    expect(getFrequencySortMhz('100 - –50')).toBe(Number.POSITIVE_INFINITY);
    expect(getFrequencySortMhz('–100 - 50')).toBe(Number.POSITIVE_INFINITY);
    expect(getFrequencySortMhz('100 - −50')).toBe(Number.POSITIVE_INFINITY);
    expect(getFrequencySortMhz('-0 - 10')).toBe(Number.POSITIVE_INFINITY);
    expect(getFrequencySortMhz('100 - 200 - 300')).toBe(
      Number.POSITIVE_INFINITY,
    );
    expect(getFrequencySortMhz('100-')).toBe(Number.POSITIVE_INFINITY);
    expect(getFrequencySortMhz('foo 26.5 bar')).toBe(Number.POSITIVE_INFINITY);

    expect(isMmWave26GhzRange('foo 26.5 bar')).toBe(false);
    expect(formatFrequencyDisplay('foo 26.5 bar')).toBe('foo 26.5 bar');

    // Los formatos válidos siguen parseando correctamente
    expect(getFrequencySortMhz('758.00 - 768.00')).toBe(758);
    expect(getFrequencySortMhz('758,00–768,00 MHz')).toBe(758);
    expect(getFrequencySortMhz('25.70 - 26.70 GHz')).toBe(25700);
    expect(getFrequencySortMhz('3.50 - 3.60 GHz')).toBe(3500);
    expect(getFrequencySortMhz('26.5')).toBe(26500);
    expect(getFrequencySortMhz('0 - 10')).toBe(0);
  });

  it('formatSpanishDateDDMMYYYY maneja ISO de 1 dígito sin desfase de zona horaria, rechaza horas españolas inválidas/basura y rellena años a 4 dígitos', () => {
    // Independiente de TZ del host (probado también bajo TZ=Asia/Tokyo)
    expect(formatSpanishDateDDMMYYYY('2026-2-5')).toBe('05/02/2026');
    expect(formatSpanishDateDDMMYYYY('2026-2-31')).toBe('—');

    // Horas españolas inválidas o texto residual rechazados igual que en parseComparableTimestamp
    expect(formatSpanishDateDDMMYYYY('05/12/2026 99:99:99')).toBe('—');
    expect(formatSpanishDateDDMMYYYY('05/12/2026 24:00:00')).toBe('—');
    expect(formatSpanishDateDDMMYYYY('05/12/2026 garbage')).toBe('—');
    expect(formatSpanishDateDDMMYYYY('05/12/2026 12:30')).toBe('05/12/2026');

    // Año con menos de 4 dígitos desde Intl.DateTimeFormat rellenado con ceros
    expect(formatSpanishDateDDMMYYYY('0099-12-05T12:00:00Z')).toBe(
      '05/12/0099',
    );

    // Consistencia en cruce histórico: fecha corrupta cae limpiamente a scannedAt
    const ant = makeAntenna({
      op: 'movistar',
      gid: '2809911',
      concesiones: [{ ref: 'MM-2500999', freq: '758.00 - 768.00' }],
    });
    const vm = buildAntennaCardViewModel({
      antenna: ant,
      novedades: [
        makeNovedad({
          op: 'movistar',
          codigo: '2809911',
          antennaId: ant.id,
          codigoBanda: 'MM-2500999',
          frecuencia: '758.00 - 768.00 MHz',
          fecha: '05/12/2026 99:99:99',
          scannedAt: '2026-12-04T10:00:00Z',
        }),
      ],
      eliminaciones: [
        makeEliminacion({
          op: 'movistar',
          codigo: '2809911',
          antennaId: ant.id,
          codigoBanda: 'MM-2000999',
          frecuencia: '935.10 - 949.90 MHz',
          fecha: '05/12/2026 garbage',
          scannedAt: '2026-12-04T10:00:00Z',
        }),
      ],
    });
    const byFreq = new Map(
      vm.sections[0].frequencyRows.map((row) => [row.normalizedFreq, row]),
    );
    expect(byFreq.get('758.00 - 768.00')!.declarations[0].firstSeen).toBe(
      '04/12/2026',
    );
    expect(byFreq.get('758.00 - 768.00')!.declarations[0].sortTimestamp).toBe(
      '2026-12-04T10:00:00.000Z',
    );
    expect(byFreq.get('935.10 - 949.90')!.declarations[0].lastSeen).toBe(
      '04/12/2026',
    );
    expect(byFreq.get('935.10 - 949.90')!.declarations[0].sortTimestamp).toBe(
      '2026-12-04T10:00:00.000Z',
    );
  });
});

function makeSectionWithCodes(
  gids: readonly string[],
  op: AntennaRecord['op'] = 'movistar',
): OperatorSectionViewModel {
  const antenna = makeAntenna({
    op,
    gid: gids[0] ?? '',
    mergedGids: gids.length > 0 ? [...gids] : undefined,
  });
  return {
    antenna,
    operatorKey: op,
    displayName: op.toUpperCase(),
    brandColor: '#0066CC',
    brandColorMuted: '#004E9E',
    isCartel5g: false,
    isMicro: false,
    isEliminated: false,
    eliminatedDate: null,
    formattedAddress: 'CL MAYOR, 1 · MADRID (MADRID)',
    formattedCoords: '40.416775, -3.703790',
    antennaCodes: gids.map((gid) => ({
      gid,
      mineturUrl: getDetalleEstacionUrl({ gid }),
    })),
    concesionesState: 'empty',
    frequencyRows: [],
    unicoMatch: null,
    rmrMatch: null,
  };
}

describe('antennaCardData — enlaces externos de AntenasMóviles.es', () => {
  it('isCollisionProneAntenasMovilesCode detecta códigos numéricos con cero inicial o <= 5 dígitos y descarta alfanuméricos', () => {
    // Alfanuméricos nunca colisionan (incluso con ceros iniciales o cortos)
    expect(isCollisionProneAntenasMovilesCode('MADR0406A')).toBe(false);
    expect(isCollisionProneAntenasMovilesCode('GALR0403B')).toBe(false);
    expect(isCollisionProneAntenasMovilesCode('000013A')).toBe(false);
    expect(isCollisionProneAntenasMovilesCode('A1')).toBe(false);
    expect(isCollisionProneAntenasMovilesCode('  madr01  ')).toBe(false);

    // Puramente numéricos con cero inicial o <= 5 dígitos sí colisionan
    expect(isCollisionProneAntenasMovilesCode('000013')).toBe(true);
    expect(isCollisionProneAntenasMovilesCode('0144693')).toBe(true);
    expect(isCollisionProneAntenasMovilesCode('000000')).toBe(true);
    expect(isCollisionProneAntenasMovilesCode('0')).toBe(true);
    expect(isCollisionProneAntenasMovilesCode('13')).toBe(true);
    expect(isCollisionProneAntenasMovilesCode('1')).toBe(true);
    expect(isCollisionProneAntenasMovilesCode('12345')).toBe(true);
    expect(isCollisionProneAntenasMovilesCode('93693')).toBe(true);
    expect(isCollisionProneAntenasMovilesCode('  0144693  ')).toBe(true);
    expect(isCollisionProneAntenasMovilesCode('  40440  ')).toBe(true);

    // Numéricos >= 6 dígitos sin cero inicial NO colisionan
    expect(isCollisionProneAntenasMovilesCode('144693')).toBe(false);
    expect(isCollisionProneAntenasMovilesCode('214722')).toBe(false);
    expect(isCollisionProneAntenasMovilesCode('2805866')).toBe(false);
    expect(isCollisionProneAntenasMovilesCode('  1500555  ')).toBe(false);

    // Otros formatos / vacíos / runtime no-string
    expect(isCollisionProneAntenasMovilesCode('123-45')).toBe(false);
    expect(isCollisionProneAntenasMovilesCode('')).toBe(false);
    expect(isCollisionProneAntenasMovilesCode('   ')).toBe(false);
    expect(
      isCollisionProneAntenasMovilesCode(undefined as unknown as string),
    ).toBe(false);
  });

  it('getAntenasMovilesBetaUrl codifica el parámetro sitio y devuelve vacío si no hay código', () => {
    expect(getAntenasMovilesBetaUrl('2805866')).toBe(
      'https://beta.antenasmoviles.es/?sitio=2805866',
    );
    expect(getAntenasMovilesBetaUrl('MADR0406A')).toBe(
      'https://beta.antenasmoviles.es/?sitio=MADR0406A',
    );
    expect(getAntenasMovilesBetaUrl('000013')).toBe(
      'https://beta.antenasmoviles.es/?sitio=000013',
    );
    expect(getAntenasMovilesBetaUrl('  MADR 0406A/1  ')).toBe(
      'https://beta.antenasmoviles.es/?sitio=MADR%200406A%2F1',
    );
    expect(getAntenasMovilesBetaUrl('')).toBe('');
    expect(getAntenasMovilesBetaUrl('   ')).toBe('');
    expect(getAntenasMovilesBetaUrl(undefined as unknown as string)).toBe('');
  });

  it('getAntenasMovilesMapUrl construye la URL estable #19/lat/lon y valida coordenadas finitas', () => {
    expect(getAntenasMovilesMapUrl(40.416775, -3.70379)).toBe(
      'https://antenasmoviles.es/#19/40.416775/-3.70379',
    );
    expect(getAntenasMovilesMapUrl(0, 0)).toBe(
      'https://antenasmoviles.es/#19/0/0',
    );
    expect(getAntenasMovilesMapUrl(Number.NaN, -3.70379)).toBe('');
    expect(getAntenasMovilesMapUrl(40.416775, Number.POSITIVE_INFINITY)).toBe(
      '',
    );
    expect(getAntenasMovilesMapUrl(Number.NEGATIVE_INFINITY, -3.70379)).toBe(
      '',
    );
  });

  it('selectAntenasMovilesSiteCode aplica prioridad exacta entre gid principal, mergedGids y secciones co-localizadas', () => {
    // 1. Preserva primaryAntenna.gid si es inequívoco (numérico >= 6 sin cero inicial o alfanumérico),
    // incluso aunque otra operadora co-localizada tenga un código alfanumérico
    expect(
      selectAntenasMovilesSiteCode({ gid: '2805866' }, [
        makeSectionWithCodes(['2805866'], 'movistar'),
        makeSectionWithCodes(['MADR0406A'], 'orange'),
      ]),
    ).toBe('2805866');
    expect(
      selectAntenasMovilesSiteCode({ gid: '  MADR0406A  ' }, [
        makeSectionWithCodes(['2805866'], 'movistar'),
        makeSectionWithCodes(['MADR0406A'], 'orange'),
      ]),
    ).toBe('MADR0406A');

    // 2. Prefiere el código gemelo inequívoco en mergedGids de la misma operadora antes que otras secciones
    expect(
      selectAntenasMovilesSiteCode(
        { gid: '0144693', mergedGids: ['0144693', '144693'] },
        [
          makeSectionWithCodes(['0144693', '144693'], 'movistar'),
          makeSectionWithCodes(['MADR0406A'], 'orange'),
        ],
      ),
    ).toBe('144693');

    // 3. Si primaryAntenna.gid colisiona ("000013" o "13"), prioriza alfanumérico co-localizado (Pasada 1)
    // incluso si aparece en una sección posterior a un numérico inequívoco
    expect(
      selectAntenasMovilesSiteCode({ gid: '000013' }, [
        makeSectionWithCodes(['000013'], 'movistar'),
        makeSectionWithCodes(['2805866'], 'digi'),
        makeSectionWithCodes(['MADR0406A'], 'orange'),
      ]),
    ).toBe('MADR0406A');

    // 4. Si no hay alfanumérico co-localizado, cae a numérico inequívoco co-localizado (Pasada 2)
    expect(
      selectAntenasMovilesSiteCode({ gid: '13' }, [
        makeSectionWithCodes(['2805866'], 'movistar'),
        makeSectionWithCodes(['13'], 'vodafone'),
      ]),
    ).toBe('2805866');

    // 5. Si todos los códigos disponibles son propensos a colisión, conserva primaryAntenna.gid
    expect(
      selectAntenasMovilesSiteCode({ gid: '000013' }, [
        makeSectionWithCodes(['000013'], 'movistar'),
        makeSectionWithCodes(['93693'], 'vodafone'),
      ]),
    ).toBe('000013');
    expect(
      selectAntenasMovilesSiteCode({ gid: '000013' }, [
        makeSectionWithCodes(['000013'], 'movistar'),
      ]),
    ).toBe('000013');

    // 6. primaryAntenna.gid vacío/espacios/undefined: cae al mejor código co-localizado o ""
    expect(
      selectAntenasMovilesSiteCode({ gid: '   ' }, [
        makeSectionWithCodes([''], 'movistar'),
        makeSectionWithCodes(['MADR0406A'], 'orange'),
      ]),
    ).toBe('MADR0406A');
    expect(
      selectAntenasMovilesSiteCode({ gid: '' }, [
        makeSectionWithCodes(['2805866'], 'movistar'),
      ]),
    ).toBe('2805866');
    expect(
      selectAntenasMovilesSiteCode({ gid: '' }, [
        makeSectionWithCodes(['000013'], 'movistar'),
      ]),
    ).toBe('000013');
    expect(
      selectAntenasMovilesSiteCode(
        { gid: undefined as unknown as string },
        [makeSectionWithCodes(['   '], 'movistar')],
      ),
    ).toBe('');
    expect(selectAntenasMovilesSiteCode({ gid: '' }, [])).toBe('');
  });

  it('buildAntennaCardViewModel integra antenasMovilesSiteCode, antenasMovilesBetaUrl y antenasMovilesMapUrl con coordenadas del emplazamiento', () => {
    // Caso A: primary inequívoco co-localizado con alfanumérico (preserva primary y usa centroide del sitio)
    const movUnambiguous = makeAntenna({
      op: 'movistar',
      gid: '2805866',
      lat: 40.41677,
      lon: -3.70379,
    });
    const orangeShared = makeAntenna({
      op: 'orange',
      gid: 'MADR0406A',
      lat: 40.41679,
      lon: -3.70381,
    });
    const sharedAll = [movUnambiguous, orangeShared];
    const sharedIndex = buildColocatedSiteIndex(
      sharedAll,
      MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
    );

    const vmUnambiguous = buildAntennaCardViewModel({
      antenna: movUnambiguous,
      allAntenas: sharedAll,
      colocatedSiteIndex: sharedIndex,
    });
    expect(vmUnambiguous.antenasMovilesSiteCode).toBe('2805866');
    expect(vmUnambiguous.antenasMovilesBetaUrl).toBe(
      'https://beta.antenasmoviles.es/?sitio=2805866',
    );
    expect(vmUnambiguous.antenasMovilesMapUrl).toBe(
      `https://antenasmoviles.es/#19/${vmUnambiguous.siteLat}/${vmUnambiguous.siteLon}`,
    );

    // Caso B: mergedGids en misma operadora ("0144693" -> "144693") gana incluso con Orange co-localizada
    const movMergedTwin = makeAntenna({
      op: 'movistar',
      gid: '0144693',
      mergedGids: ['0144693', '144693'],
      lat: 40.416775,
      lon: -3.70379,
    });
    const orangeWithTwin = makeAntenna({
      op: 'orange',
      gid: 'MADR0406A',
      lat: 40.416775,
      lon: -3.70379,
    });
    const vmTwin = buildAntennaCardViewModel({
      antenna: movMergedTwin,
      allAntenas: [movMergedTwin, orangeWithTwin],
    });
    expect(vmTwin.antenasMovilesSiteCode).toBe('144693');
    expect(vmTwin.antenasMovilesBetaUrl).toBe(
      'https://beta.antenasmoviles.es/?sitio=144693',
    );

    // Caso C: Movistar "000013" + DIGI "2805866" + Orange "MADR0406A" -> elige "MADR0406A"
    const movLeadingZero = makeAntenna({
      op: 'movistar',
      gid: '000013',
      lat: 40.416775,
      lon: -3.70379,
    });
    const digiNumeric = makeAntenna({
      op: 'digi',
      gid: '2805866',
      lat: 40.416775,
      lon: -3.70379,
    });
    const vmFallbackAlpha = buildAntennaCardViewModel({
      antenna: movLeadingZero,
      allAntenas: [movLeadingZero, digiNumeric, orangeWithTwin],
    });
    expect(vmFallbackAlpha.antenasMovilesSiteCode).toBe('MADR0406A');
    expect(vmFallbackAlpha.antenasMovilesBetaUrl).toBe(
      'https://beta.antenasmoviles.es/?sitio=MADR0406A',
    );

    // Caso D: Vodafone "13" + DIGI "2805866" (sin alfanumérico) -> cae a "2805866"
    const vodaShort = makeAntenna({
      op: 'vodafone',
      gid: '13',
      lat: 40.416775,
      lon: -3.70379,
    });
    const vmFallbackNum = buildAntennaCardViewModel({
      antenna: vodaShort,
      allAntenas: [vodaShort, digiNumeric],
    });
    expect(vmFallbackNum.antenasMovilesSiteCode).toBe('2805866');
    expect(vmFallbackNum.antenasMovilesBetaUrl).toBe(
      'https://beta.antenasmoviles.es/?sitio=2805866',
    );

    // Caso E: estación solitaria "000013" conserva su propio código
    const vmSoloCollision = buildAntennaCardViewModel({
      antenna: movLeadingZero,
    });
    expect(vmSoloCollision.antenasMovilesSiteCode).toBe('000013');
    expect(vmSoloCollision.antenasMovilesBetaUrl).toBe(
      'https://beta.antenasmoviles.es/?sitio=000013',
    );
    expect(vmSoloCollision.antenasMovilesMapUrl).toBe(
      'https://antenasmoviles.es/#19/40.416775/-3.70379',
    );

    // Caso F: primaryAntenna.gid vacío -> cae a co-localizada o devuelve "" (manteniendo URL del mapa)
    const movEmptyGid = makeAntenna({
      op: 'movistar',
      gid: '',
      id: 'TELEFONICA - EMPTY',
      lat: 40.416775,
      lon: -3.70379,
    });
    const vmEmptyShared = buildAntennaCardViewModel({
      antenna: movEmptyGid,
      allAntenas: [movEmptyGid, orangeWithTwin],
    });
    expect(vmEmptyShared.antenasMovilesSiteCode).toBe('MADR0406A');
    expect(vmEmptyShared.antenasMovilesBetaUrl).toBe(
      'https://beta.antenasmoviles.es/?sitio=MADR0406A',
    );

    const vmEmptySolo = buildAntennaCardViewModel({
      antenna: movEmptyGid,
    });
    expect(vmEmptySolo.antenasMovilesSiteCode).toBe('');
    expect(vmEmptySolo.antenasMovilesBetaUrl).toBe('');
    expect(vmEmptySolo.antenasMovilesMapUrl).toBe(
      'https://antenasmoviles.es/#19/40.416775/-3.70379',
    );

    // Caso G: coordenadas no finitas vacían antenasMovilesMapUrl sin perder antenasMovilesBetaUrl
    const nanCoords = makeAntenna({
      op: 'movistar',
      gid: '2805866',
      lat: Number.NaN,
      lon: Number.POSITIVE_INFINITY,
    });
    const vmNanCoords = buildAntennaCardViewModel({ antenna: nanCoords });
    expect(vmNanCoords.antenasMovilesSiteCode).toBe('2805866');
    expect(vmNanCoords.antenasMovilesBetaUrl).toBe(
      'https://beta.antenasmoviles.es/?sitio=2805866',
    );
    expect(vmNanCoords.antenasMovilesMapUrl).toBe('');
  });
});

describe('antennaCardData — antenas eliminadas (modo cementerio)', () => {
  it('construye la sección de una antena eliminada individual con fecha más reciente, solo frecuencias eliminadas, sin badges falsos y URL de compartir por coordenadas', () => {
    const eliminatedStation = makeAntenna({
      op: 'movistar',
      gid: '3800418',
      lat: 28.463629,
      lon: -16.251847,
      dir: '',
      mun: 'SANTA CRUZ DE TENERIFE',
      prov: 'SANTA CRUZ DE TENERIFE',
      concesiones: [],
      bandas: ['1800 MHz', '3500 MHz'],
      frecuencias: ['1805.10 - 1825.10', '3460.00 - 3600.00'],
      eliminated: true,
      eliminatedFecha: '01/12/2026 00:00:00',
      eliminatedScannedAt: '2026-11-30T23:00:00Z',
    });

    const novedades: NovedadRecord[] = [
      makeNovedad({
        id: 'nov-3800418-1',
        op: 'movistar',
        codigo: '3800418',
        antennaId: eliminatedStation.id,
        codigoBanda: 'T F -1900101',
        frecuencia: '1805.10 - 1825.10 MHz',
        scannedAt: '2026-11-10T10:00:00Z',
        fecha: '10/11/2026 11:00:00',
      }),
    ];

    const eliminaciones: EliminacionRecord[] = [
      // Dos registros tipo 'antena': debe conservar el más reciente (03/12/2026)
      makeEliminacion({
        id: 'elim-ant-older',
        tipo: 'antena',
        op: 'movistar',
        codigo: '3800418',
        antennaId: eliminatedStation.id,
        codigoBanda: '',
        frecuencia: '',
        scannedAt: '2026-12-01T23:10:00Z',
        fecha: '02/12/2026 00:10:00',
        stillExistsInCensus: false,
      }),
      makeEliminacion({
        id: 'elim-ant-latest',
        tipo: 'antena',
        op: 'movistar',
        codigo: '3800418',
        antennaId: eliminatedStation.id,
        codigoBanda: '',
        frecuencia: '',
        scannedAt: '2026-12-02T23:25:10Z',
        fecha: '03/12/2026 00:25:10',
        stillExistsInCensus: false,
      }),
      makeEliminacion({
        id: 'elim-freq-1',
        tipo: 'frecuencia',
        op: 'movistar',
        codigo: '3800418',
        antennaId: eliminatedStation.id,
        codigoBanda: 'T F -1900101',
        frecuencia: '1805.10 - 1825.10 MHz',
        scannedAt: '2026-12-01T23:20:00Z',
        fecha: '02/12/2026 00:20:00',
        stillExistsInCensus: false,
      }),
      makeEliminacion({
        id: 'elim-freq-2',
        tipo: 'frecuencia',
        op: 'movistar',
        codigo: '3800418',
        antennaId: eliminatedStation.id,
        codigoBanda: 'T F -2400202',
        frecuencia: '3460.00 - 3600.00 MHz',
        scannedAt: '2026-12-02T23:25:10Z',
        fecha: '03/12/2026 00:25:10',
        stillExistsInCensus: false,
      }),
    ];

    const unicoDeclaredById = new Map<string, UnicoDeclaredRealAntennaMatch>([
      [
        eliminatedStation.id,
        {
          antennaId: eliminatedStation.id,
          op: 'movistar',
          declaredBits: 1,
          fases: [1],
          minDistanceKm: 0.05,
          entries: [],
        },
      ],
    ]);
    const rmrDeclaredById = new Map<
      string,
      RedesMuyRuralesDeclaredRealAntennaMatch
    >([
      [
        eliminatedStation.id,
        {
          antennaId: eliminatedStation.id,
          op: 'movistar',
          declaredBits: 1,
          minDistanceKm: 0.04,
          entries: [],
        },
      ],
    ]);

    const vm = buildAntennaCardViewModel({
      antenna: eliminatedStation,
      antenasUpdatedAt: '2026-12-10T23:00:00Z',
      novedades,
      eliminaciones,
      unicoDeclaredById,
      rmrDeclaredById,
      baseHref: 'https://lodix12.github.io/WEB-DE-ANTENAS/?foo=1#/eliminaciones',
    });

    expect(vm.sections).toHaveLength(1);
    const sec = vm.sections[0];
    expect(sec.isEliminated).toBe(true);
    expect(sec.eliminatedDate).toBe('03/12/2026');
    expect(sec.isMicro).toBe(false);
    expect(sec.isCartel5g).toBe(false);
    expect(sec.unicoMatch).toBeNull();
    expect(sec.rmrMatch).toBeNull();
    expect(sec.formattedAddress).toBe(
      'SANTA CRUZ DE TENERIFE (SANTA CRUZ DE TENERIFE)',
    );
    expect(sec.antennaCodes).toEqual([
      {
        gid: '3800418',
        mineturUrl: getDetalleEstacionUrl({ gid: '3800418' }),
      },
    ]);
    expect(sec.concesionesState).toBe('ready');
    expect(sec.frequencyRows).toHaveLength(2);
    expect(sec.frequencyRows.every((row) => !row.hasActive)).toBe(true);
    expect(
      sec.frequencyRows.every((row) =>
        row.declarations.every((decl) => !decl.isActive),
      ),
    ).toBe(true);
    expect(sec.frequencyRows[0].normalizedFreq).toBe('1805.10 - 1825.10');
    expect(sec.frequencyRows[0].declarations[0]).toMatchObject({
      code: 'TF-1900101',
      year: 2019,
      isActive: false,
      antennaCorrespondence: '3800418',
      firstSeen: '10/11/2026',
      lastUpdated: '—',
      lastSeen: '02/12/2026',
    });
    expect(sec.frequencyRows[1].normalizedFreq).toBe('3460.00 - 3600.00');
    expect(sec.frequencyRows[1].declarations[0]).toMatchObject({
      code: 'TF-2400202',
      year: 2024,
      isActive: false,
      lastSeen: '03/12/2026',
    });

    // URL de compartir basada solo en coordenadas (sin gid, id ni cementerio)
    expect(vm.shareUrl).toBe(
      'https://lodix12.github.io/WEB-DE-ANTENAS/#/?lat=28.463629&lon=-16.251847',
    );
    expect(getAntennaShareUrl(eliminatedStation, '')).toBe(
      '#/?lat=28.463629&lon=-16.251847',
    );
    expect(getAntennaShareUrl(eliminatedStation, 'invalid-url')).toBe(
      '#/?lat=28.463629&lon=-16.251847',
    );
    expect(vm.shareUrl).not.toContain('gid=');
    expect(vm.shareUrl).not.toContain('id=');
    expect(vm.shareUrl).not.toContain('cementerio');

    // Enlaces externos de AntenasMóviles.es preservados
    expect(vm.antenasMovilesBetaUrl).toBe(
      'https://beta.antenasmoviles.es/?sitio=3800418',
    );
    expect(vm.antenasMovilesMapUrl).toBe(
      'https://antenasmoviles.es/#19/28.463629/-16.251847',
    );

    // Fallback a member.eliminatedFecha / eliminatedScannedAt si no se pasan filas tipo 'antena'
    const vmFallbackDate = buildAntennaCardViewModel({
      antenna: {
        ...eliminatedStation,
        eliminatedFecha: undefined,
        eliminatedScannedAt: '2026-12-06T23:45:00Z',
      },
      eliminaciones: [],
    });
    expect(vmFallbackDate.sections[0].isEliminated).toBe(true);
    expect(vmFallbackDate.sections[0].eliminatedDate).toBe('07/12/2026');
    expect(vmFallbackDate.sections[0].frequencyRows).toEqual([]);
    expect(vmFallbackDate.sections[0].concesionesState).toBe('empty');

    // Sin fecha ni filas históricas → eliminatedDate === null y concesionesState === 'empty'
    const vmNoDate = buildAntennaCardViewModel({
      antenna: makeAntenna({
        op: 'vodafone',
        gid: '9990001',
        concesiones: [{ ref: 'VF-2400001', freq: '842.00 - 852.00' }],
        eliminated: true,
      }),
      eliminaciones: [],
    });
    expect(vmNoDate.sections[0].isEliminated).toBe(true);
    expect(vmNoDate.sections[0].eliminatedDate).toBeNull();
    // Paso 2 omitido: las concesiones activas en member NO se muestran en antenas eliminadas
    expect(vmNoDate.sections[0].frequencyRows).toEqual([]);
    expect(vmNoDate.sections[0].concesionesState).toBe('empty');
    expect(vmNoDate.sections[0].isMicro).toBe(false);

    // Antena activa NO se marca como eliminada aunque haya una fila histórica tipo 'antena'
    const activeReappeared = makeAntenna({
      op: 'movistar',
      gid: '3800418',
      concesiones: [{ ref: 'TF-2500300', freq: '758.00 - 768.00' }],
    });
    const vmActive = buildAntennaCardViewModel({
      antenna: activeReappeared,
      eliminaciones,
    });
    expect(vmActive.sections[0].isEliminated).toBe(false);
    expect(vmActive.sections[0].eliminatedDate).toBeNull();
  });

  it('agrupa emplazamientos multioperador eliminados (DIGI + Movistar en mismas coordenadas) sin mezclar antenas activas cercanas ni clasificar falsamente como Micro', () => {
    const sharedLat = 40.368736;
    const sharedLon = -3.714533;
    const elimDigi = makeAntenna({
      op: 'digi',
      gid: '2800240',
      lat: sharedLat,
      lon: sharedLon,
      dir: '',
      mun: 'MADRID',
      prov: 'MADRID',
      concesiones: [],
      eliminated: true,
      eliminatedFecha: '11/12/2026 00:28:13',
      eliminatedScannedAt: '2026-12-10T23:28:13Z',
    });
    const elimMovistar = makeAntenna({
      op: 'movistar',
      gid: '2800240',
      lat: sharedLat,
      lon: sharedLon,
      dir: '',
      mun: 'MADRID',
      prov: 'MADRID',
      concesiones: [],
      eliminated: true,
      eliminatedFecha: '11/12/2026 00:28:13',
      eliminatedScannedAt: '2026-12-10T23:28:13Z',
    });
    const activeOrangeSameMast = makeAntenna({
      op: 'orange',
      gid: 'MADR0999A',
      lat: sharedLat,
      lon: sharedLon,
      concesiones: [{ ref: 'OR-2400001', freq: '1855.10 - 1879.90' }],
    });

    const eliminaciones: EliminacionRecord[] = [
      makeEliminacion({
        id: 'elim-mov-f1',
        op: 'movistar',
        codigo: '2800240',
        antennaId: elimMovistar.id,
        codigoBanda: 'MM-0900111',
        frecuencia: '935.10 - 949.90 MHz',
        scannedAt: '2026-12-10T23:28:13Z',
        fecha: '11/12/2026 00:28:13',
        stillExistsInCensus: false,
      }),
      makeEliminacion({
        id: 'elim-digi-f1',
        op: 'digi',
        codigo: '2800240',
        antennaId: elimDigi.id,
        codigoBanda: 'DG-2500555',
        frecuencia: '2640.00 - 2660.00 MHz',
        scannedAt: '2026-12-10T23:28:13Z',
        fecha: '11/12/2026 00:28:13',
        stillExistsInCensus: false,
      }),
    ];

    const vm = buildAntennaCardViewModel({
      antenna: elimDigi,
      allAntenas: [elimDigi, elimMovistar, activeOrangeSameMast],
      eliminaciones,
      baseHref: 'https://lodix12.github.io/WEB-DE-ANTENAS/',
    });

    expect(vm.sections.map((s) => s.operatorKey)).toEqual(['movistar', 'digi']);
    expect(vm.sections.every((s) => s.isEliminated)).toBe(true);
    expect(vm.sections.every((s) => s.eliminatedDate === '11/12/2026')).toBe(
      true,
    );
    expect(vm.sections.every((s) => !s.isMicro && !s.isCartel5g)).toBe(true);
    expect(vm.sections[0].frequencyRows.map((r) => r.normalizedFreq)).toEqual([
      '935.10 - 949.90',
    ]);
    expect(vm.sections[1].frequencyRows.map((r) => r.normalizedFreq)).toEqual([
      '2640.00 - 2660.00',
    ]);
    expect(vm.shareUrl).toBe(
      'https://lodix12.github.io/WEB-DE-ANTENAS/#/?lat=40.368736&lon=-3.714533',
    );
  });
});

