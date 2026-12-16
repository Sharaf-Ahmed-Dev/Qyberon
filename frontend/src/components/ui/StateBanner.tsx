import { AlertCircle, AlertTriangle, CheckCircle2, Inbox, Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';

export type WorkbenchBannerVariant = 'loading' | 'error' | 'empty' | 'success' | 'confirmation';

interface StateBannerProps {
  variant: WorkbenchBannerVariant;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  children?: ReactNode;
  className?: string;
}

const VARIANT_STYLES: Record<
  WorkbenchBannerVariant,
  { container: string; iconColor: string; titleColor: string }
> = {
  loading: {
    container: 'bg-[var(--bg-surface)] border-[var(--border-hairline)]',
    iconColor: 'text-[var(--accent-oxide)]',
    titleColor: 'text-[var(--text-primary)]',
  },
  error: {
    container: 'bg-[var(--status-danger-bg)] border-[var(--status-danger-border)]',
    iconColor: 'text-[var(--status-danger-text)]',
    titleColor: 'text-[var(--status-danger-text)]',
  },
  empty: {
    container: 'bg-[var(--bg-surface)] border-[var(--border-hairline)]',
    iconColor: 'text-[var(--text-muted)]',
    titleColor: 'text-[var(--text-primary)]',
  },
  success: {
    container: 'bg-[var(--status-success-bg)] border-[var(--status-success-border)]',
    iconColor: 'text-[var(--status-success-text)]',
    titleColor: 'text-[var(--status-success-text)]',
  },
  confirmation: {
    container: 'bg-[var(--status-warning-bg)] border-[var(--status-warning-border)]',
    iconColor: 'text-[var(--status-warning-text)]',
    titleColor: 'text-[var(--text-primary)]',
  },
};

function renderIcon(variant: WorkbenchBannerVariant, iconClass: string) {
  const base = `h-5 w-5 shrink-0 ${iconClass}`;
  switch (variant) {
    case 'loading':
      return <Loader2 className={`${base} animate-spin`} aria-hidden="true" />;
    case 'error':
      return <AlertCircle className={base} aria-hidden="true" />;
    case 'empty':
      return <Inbox className={base} aria-hidden="true" />;
    case 'success':
      return <CheckCircle2 className={base} aria-hidden="true" />;
    case 'confirmation':
      return <AlertTriangle className={base} aria-hidden="true" />;
  }
}

// Reusable editorial workbench banner for loading, error, empty, success, and confirmation states.
export function StateBanner({
  variant,
  title,
  description,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  children,
  className = '',
}: StateBannerProps) {
  const styles = VARIANT_STYLES[variant];

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={`rounded-md border px-4 py-3.5 ${styles.container} ${className}`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5">{renderIcon(variant, styles.iconColor)}</div>
          <div className="min-w-0">
            <p className={`text-sm font-semibold leading-snug ${styles.titleColor}`}>{title}</p>
            {description && (
              <p className="mt-1 text-sm leading-relaxed text-[var(--text-secondary)]">
                {description}
              </p>
            )}
            {children && <div className="mt-2.5">{children}</div>}
          </div>
        </div>

        {(actionLabel || secondaryActionLabel) && (
          <div className="flex shrink-0 items-center gap-2 sm:ml-4">
            {secondaryActionLabel && onSecondaryAction && (
              <button
                type="button"
                onClick={onSecondaryAction}
                className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-secondary)]"
              >
                {secondaryActionLabel}
              </button>
            )}
            {actionLabel && onAction && (
              <button
                type="button"
                onClick={onAction}
                className={`rounded px-3 py-1.5 text-xs font-medium text-white transition-colors ${
                  variant === 'error'
                    ? 'bg-[var(--status-danger-text)] hover:opacity-90'
                    : 'bg-[var(--accent-oxide)] hover:bg-[var(--accent-oxide-hover)]'
                }`}
              >
                {actionLabel}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
