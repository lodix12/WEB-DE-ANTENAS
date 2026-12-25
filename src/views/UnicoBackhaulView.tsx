import { useEffect, useMemo, useState } from 'react';
import { useSearch } from '@tanstack/react-router';
import {
  UNICO_COMUNIDAD_LIST,
  UNICO_PROVINCE_LABELS,
  formatUnicoInt,
  formatUnicoPercent,
} from '../hooks/useUnico5gData';
import {
  computeUnicoBackhaulSimpleSummary,
  useUnicoBackhaulData,
  validateUnicoBackhaulSearch,
} from '../hooks/useUnicoBackhaulData';
import type {
  UnicoBackhaulOperatorCountStat,
  UnicoTerritoryTab,
} from '../types/unicoBackhaul';
import '../styles/unico5g.css';

const VALID_PROV_SET = new Set<string>(
  UNICO_PROVINCE_LABELS.map((item) => item.prov),
);
const VALID_CCAA_SET = new Set<string>(UNICO_COMUNIDAD_LIST);

const PIE_CX = 110;
const PIE_CY = 110;
const PIE_RADIUS = 96;

interface PieSlicePath {
  key: string;
  color: string;
  needsDarkBorder: boolean;
  d: string;
}

function parseProvsParam(raw: string | undefined): Set<string> {
  const set = new Set<string>();
  if (!raw) return set;
  const parts = raw.split(',');
  for (let i = 0; i < parts.length; i++) {
    const token = parts[i].trim();
    if (VALID_PROV_SET.has(token)) {
      set.add(token);
    }
  }
  return set;
}

function parseCcaasParam(raw: string | undefined): Set<string> {
  const set = new Set<string>();
  if (!raw) return set;
  const parts = raw.split('|');
  for (let i = 0; i < parts.length; i++) {
    const token = parts[i].trim();
    if (VALID_CCAA_SET.has(token)) {
      set.add(token);
    }
  }
  return set;
}

function buildPieSlicePaths(
  nonZeroOps: readonly UnicoBackhaulOperatorCountStat[],
  totalSites: number,
): PieSlicePath[] {
  if (nonZeroOps.length < 2 || totalSites <= 0) {
    return [];
  }

  const paths: PieSlicePath[] = [];
  let startAngle = -Math.PI / 2;

  for (let i = 0; i < nonZeroOps.length; i++) {
    const op = nonZeroOps[i];
    const sliceAngle = (op.total / totalSites) * Math.PI * 2;
    const endAngle = startAngle + sliceAngle;

    const x1 = PIE_CX + PIE_RADIUS * Math.cos(startAngle);
    const y1 = PIE_CY + PIE_RADIUS * Math.sin(startAngle);
    const x2 = PIE_CX + PIE_RADIUS * Math.cos(endAngle);
    const y2 = PIE_CY + PIE_RADIUS * Math.sin(endAngle);
    const largeArc = sliceAngle > Math.PI ? 1 : 0;

    const d = `M ${PIE_CX} ${PIE_CY} L ${x1.toFixed(4)} ${y1.toFixed(4)} A ${PIE_RADIUS} ${PIE_RADIUS} 0 ${largeArc} 1 ${x2.toFixed(4)} ${y2.toFixed(4)} Z`;
    paths.push({
      key: op.key,
      color: op.meta.chartColor,
      needsDarkBorder: Boolean(op.meta.needsDarkBorder),
      d,
    });

    startAngle = endAngle;
  }

  return paths;
}

export function UnicoBackhaulView() {
  const rawSearch = useSearch({ strict: false }) as Record<string, unknown>;

  const [selectedProvs, setSelectedProvs] = useState<Set<string>>(() =>
    parseProvsParam(validateUnicoBackhaulSearch(rawSearch).provs),
  );
  const [selectedCcaas, setSelectedCcaas] = useState<Set<string>>(() =>
    parseCcaasParam(validateUnicoBackhaulSearch(rawSearch).ccaas),
  );
  const [activeTab, setActiveTab] = useState<UnicoTerritoryTab>(() => {
    const initial = validateUnicoBackhaulSearch(rawSearch);
    if (initial.tab) return initial.tab;
    const initCcaas = parseCcaasParam(initial.ccaas);
    const initProvs = parseProvsParam(initial.provs);
    return initCcaas.size > 0 && initProvs.size === 0
      ? 'comunidad'
      : 'provincia';
  });

  const {
    dataset,
    declaredMasks,
    isDeclaredReady,
    isAntenasLoading,
    isLoading,
    isError,
    error,
  } = useUnicoBackhaulData({ includeRealMatch: false });

  useEffect(() => {
    document.title =
      'Unico Backhaul · Emplazamientos de Fibra · Redes Moviles España';
  }, []);

  const summary = useMemo(() => {
    if (!dataset) return null;
    return computeUnicoBackhaulSimpleSummary(dataset.antenas, declaredMasks, {
      selectedProvinces: selectedProvs,
      selectedComunidades: selectedCcaas,
    });
  }, [dataset, declaredMasks, selectedProvs, selectedCcaas]);

  const nonZeroOps = useMemo(
    () => (summary ? summary.byOperator.filter((op) => op.total > 0) : []),
    [summary],
  );

  const piePaths = useMemo(
    () => (summary ? buildPieSlicePaths(nonZeroOps, summary.totalSites) : []),
    [summary, nonZeroOps],
  );

  const selectedZoneLabels = useMemo(() => {
    const provLabels = UNICO_PROVINCE_LABELS.filter((item) =>
      selectedProvs.has(item.prov),
    ).map((item) => item.label);
    const ccaaLabels = UNICO_COMUNIDAD_LIST.filter((ccaa) =>
      selectedCcaas.has(ccaa),
    );
    return [...ccaaLabels, ...provLabels];
  }, [selectedProvs, selectedCcaas]);

  function handleSelectTab(nextTab: UnicoTerritoryTab) {
    if (nextTab === activeTab) return;
    setActiveTab(nextTab);
    if (nextTab === 'comunidad') {
      setSelectedProvs(new Set());
    } else {
      setSelectedCcaas(new Set());
    }
  }

  function handleSelectAllProvs() {
    setSelectedProvs((prev) => (prev.size === 0 ? prev : new Set()));
  }

  function toggleProv(prov: string) {
    setSelectedProvs((prev) => {
      const next = new Set(prev);
      if (next.has(prov)) {
        next.delete(prov);
      } else {
        next.add(prov);
      }
      return next;
    });
  }

  function handleSelectAllCcaas() {
    setSelectedCcaas((prev) => (prev.size === 0 ? prev : new Set()));
  }

  function toggleCcaa(ccaa: string) {
    setSelectedCcaas((prev) => {
      const next = new Set(prev);
      if (next.has(ccaa)) {
        next.delete(ccaa);
      } else {
        next.add(ccaa);
      }
      return next;
    });
  }

  if (isLoading && !dataset) {
    return (
      <main className="page-container unico-simple-page">
        <h1 className="sr-only">Unico Backhaul</h1>
        <div className="unico-card state-center-box">
          <div className="spinner-ring" aria-hidden="true" />
          <p>Cargando emplazamientos de Unico Backhaul…</p>
        </div>
      </main>
    );
  }

  if (isError || !dataset || !summary) {
    return (
      <main className="page-container unico-simple-page">
        <h1 className="sr-only">Unico Backhaul</h1>
        <div className="unico-card state-center-box">
          <p className="unico-error-msg">
            {error instanceof Error
              ? error.message
              : 'No se pudieron cargar los datos de Unico Backhaul.'}
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="page-container unico-simple-page">
      <h1 className="sr-only">Unico Backhaul</h1>

      {/* Tarjeta 1: Filtro Territorial (Por Provincia / Por Comunidad) */}
      <section
        id="backhaul-filter-card"
        className="unico-card"
        aria-label="Filtros territoriales"
      >
        <div className="unico-top-tabs-row">
          <div
            className="unico-underline-tabs"
            role="tablist"
            aria-label="Modo de filtro territorial"
          >
            <button
              type="button"
              role="tab"
              id="backhaul-tab-provincia"
              className={`unico-underline-tab${
                activeTab === 'provincia' ? ' is-active' : ''
              }`}
              aria-selected={activeTab === 'provincia'}
              onClick={() => handleSelectTab('provincia')}
            >
              Por Provincia
            </button>
            <button
              type="button"
              role="tab"
              id="backhaul-tab-comunidad"
              className={`unico-underline-tab${
                activeTab === 'comunidad' ? ' is-active' : ''
              }`}
              aria-selected={activeTab === 'comunidad'}
              onClick={() => handleSelectTab('comunidad')}
            >
              Por Comunidad
            </button>
          </div>
        </div>

        <div className="unico-filter-card-body">
          {activeTab === 'provincia' ? (
            <>
              <div className="unico-master-check-row">
                <label className="unico-check-label is-master">
                  <input
                    type="checkbox"
                    id="backhaul-check-all-provs"
                    checked={selectedProvs.size === 0}
                    onChange={handleSelectAllProvs}
                  />
                  <span>Todas las provincias</span>
                </label>
              </div>

              <div className="unico-checkbox-grid">
                {UNICO_PROVINCE_LABELS.map((item) => (
                  <label key={item.prov} className="unico-check-label">
                    <input
                      type="checkbox"
                      checked={selectedProvs.has(item.prov)}
                      onChange={() => toggleProv(item.prov)}
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="unico-master-check-row">
                <label className="unico-check-label is-master">
                  <input
                    type="checkbox"
                    id="backhaul-check-all-ccaas"
                    checked={selectedCcaas.size === 0}
                    onChange={handleSelectAllCcaas}
                  />
                  <span>Todas las comunidades</span>
                </label>
              </div>

              <div className="unico-checkbox-grid is-comunidades">
                {UNICO_COMUNIDAD_LIST.map((ccaa) => (
                  <label key={ccaa} className="unico-check-label">
                    <input
                      type="checkbox"
                      checked={selectedCcaas.has(ccaa)}
                      onChange={() => toggleCcaa(ccaa)}
                    />
                    <span>{ccaa}</span>
                  </label>
                ))}
              </div>
            </>
          )}
        </div>
      </section>

      {/* Tarjeta 2: Gráfico Circular Sólido y Totales por Operadora (7 empresas) */}
      <section
        id="backhaul-pie-card"
        className="unico-card unico-pie-card"
        aria-labelledby="backhaul-pie-heading"
      >
        <div className="unico-pie-layout">
          <div className="unico-pie-wrap">
            <svg
              viewBox="0 0 220 220"
              className="unico-pie-svg"
              role="img"
              aria-label={`Distribución de ${formatUnicoInt(summary.totalSites)} emplazamientos por operadora`}
            >
              {nonZeroOps.length === 0 ? (
                <circle
                  cx={PIE_CX}
                  cy={PIE_CY}
                  r={PIE_RADIUS}
                  fill="var(--bg-surface-subtle)"
                />
              ) : nonZeroOps.length === 1 ? (
                <circle
                  cx={PIE_CX}
                  cy={PIE_CY}
                  r={PIE_RADIUS}
                  fill={nonZeroOps[0].meta.chartColor}
                  className={
                    nonZeroOps[0].meta.needsDarkBorder
                      ? 'unico-pie-slice is-dark-color'
                      : 'unico-pie-slice'
                  }
                />
              ) : (
                piePaths.map((slice) => (
                  <path
                    key={slice.key}
                    d={slice.d}
                    fill={slice.color}
                    stroke="var(--bg-surface)"
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                    className={
                      slice.needsDarkBorder
                        ? 'unico-pie-slice is-dark-color'
                        : 'unico-pie-slice'
                    }
                  />
                ))
              )}
            </svg>
          </div>

          <div className="unico-pie-legend-col">
            <h2 id="backhaul-pie-heading" className="unico-card-title">
              Emplazamientos en total{' '}
              <span className="unico-count-pill">
                {formatUnicoInt(summary.totalSites)}
              </span>
              {selectedZoneLabels.length > 0 && (
                <>
                  {' '}(
                  <span className="unico-selected-zones">
                    {selectedZoneLabels.join(', ')}
                  </span>
                  )
                </>
              )}
            </h2>

            <div className="unico-pie-legend-list is-backhaul-legend">
              {summary.byOperator.map((item) => (
                <div key={item.key} className="unico-pie-legend-item">
                  <span
                    className={`unico-legend-swatch${
                      item.meta.needsDarkBorder ? ' is-dark-color' : ''
                    }`}
                    style={{ backgroundColor: item.meta.chartColor }}
                    aria-hidden="true"
                  />
                  <div className="unico-legend-text">
                    <span className="unico-legend-op-name">
                      {item.meta.label}
                    </span>
                    <span className="unico-legend-op-sub">
                      <span className="unico-count-pill">
                        {formatUnicoInt(item.total)}
                      </span>{' '}
                      <span className="unico-pct-green">
                        ({formatUnicoPercent(item.total, summary.totalSites)})
                      </span>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Tarjeta 3: Declaradas / Enlazadas (≤ 500 m) para Telefónica y Orange */}
      <section
        id="backhaul-declared-card"
        className="unico-card unico-declared-card"
        aria-labelledby="backhaul-declared-heading"
      >
        <h2
          id="backhaul-declared-heading"
          className="unico-card-title unico-declared-heading"
        >
          {!isDeclaredReady && isAntenasLoading ? (
            'DECLARADAS / ENLAZADAS (cruzando censo real ≤ 500 m…)'
          ) : (
            <>
              <span>DECLARADAS / ENLAZADAS (≤ 500 m)</span>{' '}
              <span className="unico-count-pill">
                {formatUnicoInt(summary.totalDeclared)}/
                {formatUnicoInt(summary.eligibleTotal)}
              </span>{' '}
              <span className="unico-pct-green">
                (
                {formatUnicoPercent(
                  summary.totalDeclared,
                  summary.eligibleTotal,
                )}
                )
              </span>
            </>
          )}
        </h2>

        <div className="unico-declared-bars-list is-backhaul-bars">
          {summary.byMatchableOperator.map((item) => (
            <div key={item.key} className="unico-declared-row">
              <div className="unico-declared-row-head">
                <span className="unico-declared-op-name">
                  {item.meta.label}
                </span>
                <span className="unico-declared-op-nums">
                  <span className="unico-count-pill">
                    {formatUnicoInt(item.declared)}/{formatUnicoInt(item.total)}
                  </span>{' '}
                  <span className="unico-pct-green">
                    ({formatUnicoPercent(item.declared, item.total)})
                  </span>
                </span>
              </div>

              <div className="unico-declared-bar-track">
                <div
                  className="unico-declared-bar-fill"
                  style={{
                    width: `${Math.min(100, Math.max(0, item.pctDeclared))}%`,
                    backgroundColor: item.meta.chartColor,
                  }}
                />
              </div>
            </div>
          ))}
        </div>

        <p className="unico-declared-note">
          Cruce aplicado a antenas macro reales de Telefónica y Orange (+Totem)
          a ≤ 500 m. El resto de empresas no se cruzan de momento.
        </p>
      </section>
    </main>
  );
}
