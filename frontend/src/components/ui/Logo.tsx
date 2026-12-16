interface LogoProps {
  variant?: 'full' | 'compact';
  tone?: 'light' | 'dark';
  className?: string;
}

// Geometric QYBERON Q emblem and wordmark designed for light surfaces and the dark utility rail.
export function Logo({ variant = 'full', tone = 'light', className = '' }: LogoProps) {
  const frameStroke = tone === 'dark' ? '#F0EFED' : '#202124';
  const wordmarkColor = tone === 'dark' ? 'text-[var(--code-text)]' : 'text-[var(--text-primary)]';
  const subtextColor = tone === 'dark' ? 'text-[#A29D96]' : 'text-[var(--text-secondary)]';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width="28"
        height="28"
        viewBox="0 0 28 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Architectural outer octagon frame */}
        <path
          d="M8.5 3H19.5L25 8.5V19.5L19.5 25H8.5L3 19.5V8.5L8.5 3Z"
          stroke={frameStroke}
          strokeWidth="2"
          strokeLinejoin="miter"
        />
        {/* Inner precision node */}
        <rect
          x="10.25"
          y="10.25"
          width="7.5"
          height="7.5"
          stroke={frameStroke}
          strokeWidth="1.75"
        />
        {/* Restrained Oxide accent cut marking the Q tail */}
        <path
          d="M16.5 16.5L23.5 23.5"
          stroke="#B95338"
          strokeWidth="2.4"
          strokeLinecap="square"
        />
        <rect x="21" y="21" width="3.5" height="3.5" fill="#B95338" />
      </svg>

      {variant === 'full' && (
        <span className="flex flex-col leading-none">
          <span className={`text-sm font-semibold tracking-[0.08em] ${wordmarkColor}`}>
            QYBERON
          </span>
          <span className={`mt-0.5 font-mono text-[10px] uppercase tracking-wider ${subtextColor}`}>
            API Workbench
          </span>
        </span>
      )}
    </span>
  );
}
