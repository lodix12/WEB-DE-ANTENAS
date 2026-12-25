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

export const PRTR_STARS_PATH =
  'M4.28,6.04L4.53,6.75L5.28,6.77L4.68,7.22L4.90,7.94L4.28,7.51L3.66,7.94L3.88,7.22L3.28,6.77L4.03,6.75Z ' +
  'M1.79,9.84L2.10,10.73L3.05,10.75L2.29,11.32L2.57,12.23L1.79,11.69L1.01,12.23L1.29,11.32L0.53,10.75L1.48,10.73Z ' +
  'M2.03,14.73L2.40,15.79L3.51,15.81L2.62,16.48L2.95,17.55L2.03,16.91L1.11,17.55L1.44,16.48L0.55,15.81L1.66,15.79Z ' +
  'M6.00,19.27L6.42,20.49L7.71,20.51L6.68,21.29L7.06,22.53L6.00,21.79L4.94,22.53L5.32,21.29L4.29,20.51L5.58,20.49Z';

/**
 * Emblema vectorial del Plan de Recuperación, Transformación y Resiliencia (PRTR)
 * sin texto inferior: monograma "T" roja, arco superior de la "R" en amarillo,
 * pierna diagonal inferior derecha en rojo y arco de 4 estrellas amarillas de 5 puntas.
 */
export function PrtrIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 28 24"
      width="18"
      height="15"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* 4 estrellas amarillas en arco a la izquierda de la T */}
      <path d={PRTR_STARS_PATH} fill="#EFC711" />
      {/* Letra T roja */}
      <path d="M5 0.2 H17.6 V4.6 H13.6 V23.6 H9 V4.6 H5 Z" fill="#BD1717" />
      {/* Arco superior y travesaño central de la R en amarillo */}
      <path
        d="M18.4 0.2 H18.9 A8.1 8.2 0 0 1 18.9 16.6 H14.4 V12.2 H18.4 A3.7 3.8 0 0 0 18.4 4.6 Z"
        fill="#EFC711"
      />
      {/* Pierna diagonal inferior derecha de la R en rojo */}
      <path
        d="M17.8 17.6 Q20.6 17.5 22.7 16.5 L27.4 23.6 H21.8 Z"
        fill="#BD1717"
      />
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

/**
 * Icono vectorial simétrico de microcélula/domo circular para el bloque "MICROS":
 * domo circular con borde negro oscuro, núcleo emisor verde azulado (teal) y 3 ondas
 * concéntricas cian/esmeralda orientadas hacia fuera respecto al título "MICROS".
 * - `side="left"`: domo cerca del título (`cx=21.5`) y ondas hacia la izquierda.
 * - `side="right"`: domo cerca del título (`cx=12.5`) y ondas hacia la derecha.
 */
export function MicroCellIcon({
  side,
  className,
}: {
  side: 'left' | 'right';
  className?: string;
}) {
  const isLeft = side === 'left';
  const cx = isLeft ? 21.5 : 12.5;

  return (
    <svg
      className={className}
      data-micro-icon-side={side}
      viewBox="0 0 34 22"
      width="27"
      height="17"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Halo sutil de contraste en modo oscuro para perfilar el borde negro */}
      <circle
        cx={cx}
        cy="11"
        r="7.1"
        stroke="var(--map-micro-icon-halo, transparent)"
        strokeWidth="1"
      />

      {/* Domo circular con borde negro oscuro reflejando el marcador Micro del mapa */}
      <circle
        cx={cx}
        cy="11"
        r="6"
        fill="var(--map-micro-icon-dome, #f0fdfa)"
        stroke="var(--map-micro-icon-border, #0f172a)"
        strokeWidth="2.3"
      />

      {/* Núcleo emisor central en verde azulado oscuro (teal) */}
      <circle
        cx={cx}
        cy="11"
        r="2.1"
        fill="var(--map-micro-icon-core, #0f766e)"
      />

      {/* 3 ondas concéntricas cian/esmeralda radiando hacia fuera (espejo exacto en x=17) */}
      <g strokeWidth="1.65" strokeLinecap="round">
        {isLeft ? (
          <>
            <path
              d="M12.67 6.31 A10 10 0 0 0 12.67 15.69"
              stroke="var(--map-micro-icon-waves, #06b6d4)"
            />
            <path
              d="M9.81 4.25 A13.5 13.5 0 0 0 9.81 17.75"
              stroke="var(--map-micro-icon-waves, #06b6d4)"
            />
            <path
              d="M6.93 2.24 A17 17 0 0 0 6.93 19.76"
              stroke="var(--map-micro-icon-waves-outer, #10b981)"
            />
          </>
        ) : (
          <>
            <path
              d="M21.33 6.31 A10 10 0 0 1 21.33 15.69"
              stroke="var(--map-micro-icon-waves, #06b6d4)"
            />
            <path
              d="M24.19 4.25 A13.5 13.5 0 0 1 24.19 17.75"
              stroke="var(--map-micro-icon-waves, #06b6d4)"
            />
            <path
              d="M27.07 2.24 A17 17 0 0 1 27.07 19.76"
              stroke="var(--map-micro-icon-waves-outer, #10b981)"
            />
          </>
        )}
      </g>
    </svg>
  );
}

/**
 * Silueta vectorial de lápida (cabecera en arco, cruz grabada en negativo y zócalo base)
 * para el botón "Cementerio" del menú de capas cartográficas. Usa `currentColor` para
 * adaptarse automáticamente a estados inactivo/activo y temas claro/oscuro.
 */
export function CemeteryIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 20 20"
      width="15"
      height="15"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Lápida arqueada con cruz grabada en negativo */}
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M4.6 14.9 V7.3 A5.4 5.4 0 0 1 15.4 7.3 V14.9 Z M9.2 4.9 H10.8 V7.0 H13.1 V8.6 H10.8 V12.3 H9.2 V8.6 H6.9 V7.0 H9.2 Z"
        fill="currentColor"
      />
      {/* Zócalo base de la lápida */}
      <rect x="2.5" y="16" width="15" height="2.2" rx="1" fill="currentColor" />
    </svg>
  );
}

/**
 * Icono vectorial de cable de fibra óptica para UNICO 5G Backhaul:
 * funda cilíndrica inferior con borde superior elíptico abierto y 5 hebras de fibra
 * emergiendo simétricamente (1 central recta + 2 interiores + 2 exteriores en ángulo)
 * rematadas en puntos circulares. Usa `currentColor` para adaptarse a modo claro y oscuro.
 */
export function FiberBackhaulIcon({
  className,
  size,
}: {
  className?: string;
  size?: number;
}) {
  const dimension = size ?? 18;

  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width={dimension}
      height={dimension}
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      {/* Funda cilíndrica inferior con boca elíptica frontal y base redondeada */}
      <path
        d="M5.6 11.4 A6.4 2.1 0 0 0 18.4 11.4 V20.2 A6.4 2.2 0 0 1 5.6 20.2 Z"
        fill="currentColor"
      />
      {/* Labios laterales del borde superior elíptico abierto del cilindro */}
      <path
        d="M6.18 11.4 A5.82 1.75 0 0 1 7.45 10.31 M17.82 11.4 A5.82 1.75 0 0 0 16.55 10.31"
        stroke="currentColor"
        strokeWidth="1.15"
        strokeLinecap="round"
      />
      {/* 5 hebras de fibra óptica emergiendo simétricamente desde el interior del cable */}
      <g
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* Hebra central vertical (más alta) */}
        <path d="M12 12.1 V3.0" />
        {/* Hebras interiores en ángulo */}
        <path d="M10.25 11.95 V6.8 L8.1 4.65" />
        <path d="M13.75 11.95 V6.8 L15.9 4.65" />
        {/* Hebras exteriores más cortas */}
        <path d="M8.5 11.6 V8.85 L6.2 6.55" />
        <path d="M15.5 11.6 V8.85 L17.8 6.55" />
      </g>
      {/* Nodos circulares sólidos en la punta de cada hebra */}
      <g fill="currentColor">
        <circle cx="12" cy="2.55" r="1.15" />
        <circle cx="7.9" cy="4.45" r="1.1" />
        <circle cx="16.1" cy="4.45" r="1.1" />
        <circle cx="6.0" cy="6.35" r="1.1" />
        <circle cx="18.0" cy="6.35" r="1.1" />
      </g>
    </svg>
  );
}


