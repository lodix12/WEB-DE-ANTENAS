import type { OperatorKey } from '../../types/antena';

export interface OperatorLogoProps {
  operator: OperatorKey;
  size?: number;
  className?: string;
}

/**
 * Logotipos SVG inline sin dependencias externas (100 % compatibles offline/PWA)
 * para Telefónica, DIGI, Orange, Vodafone y un icono genérico de torre para otros operadores.
 */
export function OperatorLogo({
  operator,
  size = 24,
  className,
}: OperatorLogoProps) {
  const combinedClassName = className
    ? `antenna-card-operator-logo ${className}`
    : 'antenna-card-operator-logo';

  if (operator === 'movistar') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 28 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={combinedClassName}
        data-testid="operator-logo"
        data-operator="movistar"
        aria-hidden="true"
        focusable="false"
      >
        <circle cx="6.2" cy="6.2" r="3.4" fill="currentColor" />
        <circle cx="14" cy="6.2" r="3.4" fill="currentColor" />
        <circle cx="21.8" cy="6.2" r="3.4" fill="currentColor" />
        <circle cx="14" cy="14" r="3.4" fill="currentColor" />
        <circle cx="14" cy="21.8" r="3.4" fill="currentColor" />
      </svg>
    );
  }

  if (operator === 'digi') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 28 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={combinedClassName}
        data-testid="operator-logo"
        data-operator="digi"
        aria-hidden="true"
        focusable="false"
      >
        <rect x="1.5" y="1.5" width="25" height="25" rx="6.5" fill="currentColor" />
        <path
          d="M6.8 8.2h4.2c3.5 0 5.8 2.2 5.8 5.8s-2.3 5.8-5.8 5.8H6.8V8.2zm2.9 2.5v6.6H11c2 0 3.1-1.2 3.1-3.3s-1.1-3.3-3.1-3.3H9.7z"
          fill="#ffffff"
        />
        <path
          d="M18.3 10.6a4.8 4.8 0 0 1 0 6.8"
          stroke="#ffffff"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        <path
          d="M20.9 8.2a8.2 8.2 0 0 1 0 11.6"
          stroke="#ffffff"
          strokeWidth="2.1"
          strokeLinecap="round"
          opacity="0.88"
        />
      </svg>
    );
  }

  if (operator === 'orange') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 28 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={combinedClassName}
        data-testid="operator-logo"
        data-operator="orange"
        aria-hidden="true"
        focusable="false"
      >
        <rect x="2" y="2" width="24" height="24" rx="3" fill="currentColor" />
        <circle
          cx="10.2"
          cy="17.8"
          r="3.4"
          stroke="#ffffff"
          strokeWidth="2.3"
        />
        <rect x="15.8" y="16.6" width="6.8" height="2.4" rx="1.2" fill="#ffffff" />
      </svg>
    );
  }

  if (operator === 'vodafone') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 28 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={combinedClassName}
        data-testid="operator-logo"
        data-operator="vodafone"
        aria-hidden="true"
        focusable="false"
      >
        <circle cx="14" cy="14" r="12.5" fill="currentColor" />
        <path
          d="M14.2 6.4C10.4 6.7 7.8 9.8 7.8 14.1C7.8 18.2 10.6 21.1 14.3 21.1C17.6 21.1 20.1 18.7 20.1 15.6C20.1 12.7 18.1 10.7 15.4 10.7C14.5 10.7 13.7 10.9 13.1 11.3C13.5 9.1 15.3 7.7 17.8 7.4C16.7 6.7 15.5 6.3 14.2 6.4Z"
          fill="#ffffff"
        />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={combinedClassName}
      data-testid="operator-logo"
      data-operator="otros"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="14" cy="9.5" r="2.1" fill="currentColor" />
      <path
        d="M14 11.6V24.5M10.2 24.5L14 13.5l3.8 11M11.6 20.5h4.8"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10.2 13.3a5.4 5.4 0 0 1 0-7.6M17.8 5.7a5.4 5.4 0 0 1 0 7.6"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M7.2 16.3a9.6 9.6 0 0 1 0-13.6M20.8 2.7a9.6 9.6 0 0 1 0 13.6"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        opacity="0.72"
      />
    </svg>
  );
}
