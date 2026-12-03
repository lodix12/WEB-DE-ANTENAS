export const EU_FLAG_STARS_PATH =
  'M12.00,1.65L12.26,2.44L13.09,2.44L12.43,2.94L12.68,3.73L12.00,3.25L11.32,3.73L11.57,2.94L10.91,2.44L11.74,2.44Z ' +
  'M14.60,2.35L14.86,3.13L15.69,3.14L15.03,3.64L15.28,4.43L14.60,3.95L13.92,4.43L14.17,3.64L13.51,3.14L14.34,3.13Z ' +
  'M16.50,4.25L16.77,5.04L17.60,5.04L16.93,5.54L17.18,6.33L16.50,5.85L15.83,6.33L16.08,5.54L15.41,5.04L16.24,5.04Z ' +
  'M17.20,6.85L17.46,7.64L18.29,7.64L17.63,8.14L17.88,8.93L17.20,8.45L16.52,8.93L16.77,8.14L16.11,7.64L16.94,7.64Z ' +
  'M16.50,9.45L16.77,10.24L17.60,10.24L16.93,10.74L17.18,11.53L16.50,11.05L15.83,11.53L16.08,10.74L15.41,10.24L16.24,10.24Z ' +
  'M14.60,11.35L14.86,12.14L15.69,12.15L15.03,12.64L15.28,13.43L14.60,12.95L13.92,13.43L14.17,12.64L13.51,12.15L14.34,12.14Z ' +
  'M12.00,12.05L12.26,12.84L13.09,12.84L12.43,13.34L12.68,14.13L12.00,13.65L11.32,14.13L11.57,13.34L10.91,12.84L11.74,12.84Z ' +
  'M9.40,11.35L9.66,12.14L10.49,12.15L9.83,12.64L10.08,13.43L9.40,12.95L8.72,13.43L8.97,12.64L8.31,12.15L9.14,12.14Z ' +
  'M7.50,9.45L7.76,10.24L8.59,10.24L7.92,10.74L8.17,11.53L7.50,11.05L6.82,11.53L7.07,10.74L6.40,10.24L7.23,10.24Z ' +
  'M6.80,6.85L7.06,7.64L7.89,7.64L7.23,8.14L7.48,8.93L6.80,8.45L6.12,8.93L6.37,8.14L5.71,7.64L6.54,7.64Z ' +
  'M7.50,4.25L7.76,5.04L8.59,5.04L7.92,5.54L8.17,6.33L7.50,5.85L6.82,6.33L7.07,5.54L6.40,5.04L7.23,5.04Z ' +
  'M9.40,2.35L9.66,3.13L10.49,3.14L9.83,3.64L10.08,4.43L9.40,3.95L8.72,4.43L8.97,3.64L8.31,3.14L9.14,3.13Z';

export function EuFlagIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 16"
      width="18"
      height="12"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="24" height="16" rx="2.2" fill="#003399" />
      <path d={EU_FLAG_STARS_PATH} fill="#FFCC00" />
    </svg>
  );
}

/**
 * Icono vectorial de Cartel 5G (panel cuadrado marrón con soportes laterales,
 * rótulo "5G" morado siempre al derecho y 3 ondas doradas orientadas hacia fuera).
 * - `side="left"`: ondas hacia la izquierda y soportes hacia la derecha (hacia el título).
 * - `side="right"`: soportes hacia la izquierda (hacia el título) y ondas hacia la derecha.
 */
export function Cartel5gIcon({
  side,
  className,
}: {
  side: 'left' | 'right';
  className?: string;
}) {
  const isLeft = side === 'left';

  return (
    <svg
      className={className}
      data-cartel-icon-side={side}
      viewBox="0 0 34 22"
      width="27"
      height="17"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Soportes horizontales de anclaje */}
      <g
        stroke="var(--map-cartel-icon-frame, #5c2d0c)"
        strokeWidth="1.9"
        strokeLinecap="round"
      >
        {isLeft ? (
          <>
            <line x1="27.5" y1="8.4" x2="33" y2="8.4" />
            <line x1="27.5" y1="13.6" x2="33" y2="13.6" />
          </>
        ) : (
          <>
            <line x1="1" y1="8.4" x2="6.5" y2="8.4" />
            <line x1="1" y1="13.6" x2="6.5" y2="13.6" />
          </>
        )}
      </g>

      {/* Panel cuadrado marrón con fondo claro para máxima legibilidad del "5G" */}
      <rect
        x={isLeft ? 11.5 : 6.5}
        y="3.5"
        width="16"
        height="15"
        rx="2.4"
        fill="var(--map-cartel-icon-bg, #fffaf5)"
        stroke="var(--map-cartel-icon-frame, #5c2d0c)"
        strokeWidth="1.9"
      />

      {/* Rótulo "5G" morado siempre orientado al derecho */}
      <g
        transform={isLeft ? 'translate(5 0)' : undefined}
        stroke="var(--map-cartel-icon-text, #7c3aed)"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M13.3 7.5 H9.7 V10.7 H12.2 C13.2 10.7 13.7 11.4 13.7 12.6 C13.7 13.8 12.9 14.6 11.6 14.6 C10.6 14.6 9.9 14.1 9.6 13.4" />
        <path d="M19.5 8.6 C19.0 7.9 18.2 7.5 17.3 7.5 C15.8 7.5 15.0 8.8 15.0 11.0 C15.0 13.3 15.8 14.6 17.5 14.6 C18.8 14.6 19.6 13.7 19.6 12.4 V11.2 H17.6" />
      </g>

      {/* 3 ondas de emisión doradas radiando hacia fuera */}
      <g
        stroke="var(--map-cartel-icon-waves, #f59e0b)"
        strokeWidth="1.65"
        strokeLinecap="round"
      >
        {isLeft ? (
          <>
            <path d="M9.12 8.86 A3.2 3.2 0 0 0 9.12 13.14" />
            <path d="M7.19 6.54 A6.2 6.2 0 0 0 7.19 15.46" />
            <path d="M5.34 4.16 A9.2 9.2 0 0 0 5.34 17.84" />
          </>
        ) : (
          <>
            <path d="M24.88 8.86 A3.2 3.2 0 0 1 24.88 13.14" />
            <path d="M26.81 6.54 A6.2 6.2 0 0 1 26.81 15.46" />
            <path d="M28.66 4.16 A9.2 9.2 0 0 1 28.66 17.84" />
          </>
        )}
      </g>
    </svg>
  );
}
