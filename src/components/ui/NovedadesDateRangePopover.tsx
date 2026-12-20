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
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  SPANISH_MONTH_NAMES,
  SPANISH_WEEKDAYS_SHORT,
  buildCalendarMonthCells,
  formatIsoDateToDmy,
  getDefaultNovedadesDateRange,
  getSelectableCalendarYears,
  getTodayMadridIsoDate,
  isDefaultNovedadesDateRange,
  normalizeNovedadesDateRange,
  parseIsoDateParts,
  type NovedadesDateRange,
} from '../../utils/novedadesMapFilter';

export interface NovedadesDateRangePopoverProps {
  /** Rango actualmente aplicado (o `null` si está en el modo por defecto "últimos 7 días") */
  appliedRange: NovedadesDateRange | null;
  /** Si está activo el modo "Solo antenas nuevas" en el filtro de novedades */
  appliedOnlyNewAntennas?: boolean;
  /** Conjunto de días `"YYYY-MM-DD"` (Europe/Madrid) que contienen al menos 1 novedad */
  availableDates: ReadonlySet<string>;
  /** Elemento ancla (la tarjeta `NOVEDADES`) para posicionar el popover y su flecha en escritorio */
  anchorRef: RefObject<HTMLElement | null>;
  /** Botón de calendario para alinear con precisión la flecha inferior */
  triggerRef?: RefObject<HTMLElement | null>;
  /** Si la interfaz está en vista móvil (`isMobileView`) */
  isMobileView?: boolean;
  /** Estado de carga del catálogo de novedades */
  isLoadingDates?: boolean;
  /** Aplicar el rango confirmado (`null` indica volver al rango por defecto "últimos 7 días") */
  onApply: (range: NovedadesDateRange | null, onlyNewAntennas?: boolean) => void;
  /** Cerrar el popover sin aplicar cambios en borrador */
  onClose: () => void;
}

interface MonthViewState {
  year: number;
  monthIndex0: number;
}

interface DesktopCoords {
  top: number;
  left: number;
  caretLeft: number;
  placement: 'above' | 'below';
}

const COMPACT_POPOVER_BREAKPOINT_PX = 640;
const DESKTOP_POPOVER_MAX_WIDTH = 544;
const VIEWPORT_MARGIN_PX = 12;
const POPOVER_OFFSET_PX = 12;

function monthViewFromIso(iso: string, fallbackIso: string): MonthViewState {
  const parsed = parseIsoDateParts(iso) ?? parseIsoDateParts(fallbackIso);
  if (parsed) {
    return { year: parsed.year, monthIndex0: parsed.monthIndex0 };
  }
  const now = new Date();
  return { year: now.getUTCFullYear(), monthIndex0: now.getUTCMonth() };
}

function shiftMonthView(
  view: MonthViewState,
  deltaMonths: number,
  minYear: number,
  maxYear: number,
): MonthViewState {
  const total = view.year * 12 + view.monthIndex0 + deltaMonths;
  const minTotal = minYear * 12;
  const maxTotal = maxYear * 12 + 11;
  const clamped = Math.max(minTotal, Math.min(maxTotal, total));
  return {
    year: Math.floor(clamped / 12),
    monthIndex0: clamped % 12,
  };
}

export function NovedadesDateRangePopover({
  appliedRange,
  appliedOnlyNewAntennas = false,
  availableDates,
  anchorRef,
  triggerRef,
  isMobileView = false,
  isLoadingDates = false,
  onApply,
  onClose,
}: NovedadesDateRangePopoverProps) {
  const todayIso = useMemo(() => getTodayMadridIsoDate(), []);
  const defaultRange = useMemo(() => getDefaultNovedadesDateRange(), []);
  const initialRange = useMemo(
    () =>
      appliedRange
        ? normalizeNovedadesDateRange(appliedRange)
        : defaultRange,
    [appliedRange, defaultRange],
  );

  const [draftStart, setDraftStart] = useState<string>(initialRange.start);
  const [draftEnd, setDraftEnd] = useState<string>(initialRange.end);
  const [draftOnlyNew, setDraftOnlyNew] = useState<boolean>(
    appliedOnlyNewAntennas,
  );
  const [startView, setStartView] = useState<MonthViewState>(() =>
    monthViewFromIso(initialRange.start, todayIso),
  );
  const [endView, setEndView] = useState<MonthViewState>(() =>
    monthViewFromIso(initialRange.end, todayIso),
  );
  const [mobileTab, setMobileTab] = useState<'start' | 'end'>('start');
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280,
  );
  const [desktopCoords, setDesktopCoords] = useState<DesktopCoords | null>(
    null,
  );

  const popoverRef = useRef<HTMLDivElement | null>(null);

  const useCompactTabs =
    isMobileView || viewportWidth <= COMPACT_POPOVER_BREAKPOINT_PX;

  const selectableYears = useMemo(
    () =>
      getSelectableCalendarYears(
        availableDates,
        todayIso,
        draftStart,
        draftEnd,
      ),
    [availableDates, todayIso, draftStart, draftEnd],
  );
  const minYear = selectableYears[0] ?? startView.year;
  const maxYear = selectableYears[selectableYears.length - 1] ?? endView.year;

  const startCells = useMemo(
    () => buildCalendarMonthCells(startView.year, startView.monthIndex0),
    [startView.year, startView.monthIndex0],
  );
  const endCells = useMemo(
    () => buildCalendarMonthCells(endView.year, endView.monthIndex0),
    [endView.year, endView.monthIndex0],
  );

  const normalizedDraft = useMemo(
    () => normalizeNovedadesDateRange({ start: draftStart, end: draftEnd }),
    [draftStart, draftEnd],
  );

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
      Math.max(320, vw - VIEWPORT_MARGIN_PX * 2),
    );
    const popHeight = popEl.offsetHeight || 352;

    // Alinear el popover comenzando cerca del borde izquierdo del panel lateral,
    // extendiéndose suavemente sobre el mapa para mostrar INICIO y FIN amplios.
    const preferredLeft = Math.max(
      VIEWPORT_MARGIN_PX,
      Math.min(anchorRect.left - 86, vw - popWidth - VIEWPORT_MARGIN_PX),
    );
    const clampedLeft = Math.max(
      VIEWPORT_MARGIN_PX,
      Math.min(preferredLeft, vw - popWidth - VIEWPORT_MARGIN_PX),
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
      24,
      Math.min(popWidth - 24, targetCenterX - clampedLeft),
    );

    setDesktopCoords({
      top: Math.round(top),
      left: Math.round(clampedLeft),
      caretLeft: Math.round(caretLeft),
      placement,
    });
  }, [anchorRef, triggerRef, useCompactTabs]);

  useLayoutEffect(() => {
    updateDesktopPosition();
  }, [updateDesktopPosition, startCells.length, endCells.length]);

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
      onClose();
    };

    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [onClose, triggerRef]);

  function handleSelectStartDay(dayIso: string) {
    setDraftStart(dayIso);
    if (dayIso > draftEnd) {
      setDraftEnd(dayIso);
      setEndView(monthViewFromIso(dayIso, todayIso));
    }
  }

  function handleSelectEndDay(dayIso: string) {
    setDraftEnd(dayIso);
    if (dayIso < draftStart) {
      setDraftStart(dayIso);
      setStartView(monthViewFromIso(dayIso, todayIso));
    }
  }

  function handleConfirmApply() {
    if (isDefaultNovedadesDateRange(normalizedDraft)) {
      onApply(null, draftOnlyNew);
    } else {
      onApply(normalizedDraft, draftOnlyNew);
    }
  }

  function renderCalendarPane(kind: 'start' | 'end') {
    const isStartPane = kind === 'start';
    const view = isStartPane ? startView : endView;
    const cells = isStartPane ? startCells : endCells;
    const setView = isStartPane ? setStartView : setEndView;
    const handleDayClick = isStartPane
      ? handleSelectStartDay
      : handleSelectEndDay;

    const atMinMonth = view.year <= minYear && view.monthIndex0 === 0;
    const atMaxMonth = view.year >= maxYear && view.monthIndex0 === 11;

    return (
      <div
        className={`novedades-cal-pane ${isStartPane ? 'is-start' : 'is-end'}`}
        aria-label={
          isStartPane ? 'Calendario de fecha de inicio' : 'Calendario de fecha de fin'
        }
      >
        <div className="novedades-cal-pane-header">
          <span className="novedades-cal-pane-label">
            {isStartPane ? 'INICIO' : 'FIN'}
          </span>
          <div className="novedades-cal-year-wrap">
            <select
              id={`novedades-cal-year-${kind}`}
              className="novedades-cal-year-select mono"
              aria-label={isStartPane ? 'Año de inicio' : 'Año de fin'}
              value={view.year}
              onChange={(e) => {
                const nextYear = Number(e.target.value);
                if (Number.isFinite(nextYear)) {
                  setView((prev) => ({ ...prev, year: nextYear }));
                }
              }}
            >
              {selectableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
            <ChevronDown
              size={12}
              strokeWidth={2.5}
              className="novedades-cal-year-chevron"
              aria-hidden="true"
            />
          </div>
        </div>

        <div className="novedades-cal-pane-body">
          <div className="novedades-cal-month-nav">
            <button
              type="button"
              className="novedades-cal-nav-btn"
              onClick={() =>
                setView((prev) => shiftMonthView(prev, -1, minYear, maxYear))
              }
              disabled={atMinMonth}
              aria-label={
                isStartPane ? 'Mes anterior (inicio)' : 'Mes anterior (fin)'
              }
            >
              <ChevronLeft size={14} strokeWidth={2.4} aria-hidden="true" />
            </button>
            <span className="novedades-cal-month-title">
              {SPANISH_MONTH_NAMES[view.monthIndex0]}
            </span>
            <button
              type="button"
              className="novedades-cal-nav-btn"
              onClick={() =>
                setView((prev) => shiftMonthView(prev, 1, minYear, maxYear))
              }
              disabled={atMaxMonth}
              aria-label={
                isStartPane ? 'Mes siguiente (inicio)' : 'Mes siguiente (fin)'
              }
            >
              <ChevronRight size={14} strokeWidth={2.4} aria-hidden="true" />
            </button>
          </div>

          <div className="novedades-cal-weekdays" aria-hidden="true">
            {SPANISH_WEEKDAYS_SHORT.map((dayName) => (
              <span key={dayName} className="novedades-cal-weekday">
                {dayName}
              </span>
            ))}
          </div>

          <div className="novedades-cal-grid" role="grid">
            {cells.map((cell, idx) => {
              if (!cell.iso || cell.day === null) {
                return (
                  <span
                    key={`blank-${kind}-${idx}`}
                    className="novedades-cal-cell is-empty"
                    aria-hidden="true"
                  />
                );
              }

              const dayIso = cell.iso;
              const isFuture = dayIso > todayIso;
              const isToday = dayIso === todayIso;
              const isSelectedStart = dayIso === normalizedDraft.start;
              const isSelectedEnd = dayIso === normalizedDraft.end;
              const isInRange =
                dayIso > normalizedDraft.start && dayIso < normalizedDraft.end;
              const hasNovedades = availableDates.has(dayIso);

              const cellClasses = [
                'novedades-cal-cell',
                'novedades-cal-day',
                isSelectedStart ? 'is-start-day' : '',
                isSelectedEnd ? 'is-end-day' : '',
                isInRange ? 'is-in-range' : '',
                isToday ? 'is-today' : '',
                isFuture ? 'is-future' : '',
                hasNovedades ? 'has-novedades' : '',
              ]
                .filter(Boolean)
                .join(' ');

              const dmyLabel = formatIsoDateToDmy(dayIso);
              const ariaLabel = hasNovedades
                ? `${dmyLabel} (con novedades registradas)`
                : dmyLabel;

              return (
                <button
                  key={dayIso}
                  type="button"
                  className={cellClasses}
                  disabled={isFuture}
                  onClick={() => handleDayClick(dayIso)}
                  aria-label={ariaLabel}
                  aria-pressed={isStartPane ? isSelectedStart : isSelectedEnd}
                  title={
                    isFuture
                      ? 'Fecha futura no disponible'
                      : hasNovedades
                        ? `${dmyLabel} · Hay novedades registradas`
                        : dmyLabel
                  }
                >
                  <span className="novedades-cal-day-num">{cell.day}</span>
                  {hasNovedades && (
                    <span className="novedades-cal-day-dot" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  const popoverStyle: CSSProperties | undefined = !useCompactTabs
    ? desktopCoords
      ? ({
          top: `${desktopCoords.top}px`,
          left: `${desktopCoords.left}px`,
          '--novedades-caret-left': `${desktopCoords.caretLeft}px`,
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
          className="novedades-cal-mobile-backdrop"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <div
        ref={popoverRef}
        id="novedades-date-range-popover"
        role="dialog"
        aria-modal={useCompactTabs ? 'true' : undefined}
        aria-label="Seleccionar rango de fechas de novedades"
        className={`novedades-cal-popover${
          useCompactTabs
            ? ' is-compact-tabs'
            : desktopCoords?.placement === 'below'
              ? ' is-below'
              : ' is-above'
        }`}
        style={popoverStyle}
      >
        {useCompactTabs && (
          <div
            className="novedades-cal-mobile-tabs"
            role="tablist"
            aria-label="Elegir fecha de inicio o fin"
          >
            <button
              type="button"
              role="tab"
              id="novedades-cal-tab-start"
              aria-selected={mobileTab === 'start'}
              className={`novedades-cal-mobile-tab is-start${
                mobileTab === 'start' ? ' is-active' : ''
              }`}
              onClick={() => setMobileTab('start')}
            >
              <span className="novedades-cal-mobile-tab-title">Inicio</span>
              <span className="novedades-cal-mobile-tab-date mono">
                {formatIsoDateToDmy(normalizedDraft.start)}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              id="novedades-cal-tab-end"
              aria-selected={mobileTab === 'end'}
              className={`novedades-cal-mobile-tab is-end${
                mobileTab === 'end' ? ' is-active' : ''
              }`}
              onClick={() => setMobileTab('end')}
            >
              <span className="novedades-cal-mobile-tab-title">Fin</span>
              <span className="novedades-cal-mobile-tab-date mono">
                {formatIsoDateToDmy(normalizedDraft.end)}
              </span>
            </button>
          </div>
        )}

        <div className="novedades-cal-panes">
          {useCompactTabs ? (
            renderCalendarPane(mobileTab)
          ) : (
            <>
              {renderCalendarPane('start')}
              {renderCalendarPane('end')}
            </>
          )}
        </div>

        <div className="novedades-cal-footer">
          <div
            className="novedades-cal-range-pill mono"
            title={
              isLoadingDates
                ? 'Cargando días con novedades…'
                : 'Rango de fechas seleccionado (hora de España)'
            }
          >
            {formatIsoDateToDmy(normalizedDraft.start)} –{' '}
            {formatIsoDateToDmy(normalizedDraft.end)}
          </div>

          <div className="novedades-cal-footer-actions">
            <button
              type="button"
              id="novedades-cal-only-new-btn"
              className={`novedades-cal-only-new-btn${draftOnlyNew ? ' is-active' : ''}`}
              aria-pressed={draftOnlyNew}
              onClick={() => setDraftOnlyNew((prev) => !prev)}
              title={
                draftOnlyNew
                  ? 'Mostrando solo antenas totalmente nuevas en este periodo (pulsa para incluir frecuencias nuevas)'
                  : 'Mostrar solo antenas totalmente nuevas en este periodo'
              }
            >
              Solo nuevas
            </button>
            <button
              type="button"
              id="novedades-cal-apply-btn"
              className="novedades-cal-apply-btn"
              onClick={handleConfirmApply}
            >
              Aplicar
            </button>
          </div>
        </div>

        {!useCompactTabs && (
          <span className="novedades-cal-caret" aria-hidden="true" />
        )}
      </div>
    </>
  );

  if (typeof document !== 'undefined') {
    return createPortal(popoverContent, document.body);
  }
  return popoverContent;
}
