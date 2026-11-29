import {
  ANTENNA_LONG_PRESS_DURATION_MS,
  ANTENNA_LONG_PRESS_MOVE_TOLERANCE_PX,
} from '../types/map';

export interface LongPressTrackerOptions<T> {
  durationMs?: number;
  moveTolerancePx?: number;
  clickSuppressionMs?: number;
  contextMenuSuppressionMs?: number;
  now?: () => number;
  onTrigger: (payload: T) => void;
}

export interface LongPressTracker<T> {
  notePointerDown: (pointerId: number) => boolean;
  arm: (pointerId: number, clientX: number, clientY: number, payload: T) => void;
  notePointerMove: (
    pointerId: number,
    clientX: number,
    clientY: number,
  ) => void;
  notePointerUp: (pointerId: number) => void;
  cancelPending: () => void;
  resetPointers: () => void;
  consumeSuppressedClick: () => boolean;
  shouldSuppressContextMenu: () => boolean;
  isPending: () => boolean;
  destroy: () => void;
}

interface PendingPress<T> {
  pointerId: number;
  startX: number;
  startY: number;
  payload: T;
  timerId: ReturnType<typeof setTimeout>;
}

/**
 * Controlador determinista de pulsación prolongada (ratón, táctil y lápiz) con:
 * - cancelación por desplazamiento (> tolerancia) o gesto multitáctil (pinch/zoom),
 * - supresión exacta del `click` residual al soltar tras disparar la pulsación larga
 *   sin importar cuánto tiempo se haya mantenido pulsado,
 * - supresión del menú contextual nativo durante o inmediatamente tras la pulsación larga.
 */
export function createLongPressTracker<T>(
  options: LongPressTrackerOptions<T>,
): LongPressTracker<T> {
  const durationMs = options.durationMs ?? ANTENNA_LONG_PRESS_DURATION_MS;
  const moveTolerancePx =
    options.moveTolerancePx ?? ANTENNA_LONG_PRESS_MOVE_TOLERANCE_PX;
  const clickSuppressionMs = options.clickSuppressionMs ?? 800;
  const contextMenuSuppressionMs = options.contextMenuSuppressionMs ?? 800;
  const now = options.now ?? (() => Date.now());

  const activePointerIds = new Set<number>();
  let pending: PendingPress<T> | null = null;
  let triggeredPointerId: number | null = null;
  let suppressNextClick = false;
  let suppressClickUntil = 0;
  let suppressContextMenuUntil = 0;

  const cancelPending = () => {
    if (pending !== null) {
      clearTimeout(pending.timerId);
      pending = null;
    }
  };

  const notePointerDown = (pointerId: number): boolean => {
    activePointerIds.add(pointerId);
    if (activePointerIds.size > 1) {
      cancelPending();
      return false;
    }
    // Un nuevo toque/clic limpio nunca debe heredar una supresión caducada del gesto anterior
    suppressNextClick = false;
    suppressClickUntil = 0;
    return true;
  };

  const arm = (
    pointerId: number,
    clientX: number,
    clientY: number,
    payload: T,
  ) => {
    cancelPending();
    if (activePointerIds.size > 1) {
      return;
    }
    activePointerIds.add(pointerId);
    const timerId = setTimeout(() => {
      if (!pending || pending.pointerId !== pointerId) {
        return;
      }
      const firedPayload = pending.payload;
      pending = null;
      triggeredPointerId = pointerId;
      suppressNextClick = true;
      suppressClickUntil = Number.POSITIVE_INFINITY;
      suppressContextMenuUntil = Number.POSITIVE_INFINITY;
      options.onTrigger(firedPayload);
    }, durationMs);

    pending = {
      pointerId,
      startX: clientX,
      startY: clientY,
      payload,
      timerId,
    };
  };

  const notePointerMove = (
    pointerId: number,
    clientX: number,
    clientY: number,
  ) => {
    if (!pending || pending.pointerId !== pointerId) {
      return;
    }
    const dx = clientX - pending.startX;
    const dy = clientY - pending.startY;
    if (dx * dx + dy * dy > moveTolerancePx * moveTolerancePx) {
      cancelPending();
    }
  };

  const notePointerUp = (pointerId: number) => {
    activePointerIds.delete(pointerId);
    if (pending && pending.pointerId === pointerId) {
      cancelPending();
    }
    if (triggeredPointerId === pointerId) {
      triggeredPointerId = null;
      const currentNow = now();
      if (suppressNextClick) {
        suppressClickUntil = currentNow + clickSuppressionMs;
      }
      suppressContextMenuUntil = currentNow + contextMenuSuppressionMs;
    }
  };

  const resetPointers = () => {
    activePointerIds.clear();
    cancelPending();
    if (triggeredPointerId !== null) {
      triggeredPointerId = null;
      const currentNow = now();
      if (suppressNextClick) {
        suppressClickUntil = currentNow + clickSuppressionMs;
      }
      suppressContextMenuUntil = currentNow + contextMenuSuppressionMs;
    }
  };

  const consumeSuppressedClick = (): boolean => {
    if (!suppressNextClick) {
      return false;
    }
    const active = now() <= suppressClickUntil;
    suppressNextClick = false;
    suppressClickUntil = 0;
    return active;
  };

  const shouldSuppressContextMenu = (): boolean => {
    return (
      pending !== null ||
      triggeredPointerId !== null ||
      now() <= suppressContextMenuUntil
    );
  };

  const isPending = (): boolean => pending !== null;

  const destroy = () => {
    cancelPending();
    activePointerIds.clear();
    triggeredPointerId = null;
    suppressNextClick = false;
    suppressClickUntil = 0;
    suppressContextMenuUntil = 0;
  };

  return {
    notePointerDown,
    arm,
    notePointerMove,
    notePointerUp,
    cancelPending,
    resetPointers,
    consumeSuppressedClick,
    shouldSuppressContextMenu,
    isPending,
    destroy,
  };
}
