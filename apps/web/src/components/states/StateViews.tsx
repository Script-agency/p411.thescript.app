import type { ReactNode } from 'react';

export type StateIconKind = 'loading' | 'empty' | 'error' | 'forbidden' | 'limit';

const ICON_PATHS: Record<StateIconKind, ReactNode> = {
  loading: (
    <circle
      cx="12"
      cy="12"
      r="8"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      opacity="0.25"
    />
  ),
  empty: (
    <path
      d="M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5v-9Zm3 5.5h10M9 16h6"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  ),
  error: (
    <path
      d="M12 4 3.5 19h17L12 4Zm0 5.5v4.5m0 3h.01"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  forbidden: (
    <path
      d="M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm-4.5 3.5 9 9"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  ),
  limit: (
    <path
      d="M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 4.5V13m0 3h.01"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  ),
};

export function StateIcon({ kind }: { kind: StateIconKind }) {
  return (
    <span className={`state__icon state__icon--${kind}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="28" height="28" focusable="false">
        {ICON_PATHS[kind]}
      </svg>
    </span>
  );
}

function StateHeading({
  level,
  className,
  children,
}: {
  level: 1 | 2 | 3;
  className: string;
  children: ReactNode;
}) {
  if (level === 1) {
    return <h1 className={`auth-title ${className}`}>{children}</h1>;
  }

  if (level === 3) {
    return <h3 className={className}>{children}</h3>;
  }

  return <h2 className={className}>{children}</h2>;
}

export interface LoadingStateProps {
  label?: string;
  hint?: string;
  compact?: boolean;
  skeletonLines?: number;
}

export function LoadingState({
  label = 'Загружаем данные…',
  hint,
  compact = false,
  skeletonLines = 3,
}: LoadingStateProps) {
  return (
    <div
      className={`state state--loading${compact ? ' state--compact' : ''}`}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="state__spinner" aria-hidden="true" />
      <div className="state__body">
        <p className="state__title">{label}</p>
        {hint ? <p className="state__description">{hint}</p> : null}
        {!compact && skeletonLines > 0 ? (
          <div className="state__skeleton" aria-hidden="true">
            {Array.from({ length: skeletonLines }, (_, index) => (
              <span className="state__skeleton-line" key={index} />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
  compact?: boolean;
  headingLevel?: 1 | 2 | 3;
}

export function EmptyState({
  title,
  description,
  action,
  compact = false,
  headingLevel = 2,
}: EmptyStateProps) {
  return (
    <div className={`empty-state state state--empty${compact ? ' state--compact' : ''}`}>
      <StateIcon kind="empty" />
      <div className="state__body">
        <StateHeading level={headingLevel} className="state__title">
          {title}
        </StateHeading>
        {description ? <p className="state__description">{description}</p> : null}
        {action ? <div className="state__actions">{action}</div> : null}
      </div>
    </div>
  );
}

export interface ErrorStateProps {
  title?: string;
  message: string;
  nextAction?: string;
  onRetry?: () => void;
  retryLabel?: string;
  action?: ReactNode;
  headingLevel?: 1 | 2 | 3;
  compact?: boolean;
}

export function ErrorState({
  title = 'Не удалось загрузить данные',
  message,
  nextAction = 'Проверьте подключение и повторите попытку.',
  onRetry,
  retryLabel = 'Повторить',
  action,
  headingLevel = 3,
  compact = false,
}: ErrorStateProps) {
  return (
    <div
      className={`state state--error${compact ? ' state--compact' : ''}`}
      role="alert"
      aria-live="assertive"
    >
      <StateIcon kind="error" />
      <div className="state__body">
        <StateHeading level={headingLevel} className="state__title">
          {title}
        </StateHeading>
        <p className="state__description">{message}</p>
        {nextAction ? <p className="state__hint">{nextAction}</p> : null}
        {onRetry || action ? (
          <div className="state__actions">
            {onRetry ? (
              <button
                className="button button--secondary button--small"
                type="button"
                onClick={onRetry}
              >
                {retryLabel}
              </button>
            ) : null}
            {action}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export interface ForbiddenStateProps {
  title?: string;
  description: string;
  action?: ReactNode;
  hint?: string;
  headingLevel?: 1 | 2 | 3;
  compact?: boolean;
}

export function ForbiddenState({
  title = 'Доступ запрещён',
  description,
  action,
  hint,
  headingLevel = 1,
  compact = false,
}: ForbiddenStateProps) {
  return (
    <div className={`state state--forbidden${compact ? ' state--compact' : ''}`}>
      <StateIcon kind="forbidden" />
      <div className="state__body">
        <StateHeading level={headingLevel} className="state__title">
          {title}
        </StateHeading>
        <p className="state__description">{description}</p>
        {hint ? <p className="state__hint">{hint}</p> : null}
        {action ? <div className="state__actions">{action}</div> : null}
      </div>
    </div>
  );
}

export interface LimitExceededStateProps {
  title?: string;
  description: string;
  hint?: string;
  action?: ReactNode;
  headingLevel?: 1 | 2 | 3;
  compact?: boolean;
}

export function LimitExceededState({
  title = 'Превышен допустимый лимит',
  description,
  hint,
  action,
  headingLevel = 3,
  compact = false,
}: LimitExceededStateProps) {
  return (
    <div
      className={`state state--limit${compact ? ' state--compact' : ''}`}
      role="alert"
      aria-live="assertive"
    >
      <StateIcon kind="limit" />
      <div className="state__body">
        <StateHeading level={headingLevel} className="state__title">
          {title}
        </StateHeading>
        <p className="state__description">{description}</p>
        {hint ? <p className="state__hint">{hint}</p> : null}
        {action ? <div className="state__actions">{action}</div> : null}
      </div>
    </div>
  );
}
