import { useMemo, useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';

export interface CnmcRankingChartItem {
  key: string;
  label: string;
  value: number;
  secondaryLabel?: string;
}

export interface CnmcRankingChartProps {
  items: ReadonlyArray<CnmcRankingChartItem>;
  scopeLabel: string;
  formatValue: (value: number) => string;
  barColor: string;
  onSelectTerritory: (territoryKey: string) => void;
  emptyMessage?: string;
}

const DEFAULT_TOP_LIMIT = 15;

/**
 * Ranking horizontal interactivo por provincias o CCAA.
 * Pulsar cualquier barra abre la evolución histórica del territorio seleccionado.
 */
export function CnmcRankingChart({
  items,
  scopeLabel,
  formatValue,
  barColor,
  onSelectTerritory,
  emptyMessage = 'No hay datos territoriales para este filtro y año.',
}: CnmcRankingChartProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [showAll, setShowAll] = useState(false);

  const normalizedQuery = searchQuery.trim().toLocaleLowerCase('es');

  const rankedWithPos = useMemo(
    () => items.map((item, idx) => ({ ...item, rank: idx + 1 })),
    [items],
  );

  const filtered = useMemo(() => {
    if (!normalizedQuery) return rankedWithPos;
    return rankedWithPos.filter(
      (item) =>
        item.label.toLocaleLowerCase('es').includes(normalizedQuery) ||
        (item.secondaryLabel?.toLocaleLowerCase('es').includes(normalizedQuery) ??
          false),
    );
  }, [rankedWithPos, normalizedQuery]);

  const visibleRows =
    normalizedQuery || showAll
      ? filtered
      : filtered.slice(0, DEFAULT_TOP_LIMIT);

  const maxValue = useMemo(
    () => items.reduce((max, item) => (item.value > max ? item.value : max), 0),
    [items],
  );

  if (items.length === 0) {
    return <div className="cnmc-chart-empty">{emptyMessage}</div>;
  }

  const canToggleTop = !normalizedQuery && items.length > DEFAULT_TOP_LIMIT;

  return (
    <div className="cnmc-ranking-block">
      <div className="cnmc-ranking-toolbar">
        <div className="cnmc-ranking-search-wrap">
          <Search size={14} className="cnmc-ranking-search-icon" aria-hidden="true" />
          <input
            type="search"
            id="cnmc-ranking-search"
            className="cnmc-ranking-search"
            placeholder="Buscar provincia o CCAA…"
            aria-label={`Buscar ${scopeLabel.toLowerCase()} en el ranking`}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
        {canToggleTop && (
          <div
            className="cnmc-segmented"
            role="group"
            aria-label="Cantidad de territorios visibles"
          >
            <button
              type="button"
              id="cnmc-ranking-top15"
              aria-pressed={!showAll}
              onClick={() => setShowAll(false)}
            >
              Top {DEFAULT_TOP_LIMIT}
            </button>
            <button
              type="button"
              id="cnmc-ranking-all"
              aria-pressed={showAll}
              onClick={() => setShowAll(true)}
            >
              Todas ({items.length})
            </button>
          </div>
        )}
      </div>

      {visibleRows.length === 0 ? (
        <div className="cnmc-chart-empty">
          No se encontraron coincidencias para «{searchQuery.trim()}».
        </div>
      ) : (
        <div
          className="cnmc-ranking-list"
          role="list"
          aria-label={`Ranking por ${scopeLabel}`}
        >
          {visibleRows.map((row) => {
            const pct = maxValue > 0 ? Math.max(0, (row.value / maxValue) * 100) : 0;
            return (
              <div key={row.key} role="listitem">
                <button
                  type="button"
                  className="cnmc-ranking-row"
                  title={`Ver evolución anual de ${row.label}`}
                  onClick={() => onSelectTerritory(row.key)}
                >
                  <span className="cnmc-ranking-pos">{row.rank}</span>
                  <span className="cnmc-ranking-meta">
                    <span className="cnmc-ranking-name">{row.label}</span>
                    <span className="cnmc-ranking-track" aria-hidden="true">
                      <span
                        className="cnmc-ranking-fill"
                        style={{
                          width: `${pct.toFixed(2)}%`,
                          backgroundColor: barColor,
                        }}
                      />
                    </span>
                  </span>
                  <span className="cnmc-ranking-value">
                    {formatValue(row.value)}
                  </span>
                  <ChevronRight
                    size={14}
                    className="cnmc-ranking-chevron"
                    aria-hidden="true"
                  />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <p className="cnmc-table-note">
        Pulsa cualquier {scopeLabel.toLowerCase()} para abrir su evolución anual.
      </p>
    </div>
  );
}
