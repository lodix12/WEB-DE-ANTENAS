import {
  OPERATOR_META,
  OPERATOR_ORDER,
  buildSameOperatorIdentityKey,
  normalizeOperatorKeyInput,
  type AntenasDataset,
  type AntennaRecord,
  type EliminacionRecord,
  type EliminacionesDataset,
  type OperatorKey,
  type OperatorSummary,
  type ProvinceSummary,
} from '../types/antena';
import type {
  BandOption,
  ComunidadSummary,
  DerivedAntenasStructures,
  MunicipalityOption,
} from '../hooks/useAntenasData';
import { normalizeSearchText } from './formatters';
import {
  MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
  buildColocatedSiteIndex,
  type ColocatedSiteIndex,
} from './geo';
import {
  ALL_RF_BAND_CODES,
  BIT_HAS_ANY_UNKNOWN_BAND,
  BIT_N258,
  BIT_N28,
  BIT_N28_PLUS,
  RF_BAND_BITS_MASK,
  classifyCommercialBandFromFrequencyRange,
  compareFrequencyRanges,
  computeAntennaRfBandMaskRaw,
  formatRfBandMaskText,
  normalizeAntennaBandsList,
} from './rfBands';
import { getComunidadAutonomaByProvince } from './spanishProvinces';

const CEMETERY_SOURCE_URL = 'https://geoportal.minetur.gob.es/VCTEL/vcne.do';
const SPANISH_DMY_RE =
  /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;

interface ParsedDeletionTimestamp {
  epochMs: number;
  raw: string;
}

function parseDeletionTimestamp(
  scannedAt?: string,
  fecha?: string,
): ParsedDeletionTimestamp | null {
  const trimmedScannedAt =
    typeof scannedAt === 'string' ? scannedAt.trim() : '';
  if (trimmedScannedAt) {
    const parsedMs = Date.parse(trimmedScannedAt);
    if (Number.isFinite(parsedMs)) {
      return { epochMs: parsedMs, raw: trimmedScannedAt };
    }
  }

  const trimmedFecha = typeof fecha === 'string' ? fecha.trim() : '';
  if (trimmedFecha) {
    const dmyMatch = SPANISH_DMY_RE.exec(trimmedFecha);
    if (dmyMatch) {
      const day = Number(dmyMatch[1]);
      const month = Number(dmyMatch[2]);
      const year = Number(dmyMatch[3]);
      const hour = dmyMatch[4] !== undefined ? Number(dmyMatch[4]) : 0;
      const minute = dmyMatch[5] !== undefined ? Number(dmyMatch[5]) : 0;
      const second = dmyMatch[6] !== undefined ? Number(dmyMatch[6]) : 0;
      const epochMs = Date.UTC(year, month - 1, day, hour, minute, second);
      if (Number.isFinite(epochMs)) {
        return { epochMs, raw: trimmedFecha };
      }
    }
    const fallbackMs = Date.parse(trimmedFecha);
    if (Number.isFinite(fallbackMs)) {
      return { epochMs: fallbackMs, raw: trimmedFecha };
    }
  }

  return null;
}

function isLaterDeletionRecord(
  candidate: Pick<EliminacionRecord, 'scannedAt' | 'fecha'>,
  existing: Pick<EliminacionRecord, 'scannedAt' | 'fecha'>,
): boolean {
  const candTs = parseDeletionTimestamp(candidate.scannedAt, candidate.fecha);
  const existTs = parseDeletionTimestamp(existing.scannedAt, existing.fecha);
  if (candTs && existTs) {
    if (candTs.epochMs !== existTs.epochMs) {
      return candTs.epochMs > existTs.epochMs;
    }
    return candTs.raw > existTs.raw;
  }
  if (candTs !== null && existTs === null) {
    return true;
  }
  if (candTs === null && existTs !== null) {
    return false;
  }
  const candRaw =
    (typeof candidate.scannedAt === 'string' ? candidate.scannedAt.trim() : '') ||
    (typeof candidate.fecha === 'string' ? candidate.fecha.trim() : '');
  const existRaw =
    (typeof existing.scannedAt === 'string' ? existing.scannedAt.trim() : '') ||
    (typeof existing.fecha === 'string' ? existing.fecha.trim() : '');
  return candRaw !== '' && (existRaw === '' || candRaw > existRaw);
}

function normalizeEliminacionFrequencyRange(rawFreq: string): string {
  if (typeof rawFreq !== 'string') {
    return '';
  }
  const trimmed = rawFreq.trim();
  if (!trimmed) {
    return '';
  }
  return trimmed
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/\s*MHz\b/gi, '')
    .replace(/([^\s\-–—])\s*[-–—]\s*(?=\S)/g, '$1 - ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildStationDedupKey(
  trimmedAntennaId: string,
  op: OperatorKey,
  normGid: string,
): string {
  return trimmedAntennaId || `${op}::${normGid}`;
}

function isStationPresentInActiveDerived(
  id: string,
  normGid: string,
  op: OperatorKey,
  opRaw: string,
  activeDerived: DerivedAntenasStructures | null | undefined,
): boolean {
  if (!activeDerived) {
    return false;
  }
  if (id && activeDerived.byId.has(id)) {
    return true;
  }
  if (!normGid) {
    return false;
  }
  const activeEntry = activeDerived.byNormalizedGid.get(normGid);
  if (!activeEntry) {
    return false;
  }
  const activeList = Array.isArray(activeEntry) ? activeEntry : [activeEntry];
  const candidateOtrosIdentity =
    op === 'otros' ? buildSameOperatorIdentityKey({ op, opRaw }) : null;

  for (let i = 0; i < activeList.length; i++) {
    const activeRec = activeList[i];
    const activeOp =
      normalizeOperatorKeyInput(activeRec.op, activeRec.opRaw) ?? activeRec.op;
    if (activeOp !== op) {
      continue;
    }
    if (
      candidateOtrosIdentity !== null &&
      opRaw.trim() !== '' &&
      activeRec.opRaw.trim() !== '' &&
      buildSameOperatorIdentityKey(activeRec) !== candidateOtrosIdentity
    ) {
      continue;
    }
    return true;
  }

  return false;
}

interface CemeteryStationCandidate {
  stationKey: string;
  id: string;
  gid: string;
  normGid: string;
  op: OperatorKey;
  opRaw: string;
  opIdentity: string;
  lat: number;
  lon: number;
  mun: string;
  prov: string;
  eliminatedFecha: string;
  eliminatedScannedAt: string;
  sourceRow: EliminacionRecord;
  freqSet: Set<string>;
}

function pushIndexedNumber(
  map: Map<string, number[]>,
  key: string,
  value: number,
): void {
  if (!key) return;
  const list = map.get(key);
  if (list) {
    list.push(value);
  } else {
    map.set(key, [value]);
  }
}

/**
 * Construye un `AntenasDataset` sintético con todas las estaciones completamente
 * eliminadas de `eliminacionesDataset` (excluyendo bajas parciales de frecuencia,
 * registros sin coordenadas finitas y estaciones que hayan reaparecido en `activeDerived`),
 * reconstruyendo sus frecuencias y bandas históricas a partir de todos los escaneos.
 */
export function buildCemeteryAntenasDataset(
  eliminacionesDataset: EliminacionesDataset | null | undefined,
  activeDerived?: DerivedAntenasStructures | null,
): AntenasDataset | null {
  if (!eliminacionesDataset) {
    return null;
  }

  const rows = Array.isArray(eliminacionesDataset.eliminaciones)
    ? eliminacionesDataset.eliminaciones
    : [];

  // 1. Seleccionar y deduplicar filas `tipo === 'antena'` completamente eliminadas con coordenadas finitas.
  const latestStillActiveStationRow = new Map<string, EliminacionRecord>();
  const stationByKey = new Map<string, CemeteryStationCandidate>();
  const stationOrder: string[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.tipo !== 'antena') {
      continue;
    }

    const op: OperatorKey =
      normalizeOperatorKeyInput(row.op, row.opRaw) ?? 'otros';
    const opRaw = typeof row.opRaw === 'string' ? row.opRaw : '';
    const gid = typeof row.codigo === 'string' ? row.codigo.trim() : '';
    const normGid = gid.toUpperCase();
    const trimmedAntennaId =
      typeof row.antennaId === 'string' ? row.antennaId.trim() : '';
    const stationKey = buildStationDedupKey(trimmedAntennaId, op, normGid);

    if (row.stillExistsInCensus === true) {
      const prevActive = latestStillActiveStationRow.get(stationKey);
      if (!prevActive || isLaterDeletionRecord(row, prevActive)) {
        latestStillActiveStationRow.set(stationKey, row);
      }
      continue;
    }

    if (
      typeof row.lat !== 'number' ||
      !Number.isFinite(row.lat) ||
      typeof row.lon !== 'number' ||
      !Number.isFinite(row.lon)
    ) {
      continue;
    }

    const id = trimmedAntennaId || `${opRaw} - ${gid}`;
    const candidate: CemeteryStationCandidate = {
      stationKey,
      id,
      gid,
      normGid,
      op,
      opRaw,
      opIdentity: buildSameOperatorIdentityKey({ op, opRaw }),
      lat: row.lat,
      lon: row.lon,
      mun: typeof row.ubicacion === 'string' ? row.ubicacion.trim() : '',
      prov:
        typeof row.prov === 'string' && row.prov.trim()
          ? row.prov.trim()
          : 'SIN PROVINCIA',
      eliminatedFecha: typeof row.fecha === 'string' ? row.fecha : '',
      eliminatedScannedAt:
        typeof row.scannedAt === 'string' ? row.scannedAt : '',
      sourceRow: row,
      freqSet: new Set<string>(),
    };

    const existing = stationByKey.get(stationKey);
    if (!existing) {
      stationByKey.set(stationKey, candidate);
      stationOrder.push(stationKey);
    } else if (isLaterDeletionRecord(row, existing.sourceRow)) {
      stationByKey.set(stationKey, candidate);
    }
  }

  // 2. Excluir estaciones que consten de nuevo como activas (por marca más reciente o en `activeDerived`).
  const includedStations: CemeteryStationCandidate[] = [];
  const indicesByAntennaId = new Map<string, number[]>();
  const indicesByOpIdentityNormGid = new Map<string, number[]>();
  const indicesByOpNormGid = new Map<string, number[]>();

  for (let i = 0; i < stationOrder.length; i++) {
    const candidate = stationByKey.get(stationOrder[i]);
    if (!candidate) continue;

    const newerStillActive = latestStillActiveStationRow.get(
      candidate.stationKey,
    );
    if (
      newerStillActive &&
      isLaterDeletionRecord(newerStillActive, candidate.sourceRow)
    ) {
      continue;
    }

    if (
      isStationPresentInActiveDerived(
        candidate.id,
        candidate.normGid,
        candidate.op,
        candidate.opRaw,
        activeDerived,
      )
    ) {
      continue;
    }

    const idx = includedStations.length;
    includedStations.push(candidate);
    pushIndexedNumber(indicesByAntennaId, candidate.id, idx);
    if (candidate.normGid) {
      pushIndexedNumber(
        indicesByOpIdentityNormGid,
        `${candidate.opIdentity}::${candidate.normGid}`,
        idx,
      );
      pushIndexedNumber(
        indicesByOpNormGid,
        `${candidate.op}::${candidate.normGid}`,
        idx,
      );
    }
  }

  // 3. Recopilar TODAS las filas históricas `tipo === 'frecuencia'` de todos los escaneos para cada estación incluida.
  if (includedStations.length > 0) {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.tipo !== 'frecuencia') {
        continue;
      }
      const normFreq = normalizeEliminacionFrequencyRange(row.frecuencia);
      if (!normFreq) {
        continue;
      }

      const rowAntennaId =
        typeof row.antennaId === 'string' ? row.antennaId.trim() : '';
      let matchedIndices = rowAntennaId
        ? indicesByAntennaId.get(rowAntennaId)
        : undefined;

      if (!matchedIndices) {
        const rowNormCodigo =
          typeof row.codigo === 'string' ? row.codigo.trim().toUpperCase() : '';
        if (rowNormCodigo) {
          const rowOp: OperatorKey =
            normalizeOperatorKeyInput(row.op, row.opRaw) ?? 'otros';
          const rowOpRaw = typeof row.opRaw === 'string' ? row.opRaw : '';
          if (rowOp === 'otros' && rowOpRaw.trim() !== '') {
            const rowOpIdentity = buildSameOperatorIdentityKey({
              op: rowOp,
              opRaw: rowOpRaw,
            });
            matchedIndices = indicesByOpIdentityNormGid.get(
              `${rowOpIdentity}::${rowNormCodigo}`,
            );
          } else {
            matchedIndices = indicesByOpNormGid.get(
              `${rowOp}::${rowNormCodigo}`,
            );
          }
        }
      }

      if (!matchedIndices) {
        continue;
      }

      for (let m = 0; m < matchedIndices.length; m++) {
        includedStations[matchedIndices[m]].freqSet.add(normFreq);
      }
    }
  }

  // 4. Construir los registros sintéticos `AntennaRecord` y los resúmenes de operadores/provincias.
  const antenas: AntennaRecord[] = new Array<AntennaRecord>(
    includedStations.length,
  );
  const opCounts: Record<OperatorKey, number> = {
    movistar: 0,
    orange: 0,
    vodafone: 0,
    digi: 0,
    otros: 0,
  };
  const opEntities: Record<OperatorKey, Set<string>> = {
    movistar: new Set<string>(),
    orange: new Set<string>(),
    vodafone: new Set<string>(),
    digi: new Set<string>(),
    otros: new Set<string>(),
  };
  const provMap = new Map<
    string,
    { count: number; byOperator: Partial<Record<OperatorKey, number>> }
  >();

  for (let i = 0; i < includedStations.length; i++) {
    const station = includedStations[i];
    const frecuencias = Array.from(station.freqSet).sort(
      compareFrequencyRanges,
    );
    const rawBands: string[] = [];
    for (let f = 0; f < frecuencias.length; f++) {
      const band = classifyCommercialBandFromFrequencyRange(frecuencias[f]);
      if (band) {
        rawBands.push(band);
      }
    }
    const bandas = normalizeAntennaBandsList(rawBands);

    const record: AntennaRecord = {
      id: station.id,
      gid: station.gid,
      op: station.op,
      opRaw: station.opRaw,
      lat: station.lat,
      lon: station.lon,
      dir: '',
      mun: station.mun,
      prov: station.prov,
      concesiones: [],
      bandas,
      frecuencias,
      eliminated: true,
      eliminatedFecha: station.eliminatedFecha,
      eliminatedScannedAt: station.eliminatedScannedAt,
    };

    antenas[i] = record;
    opCounts[record.op] = (opCounts[record.op] ?? 0) + 1;
    if (record.opRaw) {
      opEntities[record.op].add(record.opRaw);
    }

    if (record.prov) {
      let provEntry = provMap.get(record.prov);
      if (!provEntry) {
        provEntry = { count: 0, byOperator: {} };
        provMap.set(record.prov, provEntry);
      }
      provEntry.count += 1;
      provEntry.byOperator[record.op] =
        (provEntry.byOperator[record.op] ?? 0) + 1;
    }
  }

  const operators = {} as Record<OperatorKey, OperatorSummary>;
  for (let i = 0; i < OPERATOR_ORDER.length; i++) {
    const opKey = OPERATOR_ORDER[i];
    operators[opKey] = {
      key: opKey,
      name: OPERATOR_META[opKey].name,
      count: opCounts[opKey],
      legalEntities: Array.from(opEntities[opKey]).sort((a, b) =>
        a.localeCompare(b, 'es'),
      ),
    };
  }

  const provinces: ProvinceSummary[] = Array.from(provMap.entries())
    .map(([provincia, stats]) => {
      const orderedByOp: Partial<Record<OperatorKey, number>> = {};
      for (let i = 0; i < OPERATOR_ORDER.length; i++) {
        const opKey = OPERATOR_ORDER[i];
        const count = stats.byOperator[opKey] ?? 0;
        if (count > 0) {
          orderedByOp[opKey] = count;
        }
      }
      return {
        provincia,
        count: stats.count,
        byOperator: orderedByOp,
      };
    })
    .sort(
      (a, b) =>
        b.count - a.count || a.provincia.localeCompare(b.provincia, 'es'),
    );

  return {
    updatedAt:
      typeof eliminacionesDataset.updatedAt === 'string'
        ? eliminacionesDataset.updatedAt
        : '',
    sourceUrl: CEMETERY_SOURCE_URL,
    total: antenas.length,
    crawlStats: {
      requestsCount: 0,
      durationSeconds: 0,
      gridBoxesVisited: 0,
      subdividedBoxes: 0,
      zoomParam: 0,
      delaySeconds: 0,
      bandsPopulatedCount: antenas.length,
    },
    operators,
    provinces,
    antenas,
  };
}

function buildCemeterySearchIndex(
  antenas: readonly AntennaRecord[],
  bandCodeMasks: Uint16Array,
): string[] {
  const searchIndex = new Array<string>(antenas.length);
  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];
    const antMask = bandCodeMasks[i];
    const extraGids =
      ant.mergedGids && ant.mergedGids.length > 0
        ? ant.mergedGids.join(' ')
        : '';
    const bandCodesText = formatRfBandMaskText(antMask);
    const antBandsArr = Array.isArray(ant.bandas) ? ant.bandas : [];
    const has26GhzBand = antBandsArr.includes('26 GHz');
    const hasN258Code = (antMask & BIT_N258) !== 0;
    const bandsText = has26GhzBand
      ? `${antBandsArr.join(' ')} 26ghz`
      : hasN258Code
        ? `${antBandsArr.join(' ')} 26 ghz 26ghz`.trim()
        : antBandsArr.join(' ');
    const freqsText = (ant.frecuencias ?? []).join(' ');
    const concesionesText =
      ant.concesiones && ant.concesiones.length > 0
        ? ant.concesiones.map((c) => `${c.ref} ${c.freq}`).join(' ')
        : '';
    searchIndex[i] = normalizeSearchText(
      bandCodesText
        ? `${ant.gid} ${extraGids} ${ant.mun} ${ant.prov} ${ant.dir} ${ant.opRaw} ${ant.op} ${bandsText} ${freqsText} ${concesionesText} ${bandCodesText}`
        : `${ant.gid} ${extraGids} ${ant.mun} ${ant.prov} ${ant.dir} ${ant.opRaw} ${ant.op} ${bandsText} ${freqsText} ${concesionesText}`,
    );
  }
  return searchIndex;
}

/**
 * Construye `DerivedAntenasStructures` directamente desde `EliminacionesDataset` sin
 * ejecutar fusión de misma operadora ni clasificación de Carteles 5G / Micros, de modo
 * que las antenas eliminadas mantengan íntegros sus códigos, metadatos `eliminated*` y
 * compatibilidad total con `filterAntenas`, `computeMapFilterFacetCounts`, `findAntennasByCode`
 * y `groupColocatedAntennasForMap`.
 */
export function buildDerivedCemeteryAntenas(
  eliminacionesDataset: EliminacionesDataset | null | undefined,
  activeDerived?: DerivedAntenasStructures | null,
): DerivedAntenasStructures | null {
  const dataset = buildCemeteryAntenasDataset(
    eliminacionesDataset,
    activeDerived,
  );
  if (!dataset) {
    return null;
  }

  const { antenas } = dataset;

  const operatorCounts: Record<OperatorKey, number> = {
    movistar: 0,
    orange: 0,
    vodafone: 0,
    digi: 0,
    otros: 0,
  };

  const munMapByProv = new Map<string, Map<string, number>>();
  const uniqueMunSet = new Set<string>();
  const provAccum = new Map<
    string,
    {
      sumLat: number;
      sumLon: number;
      count: number;
      byOp: Partial<Record<OperatorKey, number>>;
    }
  >();

  const bandCodeMasks = new Uint16Array(antenas.length);
  const cartel5gMask = new Uint8Array(antenas.length);
  const microMask = new Uint8Array(antenas.length);
  const microIds = new Set<string>();
  const bandCodeMasksById = new Map<string, number>();
  const bandBitCounts = new Uint32Array(ALL_RF_BAND_CODES.length);
  let n28FilterCount = 0;
  let anyBandMaskNonZero = false;
  let bandsPopulatedCount = 0;

  const byId = new Map<string, AntennaRecord>();
  const byGid = new Map<string, AntennaRecord>();
  const byNormalizedGid = new Map<string, AntennaRecord | AntennaRecord[]>();

  for (let i = 0; i < antenas.length; i++) {
    const ant = antenas[i];
    operatorCounts[ant.op] = (operatorCounts[ant.op] ?? 0) + 1;

    byId.set(ant.id, ant);
    if (ant.gid && !byGid.has(ant.gid)) {
      byGid.set(ant.gid, ant);
    }
    const normGid = ant.gid.trim().toUpperCase();
    if (normGid) {
      const existing = byNormalizedGid.get(normGid);
      if (existing === undefined) {
        byNormalizedGid.set(normGid, ant);
      } else if (Array.isArray(existing)) {
        existing.push(ant);
      } else {
        byNormalizedGid.set(normGid, [existing, ant]);
      }
    }

    if (Array.isArray(ant.bandas) || Array.isArray(ant.concesiones)) {
      bandsPopulatedCount += 1;
    }

    const antMaskRaw = computeAntennaRfBandMaskRaw(ant);
    const antMask = antMaskRaw & RF_BAND_BITS_MASK;
    bandCodeMasks[i] = antMask;

    if ((antMaskRaw & BIT_HAS_ANY_UNKNOWN_BAND) === 0) {
      bandCodeMasksById.set(ant.id, antMask);
    } else {
      bandCodeMasksById.delete(ant.id);
    }

    if (antMask !== 0) {
      anyBandMaskNonZero = true;
      if ((antMask & (BIT_N28 | BIT_N28_PLUS)) !== 0) {
        n28FilterCount += 1;
      }
      let bits = antMask;
      while (bits !== 0) {
        const bitIndex = 31 - Math.clz32(bits & -bits);
        bandBitCounts[bitIndex] += 1;
        bits &= bits - 1;
      }
    }

    if (ant.prov) {
      let provEntry = provAccum.get(ant.prov);
      if (!provEntry) {
        provEntry = { sumLat: 0, sumLon: 0, count: 0, byOp: {} };
        provAccum.set(ant.prov, provEntry);
      }
      provEntry.sumLat += ant.lat;
      provEntry.sumLon += ant.lon;
      provEntry.count += 1;
      provEntry.byOp[ant.op] = (provEntry.byOp[ant.op] ?? 0) + 1;

      if (ant.mun) {
        uniqueMunSet.add(`${ant.prov}::${ant.mun}`);
        let munsInProv = munMapByProv.get(ant.prov);
        if (!munsInProv) {
          munsInProv = new Map<string, number>();
          munMapByProv.set(ant.prov, munsInProv);
        }
        munsInProv.set(ant.mun, (munsInProv.get(ant.mun) ?? 0) + 1);
      }
    }
  }

  const availableBands: BandOption[] =
    bandsPopulatedCount > 0 || anyBandMaskNonZero
      ? ALL_RF_BAND_CODES.map((code, idx) => ({
          band: code,
          count: code === 'N28' ? n28FilterCount : bandBitCounts[idx],
        }))
      : [];

  const rawProvinces: ProvinceSummary[] =
    dataset.provinces.length > 0
      ? dataset.provinces
      : Array.from(provAccum.entries()).map(([provincia, stats]) => ({
          provincia,
          count: stats.count,
          byOperator: stats.byOp,
        }));

  const provincesByCount = [...rawProvinces].sort((a, b) => b.count - a.count);
  const provincesByAlpha = [...rawProvinces].sort((a, b) =>
    a.provincia.localeCompare(b.provincia, 'es'),
  );

  const provincesByComunidad = new Map<string, ProvinceSummary[]>();
  for (let i = 0; i < provincesByAlpha.length; i++) {
    const provSummary = provincesByAlpha[i];
    const ccaa = getComunidadAutonomaByProvince(provSummary.provincia);
    if (!ccaa) continue;
    let group = provincesByComunidad.get(ccaa);
    if (!group) {
      group = [];
      provincesByComunidad.set(ccaa, group);
    }
    group.push(provSummary);
  }

  const comunidadesByAlpha: ComunidadSummary[] = Array.from(
    provincesByComunidad.entries(),
  )
    .map(([comunidad, provinces]) => ({
      comunidad,
      count: provinces.reduce((sum, p) => sum + p.count, 0),
      provinces,
    }))
    .sort((a, b) => a.comunidad.localeCompare(b.comunidad, 'es'));

  const municipalitiesByProvince = new Map<string, MunicipalityOption[]>();
  for (const [prov, muns] of munMapByProv.entries()) {
    const sortedMuns: MunicipalityOption[] = Array.from(muns.entries())
      .map(([mun, count]) => ({ mun, count }))
      .sort((a, b) => a.mun.localeCompare(b.mun, 'es'));
    municipalitiesByProvince.set(prov, sortedMuns);
  }

  const provinceCentroids = new Map<string, { lat: number; lon: number }>();
  const comunidadAccum = new Map<
    string,
    { sumLat: number; sumLon: number; count: number }
  >();
  for (const [prov, acc] of provAccum.entries()) {
    if (acc.count > 0) {
      provinceCentroids.set(prov, {
        lat: acc.sumLat / acc.count,
        lon: acc.sumLon / acc.count,
      });
      const ccaa = getComunidadAutonomaByProvince(prov);
      if (ccaa) {
        let ccaaAcc = comunidadAccum.get(ccaa);
        if (!ccaaAcc) {
          ccaaAcc = { sumLat: 0, sumLon: 0, count: 0 };
          comunidadAccum.set(ccaa, ccaaAcc);
        }
        ccaaAcc.sumLat += acc.sumLat;
        ccaaAcc.sumLon += acc.sumLon;
        ccaaAcc.count += acc.count;
      }
    }
  }

  const comunidadCentroids = new Map<string, { lat: number; lon: number }>();
  for (const [ccaa, acc] of comunidadAccum.entries()) {
    if (acc.count > 0) {
      comunidadCentroids.set(ccaa, {
        lat: acc.sumLat / acc.count,
        lon: acc.sumLon / acc.count,
      });
    }
  }

  let cachedColocatedSiteIndex: ColocatedSiteIndex | null = null;
  let cachedSearchIndex: string[] | null = null;

  return {
    dataset,
    comunidadesByAlpha,
    provincesByComunidad,
    comunidadCentroids,
    provincesByAlpha,
    provincesByCount,
    municipalitiesByProvince,
    totalUniqueMunicipalities: uniqueMunSet.size,
    operatorCounts,
    availableBands,
    bandsPopulatedCount,
    bandCodeMasks,
    cartel5gMask,
    microMask,
    microIds,
    bandCodeMasksById,
    get colocatedSiteIndex(): ColocatedSiteIndex {
      if (cachedColocatedSiteIndex === null) {
        cachedColocatedSiteIndex = buildColocatedSiteIndex(
          antenas,
          MULTI_OPERATOR_SITE_MAX_DISTANCE_METERS,
          {
            assumeSubsetDefensiveFusionFree: true,
            precomputedMicroMask: microMask,
          },
        );
      }
      return cachedColocatedSiteIndex;
    },
    provinceCentroids,
    byId,
    byGid,
    byNormalizedGid,
    get searchIndex(): string[] {
      if (cachedSearchIndex === null) {
        cachedSearchIndex = buildCemeterySearchIndex(antenas, bandCodeMasks);
      }
      return cachedSearchIndex;
    },
  };
}
