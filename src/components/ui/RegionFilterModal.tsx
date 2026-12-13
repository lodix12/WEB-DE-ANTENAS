import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export type RegionFilterTab = 'provincia' | 'comunidad';

export interface RegionFilterModalProps {
  isOpen: boolean;
  onClose: () => void;
  provinces: ReadonlyArray<{ provincia: string; count: number }>;
  comunidades: ReadonlyArray<{ comunidad: string; count: number }>;
  provinceCounts?: ReadonlyMap<string, number>;
  comunidadCounts?: ReadonlyMap<string, number>;
  selectedProvinces: readonly string[];
  selectedComunidades: readonly string[];
  onToggleProvince: (prov: string) => void;
  onToggleComunidad: (ccaa: string) => void;
  onClearProvinces: () => void;
  onClearComunidades: () => void;
  isMobileView?: boolean;
  initialTab?: RegionFilterTab;
}

export function RegionFilterModal({
  isOpen,
  onClose,
  provinces,
  comunidades,
  provinceCounts,
  comunidadCounts,
  selectedProvinces,
  selectedComunidades,
  onToggleProvince,
  onToggleComunidad,
  onClearProvinces,
  onClearComunidades,
  isMobileView = false,
  initialTab,
}: RegionFilterModalProps) {
  const [activeTab, setActiveTab] = useState<RegionFilterTab>(() => {
    if (initialTab) return initialTab;
    return selectedComunidades.length > 0 && selectedProvinces.length === 0
      ? 'comunidad'
      : 'provincia';
  });

  const prevIsOpenRef = useRef(isOpen);

  useEffect(() => {
    if (isOpen && !prevIsOpenRef.current) {
      if (initialTab) {
        setActiveTab(initialTab);
      } else if (
        selectedComunidades.length > 0 &&
        selectedProvinces.length === 0
      ) {
        setActiveTab('comunidad');
      } else if (
        selectedProvinces.length > 0 &&
        selectedComunidades.length === 0
      ) {
        setActiveTab('provincia');
      }
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen, initialTab, selectedComunidades.length, selectedProvinces.length]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen, onClose]);

  const selectedProvinceSet = useMemo(
    () => new Set(selectedProvinces),
    [selectedProvinces],
  );
  const selectedComunidadSet = useMemo(
    () => new Set(selectedComunidades),
    [selectedComunidades],
  );

  if (!isOpen) {
    return null;
  }

  const allProvincesChecked = selectedProvinces.length === 0;
  const allComunidadesChecked = selectedComunidades.length === 0;

  const modalContent = (
    <div
      id="map-region-filter-backdrop"
      className={`region-modal-backdrop${isMobileView ? ' is-mobile' : ''}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        id="map-region-filter-modal"
        className="region-modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Filtrar por región"
      >
        <div className="region-modal-header">
          <div
            className="region-modal-tabs"
            role="tablist"
            aria-label="Modo de filtro territorial"
          >
            <button
              type="button"
              role="tab"
              id="region-modal-tab-provincia"
              className={`region-modal-tab${
                activeTab === 'provincia' ? ' is-active' : ''
              }`}
              aria-selected={activeTab === 'provincia'}
              aria-controls="region-modal-panel-provincia"
              onClick={() => setActiveTab('provincia')}
            >
              <span>Por Provincia</span>
              {selectedProvinces.length > 0 && (
                <span className="region-modal-tab-badge mono">
                  {selectedProvinces.length}
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              id="region-modal-tab-comunidad"
              className={`region-modal-tab${
                activeTab === 'comunidad' ? ' is-active' : ''
              }`}
              aria-selected={activeTab === 'comunidad'}
              aria-controls="region-modal-panel-comunidad"
              onClick={() => setActiveTab('comunidad')}
            >
              <span>Por Comunidad</span>
              {selectedComunidades.length > 0 && (
                <span className="region-modal-tab-badge mono">
                  {selectedComunidades.length}
                </span>
              )}
            </button>
          </div>

          <button
            type="button"
            id="region-modal-close-btn"
            className="region-modal-close-btn"
            onClick={onClose}
            aria-label="Cerrar selector de región"
            title="Cerrar"
          >
            <X size={18} strokeWidth={2.25} aria-hidden="true" />
          </button>
        </div>

        <div
          id={
            activeTab === 'provincia'
              ? 'region-modal-panel-provincia'
              : 'region-modal-panel-comunidad'
          }
          className="region-modal-body"
          role="tabpanel"
          aria-labelledby={
            activeTab === 'provincia'
              ? 'region-modal-tab-provincia'
              : 'region-modal-tab-comunidad'
          }
        >
          {activeTab === 'provincia' ? (
            <>
              <div className="region-modal-all-row">
                <label
                  className={`region-modal-option is-master${
                    allProvincesChecked ? ' is-checked' : ''
                  }`}
                >
                  <input
                    type="checkbox"
                    id="region-modal-all-provs"
                    className="region-modal-checkbox"
                    checked={allProvincesChecked}
                    onChange={onClearProvinces}
                  />
                  <span className="region-modal-option-name">
                    Todas las provincias
                  </span>
                </label>
              </div>

              <div className="region-modal-grid">
                {provinces.map((p) => {
                  const isChecked = selectedProvinceSet.has(p.provincia);
                  const count = provinceCounts
                    ? (provinceCounts.get(p.provincia) ?? 0)
                    : p.count;
                  const formattedCount = count.toLocaleString('es-ES');
                  return (
                    <label
                      key={p.provincia}
                      className={`region-modal-option${
                        isChecked ? ' is-checked' : ''
                      }`}
                      title={`${p.provincia} (${formattedCount})`}
                    >
                      <input
                        type="checkbox"
                        className="region-modal-checkbox"
                        checked={isChecked}
                        onChange={() => onToggleProvince(p.provincia)}
                      />
                      <span className="region-modal-option-name">
                        {p.provincia}{' '}
                        <span className="region-modal-option-count mono">
                          ({formattedCount})
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <div className="region-modal-all-row">
                <label
                  className={`region-modal-option is-master${
                    allComunidadesChecked ? ' is-checked' : ''
                  }`}
                >
                  <input
                    type="checkbox"
                    id="region-modal-all-ccaas"
                    className="region-modal-checkbox"
                    checked={allComunidadesChecked}
                    onChange={onClearComunidades}
                  />
                  <span className="region-modal-option-name">
                    Todas las comunidades
                  </span>
                </label>
              </div>

              <div className="region-modal-grid is-comunidades">
                {comunidades.map((c) => {
                  const isChecked = selectedComunidadSet.has(c.comunidad);
                  const count = comunidadCounts
                    ? (comunidadCounts.get(c.comunidad) ?? 0)
                    : c.count;
                  const formattedCount = count.toLocaleString('es-ES');
                  return (
                    <label
                      key={c.comunidad}
                      className={`region-modal-option${
                        isChecked ? ' is-checked' : ''
                      }`}
                      title={`${c.comunidad} (${formattedCount})`}
                    >
                      <input
                        type="checkbox"
                        className="region-modal-checkbox"
                        checked={isChecked}
                        onChange={() => onToggleComunidad(c.comunidad)}
                      />
                      <span className="region-modal-option-name">
                        {c.comunidad}{' '}
                        <span className="region-modal-option-count mono">
                          ({formattedCount})
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}
