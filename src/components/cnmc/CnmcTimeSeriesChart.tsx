import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';

export interface CnmcTimeSeriesChartItem {
  key: string;
  label: string;
  color: string;
  values: ReadonlyArray<number | null>;
}

export interface CnmcTimeSeriesChartProps {
  svgId: string;
  ariaLabel: string;
  periods: readonly string[];
  series: ReadonlyArray<CnmcTimeSeriesChartItem>;
  chartMode: 'line' | 'bar';
  barLayout?: 'stacked' | 'grouped';
  showSumInTooltip?: boolean;
  emptyMessage?: string;
  formatAxisTick: (value: number) => string;
  formatTooltipValue: (value: number) => string;
}

const DEFAULT_CHART_WIDTH = 760;
const MARGIN_TOP = 10;
const MARGIN_RIGHT = 18;
const MARGIN_BOTTOM = 26;
const TOOLTIP_MAX_ROWS = 8;

function computeNiceScale(
  maxValue: number,
  tickCount = 4,
): { max: number; ticks: number[] } {
  if (!Number.isFinite(maxValue) || maxValue <= 0) {
    return { max: 100, ticks: [0, 25, 50, 75, 100] };
  }
  const roughStep = maxValue / tickCount;
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const normalized = roughStep / magnitude;
  let niceNorm = 10;
  if (normalized <= 1) niceNorm = 1;
  else if (normalized <= 2) niceNorm = 2;
  else if (normalized <= 2.5) niceNorm = 2.5;
  else if (normalized <= 5) niceNorm = 5;

  const step = niceNorm * magnitude;
  const top = Math.ceil(maxValue / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step * 0.001; v += step) {
    ticks.push(Number(v.toFixed(6)));
  }
  return { max: top, ticks };
}

/**
 * Gráfica temporal SVG reutilizable (años o trimestres): líneas, barras apiladas
 * o barras agrupadas (para series que no son aditivas entre sí).
 */
export function CnmcTimeSeriesChart({
  svgId,
  ariaLabel,
  periods,
  series,
  chartMode,
  barLayout = 'stacked',
  showSumInTooltip = true,
  emptyMessage = 'No hay datos para esta combinación de filtros y periodo.',
  formatAxisTick,
  formatTooltipValue,
}: CnmcTimeSeriesChartProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(DEFAULT_CHART_WIDTH);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next >= 240) setWidth(next);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const nPeriods = periods.length;
  const isBar = chartMode === 'bar';
  const isStackedBar = isBar && barLayout === 'stacked';
  const height = width < 520 ? 240 : 300;

  const scale = useMemo(() => {
    let maxVal = 0;
    for (let pi = 0; pi < nPeriods; pi++) {
      let stacked = 0;
      for (const s of series) {
        const v = s.values[pi];
        if (v === null || v === undefined) continue;
        if (isStackedBar) {
          if (v > 0) stacked += v;
        } else if (v > maxVal) {
          maxVal = v;
        }
      }
      if (isStackedBar && stacked > maxVal) maxVal = stacked;
    }
    return computeNiceScale(maxVal * 1.04, 4);
  }, [isStackedBar, nPeriods, series]);

  const tickLabels = scale.ticks.map((t) => formatAxisTick(t));
  const marginLeft =
    Math.max(...tickLabels.map((label) => label.length), 1) * 7 + 14;
  const plotWidth = Math.max(80, width - marginLeft - MARGIN_RIGHT);
  const plotHeight = height - MARGIN_TOP - MARGIN_BOTTOM;
  const band = plotWidth / Math.max(1, nPeriods);

  const maxPeriodLabelLen = periods.reduce(
    (maxLen, p) => Math.max(maxLen, p.length),
    4,
  );
  const minLabelSlotPx = maxPeriodLabelLen * 8 + 14;
  const xTickStep = Math.ceil(
    nPeriods / Math.max(1, Math.floor(plotWidth / minLabelSlotPx)),
  );

  const xFor = (idx: number): number =>
    isBar || nPeriods <= 1
      ? marginLeft + band * (idx + 0.5)
      : marginLeft + (plotWidth * idx) / (nPeriods - 1);
  const yFor = (val: number): number =>
    MARGIN_TOP + plotHeight * (1 - Math.min(1, Math.max(0, val / scale.max)));

  const safeActiveIdx =
    activeIdx !== null && activeIdx < nPeriods ? activeIdx : null;

  function indexFromPointer(e: PointerEvent<SVGSVGElement>): number | null {
    if (nPeriods === 0) return null;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) * width) / Math.max(1, rect.width);
    if (px < marginLeft - 6 || px > marginLeft + plotWidth + 6) return null;
    const raw =
      isBar || nPeriods === 1
        ? Math.floor((px - marginLeft) / band)
        : Math.round(((px - marginLeft) / plotWidth) * (nPeriods - 1));
    return Math.min(nPeriods - 1, Math.max(0, raw));
  }

  function handlePointer(e: PointerEvent<SVGSVGElement>) {
    setActiveIdx(indexFromPointer(e));
  }

  function handleKeyDown(e: KeyboardEvent<SVGSVGElement>) {
    if (nPeriods === 0) return;
    const current = safeActiveIdx ?? nPeriods - 1;
    let next: number | null = null;
    if (e.key === 'ArrowLeft') next = Math.max(0, current - 1);
    else if (e.key === 'ArrowRight') next = Math.min(nPeriods - 1, current + 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = nPeriods - 1;
    else if (e.key === 'Escape') {
      setActiveIdx(null);
      return;
    }
    if (next !== null) {
      e.preventDefault();
      setActiveIdx(next);
    }
  }

  if (nPeriods === 0 || series.length === 0) {
    return <div className="cnmc-chart-empty">{emptyMessage}</div>;
  }

  const stackedBarWidth = Math.max(2, Math.min(band * 0.68, 40));
  const groupAreaWidth = Math.max(4, Math.min(band * 0.8, 52));
  const groupGap = series.length > 1 ? 2 : 0;
  const groupedBarWidth = Math.max(
    1.5,
    (groupAreaWidth - groupGap * (series.length - 1)) / Math.max(1, series.length),
  );

  const tooltip = (() => {
    if (safeActiveIdx === null) return null;
    const rows = series
      .map((s) => ({
        key: s.key,
        label: s.label,
        color: s.color,
        value: s.values[safeActiveIdx] ?? null,
      }))
      .filter((r): r is typeof r & { value: number } => r.value !== null)
      .sort((a, b) => b.value - a.value);
    const sum = rows.reduce((acc, r) => acc + r.value, 0);
    const x = xFor(safeActiveIdx);
    const flip = x > width * 0.6;
    return { rows, sum, x, flip, period: periods[safeActiveIdx] };
  })();

  return (
    <div ref={wrapRef} className="cnmc-chart-wrap">
      <svg
        id={svgId}
        className="cnmc-chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        height={height}
        role="img"
        tabIndex={0}
        aria-label={ariaLabel}
        onPointerMove={handlePointer}
        onPointerDown={handlePointer}
        onPointerLeave={() => setActiveIdx(null)}
        onBlur={() => setActiveIdx(null)}
        onKeyDown={handleKeyDown}
      >
        <g aria-hidden="true">
          {scale.ticks.map((tick, i) => {
            const y = yFor(tick);
            return (
              <g key={tick}>
                <line
                  x1={marginLeft}
                  x2={width - MARGIN_RIGHT}
                  y1={y}
                  y2={y}
                  className={tick === 0 ? 'cnmc-axis-zero' : 'cnmc-grid-line'}
                />
                <text
                  x={marginLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="cnmc-axis-label"
                >
                  {tickLabels[i]}
                </text>
              </g>
            );
          })}
          {periods.map((period, i) =>
            (nPeriods - 1 - i) % xTickStep === 0 ? (
              <text
                key={period}
                x={xFor(i)}
                y={height - 7}
                textAnchor="middle"
                className="cnmc-axis-label"
              >
                {period}
              </text>
            ) : null,
          )}
        </g>

        {safeActiveIdx !== null &&
          (isBar ? (
            <rect
              x={xFor(safeActiveIdx) - band / 2}
              y={MARGIN_TOP}
              width={band}
              height={plotHeight}
              className="cnmc-hover-band"
              aria-hidden="true"
            />
          ) : (
            <line
              x1={xFor(safeActiveIdx)}
              x2={xFor(safeActiveIdx)}
              y1={MARGIN_TOP}
              y2={MARGIN_TOP + plotHeight}
              className="cnmc-hover-line"
              aria-hidden="true"
            />
          ))}

        {isBar
          ? isStackedBar
            ? periods.map((period, pi) => {
                let acc = 0;
                return (
                  <g key={period}>
                    {series.map((s) => {
                      const v = s.values[pi];
                      if (v === null || v === undefined || v <= 0) return null;
                      const yTop = yFor(acc + v);
                      const yBottom = yFor(acc);
                      acc += v;
                      return (
                        <rect
                          key={s.key}
                          x={xFor(pi) - stackedBarWidth / 2}
                          y={yTop}
                          width={stackedBarWidth}
                          height={Math.max(0.5, yBottom - yTop)}
                          fill={s.color}
                        />
                      );
                    })}
                  </g>
                );
              })
            : periods.map((period, pi) => {
                const startX = xFor(pi) - groupAreaWidth / 2;
                const yBottom = yFor(0);
                return (
                  <g key={period}>
                    {series.map((s, si) => {
                      const v = s.values[pi];
                      if (v === null || v === undefined || v <= 0) return null;
                      const yTop = yFor(v);
                      return (
                        <rect
                          key={s.key}
                          x={startX + si * (groupedBarWidth + groupGap)}
                          y={yTop}
                          width={groupedBarWidth}
                          height={Math.max(0.5, yBottom - yTop)}
                          fill={s.color}
                          rx={1}
                        />
                      );
                    })}
                  </g>
                );
              })
          : [...series].reverse().map((s) => {
              let d = '';
              const dots: Array<{ x: number; y: number }> = [];
              s.values.forEach((val, i) => {
                if (val === null || val === undefined) return;
                const prev = i > 0 ? s.values[i - 1] : null;
                const next = i < nPeriods - 1 ? s.values[i + 1] : null;
                const x = xFor(i);
                const y = yFor(val);
                d += `${prev !== null && prev !== undefined ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)} `;
                if (
                  (prev === null || prev === undefined) &&
                  (next === null || next === undefined)
                ) {
                  dots.push({ x, y });
                }
              });
              return (
                <g key={s.key}>
                  {d && (
                    <path
                      d={d.trim()}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  )}
                  {dots.map((p) => (
                    <circle key={p.x} cx={p.x} cy={p.y} r={3} fill={s.color} />
                  ))}
                </g>
              );
            })}

        {!isBar &&
          safeActiveIdx !== null &&
          series.map((s) => {
            const v = s.values[safeActiveIdx];
            if (v === null || v === undefined) return null;
            return (
              <circle
                key={s.key}
                cx={xFor(safeActiveIdx)}
                cy={yFor(v)}
                r={4}
                fill={s.color}
                className="cnmc-hover-dot"
                aria-hidden="true"
              />
            );
          })}
      </svg>

      {tooltip && (
        <div
          className="cnmc-tooltip"
          role="status"
          style={
            tooltip.flip
              ? { right: `${width - tooltip.x + 14}px` }
              : { left: `${tooltip.x + 14}px` }
          }
        >
          <strong className="cnmc-tooltip-year">{tooltip.period}</strong>
          {tooltip.rows.length === 0 && (
            <span className="cnmc-tooltip-empty">Sin datos este periodo</span>
          )}
          {tooltip.rows.slice(0, TOOLTIP_MAX_ROWS).map((row) => (
            <span key={row.key} className="cnmc-tooltip-row">
              <span
                className="cnmc-dot"
                style={{ backgroundColor: row.color }}
                aria-hidden="true"
              />
              <span className="cnmc-tooltip-name">{row.label}</span>
              <span className="cnmc-tooltip-val">
                {formatTooltipValue(row.value)}
              </span>
            </span>
          ))}
          {tooltip.rows.length > TOOLTIP_MAX_ROWS && (
            <span className="cnmc-tooltip-empty">
              y {tooltip.rows.length - TOOLTIP_MAX_ROWS} más
            </span>
          )}
          {showSumInTooltip && tooltip.rows.length > 1 && (
            <span className="cnmc-tooltip-row is-sum">
              <span className="cnmc-tooltip-name">Suma</span>
              <span className="cnmc-tooltip-val">
                {formatTooltipValue(tooltip.sum)}
              </span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
