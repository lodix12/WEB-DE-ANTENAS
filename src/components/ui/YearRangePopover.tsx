import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import {
  getSelectableDeclarationYearsGrid,
  normalizeDeclarationYearRange,
  type DeclarationYearRange,
} from '../../utils/yearMapFilter';

export interface YearRangePopoverProps {
  /** Rango de años actualmente aplicado (o `null` si no hay filtro por año) */
  appliedRange: DeclarationYearRange | null;
  /** Si está activo el modo "Solo antenas nuevas" en el filtro de año */
  appliedOnlyNewAntennas?: boolean;
  /** Si está activo el modo "TODAS" (muestra todas las antenas de la red manteniendo el resaltado del año) */
  appliedShowAllAntennas?: boolean;
  /** Conjunto de años que cuentan con al menos una antena o frecuencia declarada */
  availableYears: ReadonlySet<number>;
  /** Elemento ancla (botón `AÑO`) para posicionar el popover en escritorio */
  anchorRef: RefObject<HTMLElement | null>;
  /** Botón disparador para alinear con precisión la flecha del popover */
  triggerRef?: RefObject<HTMLElement | null>;
  /** Si la interfaz está en vista móvil (`isMobileView`) */
  isMobileView?: boolean;
  /** Aplicar el rango confirmado (`null` limpia el filtro de año) */
  onApply: (
    range: DeclarationYearRange | null,
    onlyNewAntennas?: boolean,
    showAllAntennas?: boolean,
  ) => void;
  /** Cerrar el popover sin aplicar cambios en borrador */
  onClose: () => void;
}

type SelectionStep = 'idle' | 'picking-end' | 'complete';

interface DesktopCoords {
  top: number;
  left: number;
  caretLeft: number;
  placement: 'above' | 'below';
}

const COMPACT_POPOVER_BREAKPOINT_PX = 640;
const DESKTOP_POPOVER_MAX_WIDTH = 396;
const VIEWPORT_MARGIN_PX = 12;
const POPOVER_OFFSET_PX = 12;

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function YearRangePopover({
  appliedRange,
  appliedOnlyNewAntennas = false,
  appliedShowAllAntennas = false,
  availableYears,
  anchorRef,
  triggerRef,
  isMobileView = false,
  onApply,
  onClose,
}: YearRangePopoverProps) {
  const [draftStart, setDraftStart] = useState<number | null>(() =>
    appliedRange ? normalizeDeclarationYearRange(appliedRange).start : null,
  );
  const [draftEnd, setDraftEnd] = useState<number | null>(() =>
    appliedRange ? normalizeDeclarationYearRange(appliedRange).end : null,
  );
  const [draftOnlyNew, setDraftOnlyNew] = useState<boolean>(
    appliedOnlyNewAntennas && !appliedShowAllAntennas,
  );
  const [draftShowAll, setDraftShowAll] = useState<boolean>(
    appliedShowAllAntennas,
  );
  const [selectionStep, setSelectionStep] = useState<SelectionStep>(() =>
    appliedRange !== null ? 'complete' : 'idle',
  );
  const [hoveredYear, setHoveredYear] = useState<number | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280,
  );
  const [desktopCoords, setDesktopCoords] = useState<DesktopCoords | null>(
    null,
  );

  const popoverRef = useRef<HTMLDivElement | null>(null);

  const useCompactTabs =
    isMobileView || viewportWidth <= COMPACT_POPOVER_BREAKPOINT_PX;

  const yearOptions = useMemo(
    () => getSelectableDeclarationYearsGrid(availableYears, appliedRange),
    [availableYears, appliedRange],
  );

  // Rango de vista previa en vivo únicamente mientras se pasa el ratón en 'picking-end'
  const previewRange = useMemo<DeclarationYearRange | null>(() => {
    if (
      selectionStep === 'picking-end' &&
      draftStart !== null &&
      hoveredYear !== null
    ) {
      return {
        start: Math.min(draftStart, hoveredYear),
        end: Math.max(draftStart, hoveredYear),
      };
    }
    return null;
  }, [selectionStep, draftStart, hoveredYear]);

  // Rango mostrado en la cuadrícula (vista previa activa o borrador actual)
  const displayedRange = useMemo<DeclarationYearRange | null>(() => {
    if (previewRange !== null) {
      return previewRange;
    }
    if (draftStart !== null && draftEnd !== null) {
      return {
        start: Math.min(draftStart, draftEnd),
        end: Math.max(draftStart, draftEnd),
      };
    }
    return null;
  }, [previewRange, draftStart, draftEnd]);

  const updateDesktopPosition = useCallback(() => {
    if (useCompactTabs || typeof window === 'undefined') {
      return;
    }
    const anchorEl = anchorRef.current;
    const popEl = popoverRef.current;
    if (!anchorEl || !popEl) {
      return;
    }

    const anchorRect = anchorEl.getBoundingClientRect();
    const triggerRect =
      triggerRef?.current?.getBoundingClientRect() ?? anchorRect;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const popWidth = Math.min(
      DESKTOP_POPOVER_MAX_WIDTH,
      Math.max(240, vw - VIEWPORT_MARGIN_PX * 2),
    );
    const popHeight = popEl.offsetHeight || 292;

    const clampedLeft = Math.max(
      VIEWPORT_MARGIN_PX,
      Math.min(anchorRect.left, vw - popWidth - VIEWPORT_MARGIN_PX),
    );

    const spaceAbove = anchorRect.top - VIEWPORT_MARGIN_PX - POPOVER_OFFSET_PX;
    const spaceBelow =
      vh - anchorRect.bottom - VIEWPORT_MARGIN_PX - POPOVER_OFFSET_PX;
    let placement: 'above' | 'below' = 'above';
    let top: number;

    if (spaceAbove >= popHeight || spaceAbove >= spaceBelow) {
      placement = 'above';
      top = Math.max(
        VIEWPORT_MARGIN_PX,
        anchorRect.top - popHeight - POPOVER_OFFSET_PX,
      );
    } else {
      placement = 'below';
      top = Math.min(
        vh - popHeight - VIEWPORT_MARGIN_PX,
        anchorRect.bottom + POPOVER_OFFSET_PX,
      );
    }

    const targetCenterX = triggerRect.left + triggerRect.width / 2;
    const caretLeft = Math.max(
      20,
      Math.min(popWidth - 20, targetCenterX - clampedLeft),
    );

    setDesktopCoords({
      top: Math.round(top),
      left: Math.round(clampedLeft),
      caretLeft: Math.round(caretLeft),
      placement,
    });
  }, [anchorRef, triggerRef, useCompactTabs]);

  useIsomorphicLayoutEffect(() => {
    updateDesktopPosition();
  }, [updateDesktopPosition, yearOptions.length]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleResize = () => {
      setViewportWidth(window.innerWidth);
      updateDesktopPosition();
    };
    const handleScroll = () => {
      updateDesktopPosition();
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [updateDesktopPosition]);

  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (popoverRef.current?.contains(target)) {
        return;
      }
      if (triggerRef?.current?.contains(target)) {
        return;
      }
      if (anchorRef.current?.contains(target)) {
        return;
      }
      onClose();
    };

    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [onClose, triggerRef, anchorRef]);

  function handleYearClick(year: number) {
    if (selectionStep !== 'picking-end' || draftStart === null) {
      setDraftStart(year);
      setDraftEnd(year);
      setSelectionStep('picking-end');
      setHoveredYear(null);
      return;
    }
    const start = Math.min(draftStart, year);
    const end = Math.max(draftStart, year);
    setDraftStart(start);
    setDraftEnd(end);
    setSelectionStep('complete');
    setHoveredYear(null);
  }

  function handleClear() {
    onApply(null, false, false);
  }

  function handleApply() {
    if (draftStart === null || draftEnd === null) {
      return;
    }
    onApply(
      normalizeDeclarationYearRange({ start: draftStart, end: draftEnd }),
      draftOnlyNew,
      draftShowAll,
    );
  }

  const startPillValue = previewRange?.start ?? draftStart ?? '—';
  const endPillValue =
    previewRange?.end ?? (selectionStep === 'picking-end' ? '…' : draftEnd) ?? '—';
  const isStartPillActive = selectionStep === 'idle';
  const isEndPillActive = selectionStep === 'picking-end';
  const isApplyDisabled = draftStart === null || draftEnd === null;

  const popoverStyle: CSSProperties | undefined = !useCompactTabs
    ? desktopCoords
      ? ({
          top: `${desktopCoords.top}px`,
          left: `${desktopCoords.left}px`,
          '--year-caret-left': `${desktopCoords.caretLeft}px`,
        } as CSSProperties)
      : {
          top: '12px',
          left: '12px',
          visibility: 'hidden',
        }
    : undefined;

  const popoverContent = (
    <>
      {useCompactTabs && (
        <div
          className="year-range-mobile-backdrop"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <div
        ref={popoverRef}
        id="declaration-year-range-popover"
        role="dialog"
        aria-modal={useCompactTabs ? 'true' : undefined}
        aria-label="Seleccionar rango de años de declaración"
        className={`year-range-popover${
          useCompactTabs
            ? ' is-compact-tabs'
            : desktopCoords?.placement === 'below'
              ? ' is-below'
              : ' is-above'
        }`}
        style={popoverStyle}
      >
        <div className="year-range-header">
          <div className="year-range-summary-pills" aria-live="polite">
            <div
              className={`year-range-pill is-start${
                isStartPillActive ? ' is-active' : ''
              }${draftStart !== null ? ' has-value' : ''}`}
            >
              <span className="year-range-pill-label">INICIO</span>
              <span className="year-range-pill-value mono">{startPillValue}</span>
            </div>
            <span className="year-range-pill-sep" aria-hidden="true">
              –
            </span>
            <div
              className={`year-range-pill is-end${
                isEndPillActive ? ' is-active' : ''
              }${previewRange !== null || (selectionStep === 'complete' && draftEnd !== null) ? ' has-value' : ''}`}
            >
              <span className="year-range-pill-label">FIN</span>
              <span className="year-range-pill-value mono">{endPillValue}</span>
            </div>
          </div>
          <p className="year-range-caption">
            Pulsa año inicial y final (1 clic o doble clic = 1 año)
          </p>
        </div>

        <div
          className="year-range-grid"
          role="group"
          aria-label="Años disponibles"
          onMouseLeave={() => {
            if (selectionStep === 'picking-end') {
              setHoveredYear(null);
            }
          }}
        >
          {yearOptions.map((year) => {
            const hasDeclarations = availableYears.has(year);
            const isHoverActive = previewRange !== null;
            const isStart =
              displayedRange !== null && year === displayedRange.start;
            const isEnd =
              displayedRange !== null &&
              year === displayedRange.end &&
              (selectionStep !== 'picking-end' || isHoverActive);
            const isInRange =
              displayedRange !== null &&
              year > displayedRange.start &&
              year < displayedRange.end;
            const isPreview =
              isHoverActive &&
              previewRange !== null &&
              year >= previewRange.start &&
              year <= previewRange.end &&
              year !== draftStart;

            // `aria-pressed` refleja el borrador comprometido (no el hover transitorio)
            const isPressed =
              selectionStep === 'picking-end' && draftStart !== null
                ? year === draftStart
                : draftStart !== null &&
                  draftEnd !== null &&
                  year >= Math.min(draftStart, draftEnd) &&
                  year <= Math.max(draftStart, draftEnd);

            const ariaParts = [`Año ${year}`];
            if (selectionStep === 'picking-end' && year === draftStart && !isHoverActive) {
              ariaParts.push('inicio seleccionado');
            } else if (isStart && isEnd) {
              ariaParts.push('inicio y fin seleccionados');
            } else if (isStart) {
              ariaParts.push('inicio seleccionado');
            } else if (isEnd) {
              ariaParts.push('fin seleccionado');
            } else if (isInRange) {
              ariaParts.push('en el rango');
            }
            if (hasDeclarations) {
              ariaParts.push('con declaraciones');
            } else {
              ariaParts.push('sin declaraciones registradas');
            }

            const cellClasses = [
              'year-range-cell',
              'mono',
              isStart ? 'is-start' : '',
              isEnd ? 'is-end' : '',
              isInRange ? 'is-in-range' : '',
              isPreview ? 'is-preview' : '',
              hasDeclarations ? 'has-declarations' : 'is-empty-year',
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <button
                key={year}
                type="button"
                data-year={year}
                className={cellClasses}
                aria-pressed={isPressed}
                aria-label={ariaParts.join(', ')}
                title={
                  hasDeclarations
                    ? `${year} · Con declaraciones registradas`
                    : `${year} · Sin declaraciones registradas`
                }
                onMouseEnter={() => {
                  if (selectionStep === 'picking-end') {
                    setHoveredYear(year);
                  }
                }}
                onClick={() => handleYearClick(year)}
              >
                <span className="year-range-cell-label">{year}</span>
                {hasDeclarations && (
                  <span className="year-range-cell-dot" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>

        <div className="year-range-footer">
          <button
            type="button"
            id="year-popover-clear-btn"
            className="year-range-btn-clear"
            onClick={handleClear}
            title="Quitar el filtro por año de declaración"
          >
            Limpiar
          </button>
          <button
            type="button"
            id="year-popover-show-all-btn"
            className={`year-range-btn-show-all${draftShowAll ? ' is-active' : ''}`}
            aria-pressed={draftShowAll}
            onClick={() => {
              setDraftShowAll((prev) => {
                const next = !prev;
                if (next) {
                  setDraftOnlyNew(false);
                }
                return next;
              });
            }}
            title={
              draftShowAll
                ? 'Mostrando todas las antenas de la red con el resaltado del año elegido (pulsa para volver a filtrar por el periodo)'
                : 'Mostrar todas las antenas de la red manteniendo el resaltado en verde, verde fosforito y gris del periodo elegido'
            }
          >
            TODAS
          </button>
          <button
            type="button"
            id="year-popover-only-new-btn"
            className={`year-range-btn-only-new${draftOnlyNew ? ' is-active' : ''}`}
            aria-pressed={draftOnlyNew}
            onClick={() => {
              setDraftOnlyNew((prev) => {
                const next = !prev;
                if (next) {
                  setDraftShowAll(false);
                }
                return next;
              });
            }}
            title={
              draftOnlyNew
                ? 'Mostrando solo antenas totalmente nuevas declaradas en el periodo (pulsa para incluir ampliaciones de frecuencia)'
                : 'Mostrar solo antenas totalmente nuevas declaradas en el periodo'
            }
          >
            Solo nuevas
          </button>
          <button
            type="button"
            id="year-popover-apply-btn"
            className="year-range-btn-apply"
            disabled={isApplyDisabled}
            onClick={handleApply}
          >
            Aplicar
          </button>
        </div>

        {!useCompactTabs && (
          <span className="year-range-caret" aria-hidden="true" />
        )}
      </div>
    </>
  );

  if (typeof document !== 'undefined') {
    return createPortal(popoverContent, document.body);
  }
  return popoverContent;
}
