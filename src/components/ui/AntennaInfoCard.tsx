import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  Camera,
  Check,
  Compass,
  Copy,
  ExternalLink,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Share2,
  X,
} from 'lucide-react';
import {
  formatUnicoDistance,
  formatUnicoFasesLabel,
} from '../../hooks/useUnico5gData';
import type {
  AntennaRecord,
  EliminacionRecord,
  NovedadRecord,
  OperatorKey,
} from '../../types/antena';
import type { HighlightedAntennaTarget } from '../../types/map';
import type { RedesMuyRuralesDeclaredRealAntennaMatch } from '../../types/redesMuyRurales5g';
import type {
  UnicoDeclaredRealAntennaMatch,
  UnicoFase,
} from '../../types/unico5g';
import type { UnicoBackhaulDeclaredMatch } from '../../types/unicoBackhaul';
import {
  buildAntennaCardViewModel,
  type AntennaCardViewModel,
} from '../../utils/antennaCardData';
import {
  isPermanentHighlightedAntenna,
  isSameHighlightedAntennaSite,
} from '../../utils/codeHighlight';
import type { ColocatedSiteIndex } from '../../utils/geo';
import { OperatorLogo } from './OperatorLogo';

export interface AntennaInfoCardProps {
  antenna: AntennaRecord | null;
  allAntenas?: readonly AntennaRecord[] | null;
  colocatedSiteIndex?: ColocatedSiteIndex | null;
  antenasUpdatedAt?: string | null;
  novedades?: readonly NovedadRecord[] | null;
  eliminaciones?: readonly EliminacionRecord[] | null;
  unicoDeclaredById?: ReadonlyMap<string, UnicoDeclaredRealAntennaMatch> | null;
  rmrDeclaredById?: ReadonlyMap<
    string,
    RedesMuyRuralesDeclaredRealAntennaMatch
  > | null;
  backhaulDeclaredById?: ReadonlyMap<string, UnicoBackhaulDeclaredMatch> | null;
  highlightedAntenna?: HighlightedAntennaTarget | null;
  isMobileView?: boolean;
  onClose: () => void;
  onTogglePermanentHighlight?: (
    antenna: AntennaRecord,
    siteMemberIds?: readonly string[],
  ) => void;
  baseHref?: string;
  /** Opcional (SSR / pruebas): expande inicialmente las filas cuyo `normalizedFreq` esté incluido */
  initialExpandedFreqs?: readonly string[];
  /** Opcional (SSR / pruebas): índice de declaración inicialmente seleccionado por `normalizedFreq` */
  initialSelectedDeclarationByFreq?: Readonly<Record<string, number>>;
}

function formatUnicoBadgeHeading(fases: readonly UnicoFase[]): string {
  const label = formatUnicoFasesLabel(fases);
  if (!label || label.toUpperCase() === 'UNICO 5G') {
    return 'UNICO 5G';
  }
  return `UNICO 5G · ${label.toUpperCase()}`;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Continuar al respaldo clásico si el portapapeles asíncrono está restringido
    }
  }
  if (typeof document === 'undefined') {
    return false;
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

interface AntennaInfoCardContentProps {
  viewModel: AntennaCardViewModel;
  highlightedAntenna?: HighlightedAntennaTarget | null;
  isMobileView: boolean;
  onClose: () => void;
  onTogglePermanentHighlight?: (
    antenna: AntennaRecord,
    siteMemberIds?: readonly string[],
  ) => void;
  initialExpandedFreqs?: readonly string[];
  initialSelectedDeclarationByFreq?: Readonly<Record<string, number>>;
}

function AntennaInfoCardContent({
  viewModel,
  highlightedAntenna,
  isMobileView,
  onClose,
  onTogglePermanentHighlight,
  initialExpandedFreqs,
  initialSelectedDeclarationByFreq,
}: AntennaInfoCardContentProps) {
  const cardRef = useRef<HTMLElement | null>(null);
  const copyTimersRef = useRef<Map<string, number>>(new Map());
  const codeCopyTimersRef = useRef<Map<string, number>>(new Map());
  const shareTimerRef = useRef<number | null>(null);

  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>(
    () => {
      if (!initialExpandedFreqs || initialExpandedFreqs.length === 0) {
        return {};
      }
      const initial: Record<string, boolean> = {};
      const targetSet = new Set(initialExpandedFreqs);
      for (let s = 0; s < viewModel.sections.length; s++) {
        const sec = viewModel.sections[s];
        for (let r = 0; r < sec.frequencyRows.length; r++) {
          const row = sec.frequencyRows[r];
          if (targetSet.has(row.normalizedFreq)) {
            initial[`${sec.antenna.id}::${row.normalizedFreq}`] = true;
          }
        }
      }
      return initial;
    },
  );

  const [selectedDeclByRow, setSelectedDeclByRow] = useState<
    Record<string, number>
  >(() => {
    if (!initialSelectedDeclarationByFreq) {
      return {};
    }
    const initial: Record<string, number> = {};
    for (let s = 0; s < viewModel.sections.length; s++) {
      const sec = viewModel.sections[s];
      for (let r = 0; r < sec.frequencyRows.length; r++) {
        const row = sec.frequencyRows[r];
        const wanted = initialSelectedDeclarationByFreq[row.normalizedFreq];
        if (typeof wanted === 'number' && Number.isInteger(wanted)) {
          initial[`${sec.antenna.id}::${row.normalizedFreq}`] = wanted;
        }
      }
    }
    return initial;
  });

  const [copiedCoordsById, setCopiedCoordsById] = useState<
    Record<string, boolean>
  >({});
  const [copiedCodeByKey, setCopiedCodeByKey] = useState<
    Record<string, boolean>
  >({});
  const [copiedShare, setCopiedShare] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  useEffect(() => {
    const timersMap = copyTimersRef.current;
    const codeTimersMap = codeCopyTimersRef.current;
    return () => {
      for (const timerId of timersMap.values()) {
        window.clearTimeout(timerId);
      }
      timersMap.clear();
      for (const timerId of codeTimersMap.values()) {
        window.clearTimeout(timerId);
      }
      codeTimersMap.clear();
      if (shareTimerRef.current !== null) {
        window.clearTimeout(shareTimerRef.current);
        shareTimerRef.current = null;
      }
    };
  }, []);

  const sectionEntries = useMemo(() => {
    const opOccurrences = new Map<OperatorKey, number>();
    return viewModel.sections.map((section) => {
      const count = opOccurrences.get(section.operatorKey) ?? 0;
      opOccurrences.set(section.operatorKey, count + 1);
      const suffix =
        count === 0 ? section.operatorKey : `${section.operatorKey}-${count + 1}`;
      return {
        section,
        sectionDomId: `operator-section-${suffix}`,
        jumpTestId: `operator-jump-${suffix}`,
      };
    });
  }, [viewModel.sections]);

  const isSiteHighlighted =
    isPermanentHighlightedAntenna(highlightedAntenna) &&
    isSameHighlightedAntennaSite(
      viewModel.primaryAntenna.id,
      viewModel.siteMemberIds,
      highlightedAntenna?.antenna.id,
    );

  const handleToggleRow = useCallback((rowKey: string) => {
    setExpandedRows((prev) => ({
      ...prev,
      [rowKey]: !prev[rowKey],
    }));
  }, []);

  const handleSelectDeclaration = useCallback(
    (rowKey: string, declarationIndex: number) => {
      setSelectedDeclByRow((prev) => ({
        ...prev,
        [rowKey]: declarationIndex,
      }));
    },
    [],
  );

  const handleCopyCoords = useCallback(
    async (sectionAntennaId: string, coordsText: string) => {
      if (!coordsText || coordsText === '—') return;
      const copied = await copyTextToClipboard(coordsText);
      if (!copied) return;
      setCopiedCoordsById((prev) => ({ ...prev, [sectionAntennaId]: true }));
      const prevTimer = copyTimersRef.current.get(sectionAntennaId);
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer);
      }
      const nextTimer = window.setTimeout(() => {
        copyTimersRef.current.delete(sectionAntennaId);
        setCopiedCoordsById((prev) => ({ ...prev, [sectionAntennaId]: false }));
      }, 2000);
      copyTimersRef.current.set(sectionAntennaId, nextTimer);
    },
    [],
  );

  const handleCopyCode = useCallback(
    async (codeKey: string, codeValue: string) => {
      if (!codeValue) return;
      const copied = await copyTextToClipboard(codeValue);
      if (!copied) return;
      setCopiedCodeByKey((prev) => ({ ...prev, [codeKey]: true }));
      const prevTimer = codeCopyTimersRef.current.get(codeKey);
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer);
      }
      const nextTimer = window.setTimeout(() => {
        codeCopyTimersRef.current.delete(codeKey);
        setCopiedCodeByKey((prev) => ({ ...prev, [codeKey]: false }));
      }, 2000);
      codeCopyTimersRef.current.set(codeKey, nextTimer);
    },
    [],
  );

  const handleCopyShare = useCallback(async () => {
    const copied = await copyTextToClipboard(viewModel.shareUrl);
    if (!copied) return;
    setCopiedShare(true);
    if (shareTimerRef.current !== null) {
      window.clearTimeout(shareTimerRef.current);
    }
    shareTimerRef.current = window.setTimeout(() => {
      shareTimerRef.current = null;
      setCopiedShare(false);
    }, 2000);
  }, [viewModel.shareUrl]);

  const handleJumpToSection = useCallback((sectionDomId: string) => {
    const byId =
      typeof document !== 'undefined'
        ? document.getElementById(sectionDomId)
        : null;
    const target =
      byId && (!cardRef.current || cardRef.current.contains(byId))
        ? byId
        : null;
    if (target) {
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        Boolean(
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
        );
      target.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  }, []);

  const handleToggleHighlight = useCallback(() => {
    onTogglePermanentHighlight?.(
      viewModel.primaryAntenna,
      viewModel.siteMemberIds,
    );
  }, [
    onTogglePermanentHighlight,
    viewModel.primaryAntenna,
    viewModel.siteMemberIds,
  ]);

  const hasAntenasMovilesCard = Boolean(
    viewModel.antenasMovilesBetaUrl || viewModel.antenasMovilesMapUrl,
  );
  const hasBothAntenasMovilesLinks = Boolean(
    viewModel.antenasMovilesBetaUrl && viewModel.antenasMovilesMapUrl,
  );

  return (
    <aside
      ref={cardRef}
      className="antenna-card"
      data-testid="antenna-info-card"
      role="dialog"
      aria-label="Información de la antena"
      aria-modal={isMobileView ? 'true' : undefined}
      data-mobile-fullscreen={isMobileView ? 'true' : 'false'}
    >
      <header className="antenna-card-topbar">
        <div className="antenna-card-topbar-title">
          <span className="antenna-card-topbar-label">
            Información de la antena
          </span>
          {sectionEntries.length > 1 && (
            <span className="antenna-card-topbar-count">
              {sectionEntries.length} operadoras
            </span>
          )}
        </div>

        <button
          type="button"
          id="antenna-card-close-btn"
          data-testid="antenna-card-close"
          className="antenna-card-close-btn"
          aria-label="Cerrar ficha de antena"
          onClick={onClose}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      {sectionEntries.length >= 3 && (
        <nav
          className="antenna-card-operator-jump"
          data-testid="antenna-card-operator-jump"
          aria-label="Operadoras en este emplazamiento"
        >
          {sectionEntries.map(({ section, sectionDomId, jumpTestId }) => (
            <button
              key={sectionDomId}
              type="button"
              className="antenna-card-jump-pill"
              data-testid={jumpTestId}
              data-operator={section.operatorKey}
              style={
                {
                  '--antenna-op-color': section.brandColor,
                } as CSSProperties
              }
              onClick={() => handleJumpToSection(sectionDomId)}
            >
              <span className="antenna-card-jump-dot" aria-hidden="true" />
              <span>{section.displayName}</span>
            </button>
          ))}
        </nav>
      )}

      <div className="antenna-card-scroll">
        {hasAntenasMovilesCard && (
          <div
            className="antenna-card-external-card"
            data-testid="antenasmoviles-card"
          >
            <div className="antenna-card-external-header">
              <span className="antenna-card-external-title">
                AntenasMóviles.es
              </span>
              <span className="antenna-card-external-hint">
                <span>Enlace externo</span>
                <ExternalLink size={11} aria-hidden="true" />
              </span>
            </div>
            <div
              className={`antenna-card-external-actions${hasBothAntenasMovilesLinks ? '' : ' is-single'}`}
            >
              {viewModel.antenasMovilesBetaUrl && (
                <a
                  href={viewModel.antenasMovilesBetaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="antenna-card-external-btn antenna-card-external-btn-primary"
                  data-testid="action-antenasmoviles-beta"
                  data-site-code={viewModel.antenasMovilesSiteCode}
                  title={`Abrir ficha y fotos de la estación ${viewModel.antenasMovilesSiteCode} en beta.antenasmoviles.es`}
                >
                  <Camera size={14} aria-hidden="true" />
                  <span>Ficha y fotos (Beta)</span>
                </a>
              )}
              {viewModel.antenasMovilesMapUrl && (
                <a
                  href={viewModel.antenasMovilesMapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="antenna-card-external-btn antenna-card-external-btn-secondary"
                  data-testid="action-antenasmoviles-map"
                  title="Centrar esta ubicación en el mapa estable de antenasmoviles.es"
                >
                  <MapPin size={14} aria-hidden="true" />
                  <span>Mapa estable</span>
                </a>
              )}
            </div>
          </div>
        )}

        {sectionEntries.map(({ section, sectionDomId }, sectionIdx) => {
          const isCoordsCopied = Boolean(copiedCoordsById[section.antenna.id]);
          const hasSubsidyBadge = Boolean(
            section.unicoMatch || section.rmrMatch || section.backhaulMatch,
          );

          return (
            <section
              key={section.antenna.id}
              id={sectionDomId}
              className="antenna-card-section"
              data-testid="operator-section"
              data-operator={section.operatorKey}
              style={
                {
                  '--antenna-op-color': section.brandColor,
                  '--antenna-op-color-muted': section.brandColorMuted,
                } as CSSProperties
              }
            >
              <div className="antenna-card-section-header">
                <div className="antenna-card-operator-identity">
                  <div className="antenna-card-operator-title-row">
                    <h2
                      className="antenna-card-operator-name"
                      data-testid="operator-name"
                    >
                      {section.displayName}
                    </h2>
                    <OperatorLogo operator={section.operatorKey} size={36} />
                  </div>

                  {section.isEliminated && (
                    <span
                      className="antenna-card-eliminated-badge"
                      data-testid="eliminated-badge"
                    >
                      Eliminada
                    </span>
                  )}

                  {section.isCartel5g && (
                    <span
                      className="antenna-card-cartel-5g-badge"
                      data-testid="cartel-5g-badge"
                    >
                      Cartel 5G
                    </span>
                  )}

                  {section.isMicro && (
                    <span
                      className="antenna-card-micro-badge"
                      data-testid="micro-badge"
                    >
                      Micro
                    </span>
                  )}
                </div>

                {hasSubsidyBadge && (
                  <div className="antenna-card-subsidy-badges">
                    {section.unicoMatch && (
                      <div
                        className="antenna-card-subsidy-badge is-unico"
                        data-testid="unico-5g-badge"
                      >
                        <span className="antenna-card-subsidy-title">
                          {formatUnicoBadgeHeading(section.unicoMatch.fases)}
                        </span>
                        <span className="antenna-card-subsidy-dist">
                          Distancia{' '}
                          {formatUnicoDistance(section.unicoMatch.minDistanceKm)}
                        </span>
                      </div>
                    )}

                    {section.rmrMatch && (
                      <div
                        className="antenna-card-subsidy-badge is-rmr"
                        data-testid="rmr-5g-badge"
                      >
                        <span className="antenna-card-subsidy-title">
                          5G REDES MUY RURALES
                        </span>
                        <span className="antenna-card-subsidy-dist">
                          Distancia{' '}
                          {formatUnicoDistance(section.rmrMatch.minDistanceKm)}
                        </span>
                      </div>
                    )}

                    {section.backhaulMatch && (
                      <div
                        className="antenna-card-subsidy-badge is-backhaul"
                        data-testid="backhaul-badge"
                      >
                        <span className="antenna-card-subsidy-title">
                          UNICO BACKHAUL
                        </span>
                        <span className="antenna-card-subsidy-dist">
                          Distancia{' '}
                          {formatUnicoDistance(section.backhaulMatch.distKm)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="antenna-card-meta">
                <div className="antenna-card-meta-row">
                  <span className="antenna-card-meta-label">Dirección:</span>{' '}
                  <span
                    className="antenna-card-meta-value"
                    data-testid="station-address"
                  >
                    {section.formattedAddress}
                  </span>
                </div>

                <div className="antenna-card-meta-row antenna-card-meta-row-coords">
                  <div className="antenna-card-meta-coords-text">
                    <span className="antenna-card-meta-label">
                      Coordenadas:
                    </span>{' '}
                    <span
                      className="antenna-card-meta-value mono"
                      data-testid="station-coords"
                    >
                      {section.formattedCoords}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={`antenna-card-copy-btn${isCoordsCopied ? ' is-copied' : ''}`}
                    data-testid="copy-coords-btn"
                    aria-label={
                      isCoordsCopied
                        ? 'Coordenadas copiadas'
                        : 'Copiar coordenadas'
                    }
                    title={
                      isCoordsCopied
                        ? 'Coordenadas copiadas'
                        : 'Copiar coordenadas'
                    }
                    disabled={section.formattedCoords === '—'}
                    onClick={() =>
                      void handleCopyCoords(
                        section.antenna.id,
                        section.formattedCoords,
                      )
                    }
                  >
                    {isCoordsCopied ? (
                      <Check size={14} aria-hidden="true" />
                    ) : (
                      <Copy size={14} aria-hidden="true" />
                    )}
                  </button>
                </div>

                <div className="antenna-card-meta-row antenna-card-meta-row-codes">
                  <span className="antenna-card-meta-label">
                    Código de Antena:
                  </span>{' '}
                  <span
                    className="antenna-card-codes-list"
                    data-testid="station-codes"
                  >
                    {section.antennaCodes.length > 0
                      ? section.antennaCodes.map((codeItem, codeIdx) => {
                          const codeKey = `${section.antenna.id}::${codeItem.gid}`;
                          const isCodeCopied = Boolean(copiedCodeByKey[codeKey]);
                          return (
                            <span
                              key={codeItem.gid}
                              className="antenna-card-code-entry"
                            >
                              {codeIdx > 0 && (
                                <span
                                  className="antenna-card-code-sep"
                                  aria-hidden="true"
                                >
                                  ,{' '}
                                </span>
                              )}
                              <a
                                href={codeItem.mineturUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="antenna-card-code-link mono"
                                data-testid="station-code-link"
                                title={`Abrir ficha oficial MINETUR de la estación ${codeItem.gid}`}
                              >
                                {codeItem.gid}
                              </a>
                              <button
                                type="button"
                                className={`antenna-card-copy-btn antenna-card-copy-btn-code${isCodeCopied ? ' is-copied' : ''}`}
                                data-testid="copy-code-btn"
                                data-code={codeItem.gid}
                                aria-label={`Copiar código de antena ${codeItem.gid}`}
                                title={
                                  isCodeCopied
                                    ? 'Copiado'
                                    : `Copiar código ${codeItem.gid}`
                                }
                                onClick={() =>
                                  void handleCopyCode(codeKey, codeItem.gid)
                                }
                              >
                                {isCodeCopied ? (
                                  <Check size={13} aria-hidden="true" />
                                ) : (
                                  <Copy size={13} aria-hidden="true" />
                                )}
                              </button>
                            </span>
                          );
                        })
                      : '—'}
                  </span>
                </div>

                {section.isEliminated && section.eliminatedDate && (
                  <div className="antenna-card-meta-row">
                    <span className="antenna-card-meta-label">Eliminada:</span>{' '}
                    <span
                      className="antenna-card-meta-value"
                      data-testid="station-eliminated-date"
                    >
                      {section.eliminatedDate}
                    </span>
                  </div>
                )}
              </div>

              <div
                className="antenna-card-freq-table"
                data-testid="frequency-table"
              >
                <div className="antenna-card-freq-header">
                  <span className="antenna-card-freq-col-date">Fecha</span>
                  <span className="antenna-card-freq-col-range">
                    Frecuencia (MHz)
                  </span>
                </div>

                {section.frequencyRows.length > 0 ? (
                  <div className="antenna-card-freq-body">
                    {section.frequencyRows.map((row, rowIdx) => {
                      const rowKey = `${section.antenna.id}::${row.normalizedFreq}`;
                      const isExpanded = Boolean(expandedRows[rowKey]);
                      const rowStatus = row.hasActive ? 'active' : 'deleted';
                      const rawSelectedIdx =
                        selectedDeclByRow[rowKey] ?? row.defaultSelectedIndex;
                      const selectedDeclIdx =
                        rawSelectedIdx >= 0 &&
                        rawSelectedIdx < row.declarations.length
                          ? rawSelectedIdx
                          : 0;
                      const selectedDecl =
                        row.declarations[selectedDeclIdx] ?? null;
                      const detailPanelId = `antenna-freq-detail-${sectionIdx}-${rowIdx}`;

                      return (
                        <div
                          key={row.normalizedFreq}
                          className={`antenna-card-freq-item${isExpanded ? ' is-expanded' : ''}`}
                        >
                          <button
                            type="button"
                            className="antenna-card-freq-row"
                            data-testid="frequency-row"
                            data-freq={row.normalizedFreq}
                            data-status={rowStatus}
                            aria-expanded={isExpanded}
                            aria-controls={detailPanelId}
                            onClick={() => handleToggleRow(rowKey)}
                          >
                            <span className="antenna-card-freq-cell-date">
                              <span
                                className={`antenna-card-year-pill${row.extraCount > 0 ? ' has-extra' : ''}`}
                                data-testid="frequency-year-pill"
                                data-status={rowStatus}
                                data-operator={section.operatorKey}
                              >
                                <span className="antenna-card-year-text mono">
                                  {row.oldestYear !== null
                                    ? String(row.oldestYear)
                                    : '—'}
                                </span>
                                {row.extraCount > 0 && (
                                  <span
                                    className="antenna-card-extra-badge mono"
                                    data-testid="frequency-extra-badge"
                                  >
                                    +{row.extraCount}
                                  </span>
                                )}
                              </span>
                            </span>

                            <span className="antenna-card-freq-cell-range">
                              <span
                                className="antenna-card-freq-value mono"
                                data-testid="frequency-range-value"
                              >
                                {row.displayFreq}
                              </span>
                            </span>
                          </button>

                          {isExpanded && selectedDecl && (
                            <div
                              id={detailPanelId}
                              className="antenna-card-detail-panel"
                              data-testid="frequency-detail-panel"
                            >
                              {row.declarations.length > 1 && (
                              <div
                                className="antenna-card-declaration-list"
                                data-testid="declaration-selector-list"
                                role="group"
                                aria-label="Declaraciones de frecuencia registradas"
                              >
                                {row.declarations.map((decl, declIdx) => {
                                  const isDeclSelected =
                                    declIdx === selectedDeclIdx;
                                  const declStatus = decl.isActive
                                    ? 'active'
                                    : 'deleted';
                                  return (
                                    <button
                                      key={`${decl.code}-${decl.isActive ? 'a' : 'd'}-${declIdx}`}
                                      type="button"
                                      className={`antenna-card-declaration-pill mono${isDeclSelected ? ' is-selected' : ''}`}
                                      data-testid="declaration-pill"
                                      data-status={declStatus}
                                      data-operator={section.operatorKey}
                                      aria-pressed={isDeclSelected}
                                      title={`${decl.code}${decl.isActive ? '' : ' (eliminada)'}`}
                                      onClick={() =>
                                        handleSelectDeclaration(rowKey, declIdx)
                                      }
                                    >
                                      {decl.year !== null
                                        ? String(decl.year)
                                        : '—'}
                                    </button>
                                  );
                                })}
                              </div>
                              )}

                              <dl className="antenna-card-detail-rows">
                                <div className="antenna-card-detail-row">
                                  <dt className="antenna-card-detail-label">
                                    Código de banda:
                                  </dt>
                                  <dd
                                    className="antenna-card-detail-value mono"
                                    data-testid="detail-band-code"
                                  >
                                    {selectedDecl.code}
                                  </dd>
                                </div>
                                <div className="antenna-card-detail-row">
                                  <dt className="antenna-card-detail-label">
                                    Correspondencia antena:
                                  </dt>
                                  <dd
                                    className="antenna-card-detail-value mono"
                                    data-testid="detail-antenna-correspondence"
                                  >
                                    {selectedDecl.antennaCorrespondence || '—'}
                                  </dd>
                                </div>
                                <div className="antenna-card-detail-row">
                                  <dt className="antenna-card-detail-label">
                                    Primera vez vista:
                                  </dt>
                                  <dd
                                    className="antenna-card-detail-value mono"
                                    data-testid="detail-first-seen"
                                  >
                                    {selectedDecl.firstSeen}
                                  </dd>
                                </div>
                                <div className="antenna-card-detail-row">
                                  <dt className="antenna-card-detail-label">
                                    Última vez actualizada:
                                  </dt>
                                  <dd
                                    className="antenna-card-detail-value mono"
                                    data-testid="detail-last-updated"
                                  >
                                    {selectedDecl.lastUpdated}
                                  </dd>
                                </div>
                                <div className="antenna-card-detail-row">
                                  <dt className="antenna-card-detail-label">
                                    Última vez vista:
                                  </dt>
                                  <dd
                                    className="antenna-card-detail-value mono"
                                    data-testid="detail-last-seen"
                                  >
                                    {selectedDecl.lastSeen}
                                  </dd>
                                </div>
                              </dl>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="antenna-card-freq-empty">
                    {section.isEliminated
                      ? 'Sin frecuencias históricas registradas para esta antena eliminada.'
                      : section.concesionesState === 'pending'
                        ? 'Frecuencias pendientes de sincronización incremental desde MINETUR.'
                        : 'Sin concesiones de frecuencia detalladas en la ficha oficial MINETUR.'}
                  </p>
                )}
              </div>
            </section>
          );
        })}

        <div
          className="antenna-card-actions"
          data-testid="antenna-card-actions"
        >
          <button
            type="button"
            className={`antenna-card-action-btn antenna-card-action-resaltar${isSiteHighlighted ? ' is-active' : ''}`}
            data-testid="action-resaltar"
            aria-pressed={isSiteHighlighted}
            onClick={handleToggleHighlight}
          >
            <LocateFixed size={15} aria-hidden="true" />
            <span>{isSiteHighlighted ? 'QUITAR RESALTADO' : 'RESALTAR'}</span>
          </button>

          <a
            href={viewModel.googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="antenna-card-action-btn antenna-card-action-mapa"
            data-testid="action-google-maps"
          >
            <MapIcon size={15} aria-hidden="true" />
            <span>MAPA</span>
          </a>

          <a
            href={viewModel.streetViewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="antenna-card-action-btn antenna-card-action-secondary"
            data-testid="action-street-view"
          >
            <Compass size={15} aria-hidden="true" />
            <span>Street View</span>
          </a>

          <button
            type="button"
            className={`antenna-card-action-btn antenna-card-action-secondary${copiedShare ? ' is-copied' : ''}`}
            data-testid="action-share"
            onClick={() => void handleCopyShare()}
          >
            {copiedShare ? (
              <>
                <Check size={15} aria-hidden="true" />
                <span>Copiado</span>
              </>
            ) : (
              <>
                <Share2 size={15} aria-hidden="true" />
                <span>Compartir</span>
              </>
            )}
          </button>
        </div>
      </div>
    </aside>
  );
}

export function AntennaInfoCard({
  antenna,
  allAntenas,
  colocatedSiteIndex,
  antenasUpdatedAt,
  novedades,
  eliminaciones,
  unicoDeclaredById,
  rmrDeclaredById,
  backhaulDeclaredById,
  highlightedAntenna,
  isMobileView = false,
  onClose,
  onTogglePermanentHighlight,
  baseHref,
  initialExpandedFreqs,
  initialSelectedDeclarationByFreq,
}: AntennaInfoCardProps) {
  const viewModel = useMemo(
    () =>
      antenna
        ? buildAntennaCardViewModel({
            antenna,
            allAntenas,
            colocatedSiteIndex,
            antenasUpdatedAt,
            novedades,
            eliminaciones,
            unicoDeclaredById,
            rmrDeclaredById,
            backhaulDeclaredById,
            baseHref,
          })
        : null,
    [
      antenna,
      allAntenas,
      colocatedSiteIndex,
      antenasUpdatedAt,
      novedades,
      eliminaciones,
      unicoDeclaredById,
      rmrDeclaredById,
      backhaulDeclaredById,
      baseHref,
    ],
  );

  if (!viewModel) {
    return null;
  }

  return (
    <AntennaInfoCardContent
      key={viewModel.primaryAntenna.id}
      viewModel={viewModel}
      highlightedAntenna={highlightedAntenna}
      isMobileView={isMobileView}
      onClose={onClose}
      onTogglePermanentHighlight={onTogglePermanentHighlight}
      initialExpandedFreqs={initialExpandedFreqs}
      initialSelectedDeclarationByFreq={initialSelectedDeclarationByFreq}
    />
  );
}
