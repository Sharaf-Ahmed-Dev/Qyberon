interface LogoProps {
  variant?: 'full' | 'compact';
  tone?: 'light' | 'dark';
  className?: string;
}

// Geometric version-diff Q emblem and wordmark designed for light surfaces and the dark utility rail.
export function Logo({ variant = 'full', tone = 'light', className = '' }: LogoProps) {
  const ringStroke = tone === 'dark' ? '#F0EFED' : '#202124';
  const wordmarkColor = tone === 'dark' ? 'text-[var(--code-text)]' : 'text-[var(--text-primary)]';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Crisp circular ring sliced cleanly at the bottom-right */}
        <path
          d="M 14.9 17.9 A 7.25 7.25 0 1 1 17.9 14.9"
          stroke={ringStroke}
          strokeWidth="2.4"
          strokeLinecap="butt"
        />
        {/* 45-degree diagonal Oxide diff bar with clean terminal caps */}
        <path
          d="M 12.75 12.75 L 20.25 20.25"
          stroke="#B95338"
          strokeWidth="2.5"
          strokeLinecap="butt"
        />
      </svg>

      {variant === 'full' && (
        <span
          className={`font-sans text-[15px] font-semibold tracking-[0.06em] leading-none ${wordmarkColor}`}
        >
          QYBERON
        </span>
      )}
    </span>
  );
}
