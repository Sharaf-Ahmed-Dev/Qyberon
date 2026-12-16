export type SemanticStatus =
  | 'BREAKING'
  | 'WARNING'
  | 'ADDED'
  | 'INFO'
  | 'PASS'
  | 'PASSED'
  | 'FAIL'
  | 'FAILED'
  | 'WARN'
  | 'UP'
  | 'DOWN'
  | 'TIMEOUT'
  | 'ERROR'
  | 'ACTIVE'
  | 'DELIVERED'
  | 'SENT'
  | 'PENDING'
  | 'RUNNING'
  | 'HIGH'
  | 'COMPLETED'
  | 'REVOKED';

interface StatusBadgeProps {
  status: SemanticStatus | string;
  className?: string;
}

type StatusTone = 'danger' | 'warning' | 'success' | 'neutral' | 'oxide';

const STATUS_TONE_MAP: Record<string, StatusTone> = {
  BREAKING: 'danger',
  FAIL: 'danger',
  FAILED: 'danger',
  DOWN: 'danger',
  ERROR: 'danger',
  HIGH: 'danger',
  REVOKED: 'danger',

  WARNING: 'warning',
  WARN: 'warning',
  TIMEOUT: 'warning',

  PASS: 'success',
  PASSED: 'success',
  UP: 'success',
  ACTIVE: 'success',
  DELIVERED: 'success',
  SENT: 'success',
  ADDED: 'success',
  COMPLETED: 'success',

  PENDING: 'oxide',
  RUNNING: 'oxide',
  INFO: 'neutral',
};

const TONE_CLASSES: Record<StatusTone, string> = {
  danger:
    'bg-[var(--status-danger-bg)] border-[var(--status-danger-border)] text-[var(--status-danger-text)]',
  warning:
    'bg-[var(--status-warning-bg)] border-[var(--status-warning-border)] text-[var(--status-warning-text)]',
  success:
    'bg-[var(--status-success-bg)] border-[var(--status-success-border)] text-[var(--status-success-text)]',
  oxide: 'bg-[#FAF0ED] border-[#E6C5BC] text-[var(--accent-oxide)]',
  neutral:
    'bg-[var(--status-neutral-bg)] border-[var(--status-neutral-border)] text-[var(--status-neutral-text)]',
};

// Muted semantic status pill for diff severities, checks, monitors, and deliveries.
export function StatusBadge({ status, className = '' }: StatusBadgeProps) {
  const normalized = status.trim().toUpperCase();
  const tone = STATUS_TONE_MAP[normalized] ?? 'neutral';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] font-medium uppercase tracking-wider ${TONE_CLASSES[tone]} ${className}`}
    >
      {(normalized === 'RUNNING' || normalized === 'PENDING') && (
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-oxide)]" aria-hidden="true" />
      )}
      {normalized}
    </span>
  );
}

interface HttpMethodPillProps {
  method: string;
  className?: string;
}

const METHOD_CLASSES: Record<string, string> = {
  GET: 'bg-[var(--status-success-bg)] border-[var(--status-success-border)] text-[var(--status-success-text)]',
  POST: 'bg-[var(--bg-surface-secondary)] border-[#D8D1C7] text-[var(--text-primary)]',
  PUT: 'bg-[var(--status-warning-bg)] border-[var(--status-warning-border)] text-[var(--status-warning-text)]',
  PATCH: 'bg-[var(--status-warning-bg)] border-[var(--status-warning-border)] text-[var(--status-warning-text)]',
  DELETE: 'bg-[var(--status-danger-bg)] border-[var(--status-danger-border)] text-[var(--status-danger-text)]',
};

// Monospace HTTP method badge for endpoint rows and dependency mappings.
export function HttpMethodPill({ method, className = '' }: HttpMethodPillProps) {
  const normalized = method.trim().toUpperCase();
  const classes =
    METHOD_CLASSES[normalized] ??
    'bg-[var(--status-neutral-bg)] border-[var(--status-neutral-border)] text-[var(--status-neutral-text)]';

  return (
    <span
      className={`inline-flex min-w-[3.25rem] items-center justify-center rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide ${classes} ${className}`}
    >
      {normalized}
    </span>
  );
}
