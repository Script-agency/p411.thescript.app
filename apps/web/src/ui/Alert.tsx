import type { ReactNode } from 'react';

export type AlertTone = 'success' | 'error' | 'info' | 'warning';

export interface AlertProps {
  tone?: AlertTone;
  children: ReactNode;
  className?: string;
}

/**
 * Единое уведомление о результате действия. Ошибки объявляются ассистивным
 * технологиям сразу (role="alert"), успешные и информационные сообщения —
 * вежливо (role="status", aria-live="polite").
 */
export function Alert({ tone = 'error', children, className }: AlertProps) {
  const isError = tone === 'error';

  return (
    <p
      className={`alert alert--${tone}${className ? ` ${className}` : ''}`}
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
    >
      {children}
    </p>
  );
}
