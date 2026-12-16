/**
 * Dark graphite right-side showcase panel rendered on desktop and tablet
 * authentication screens to preview QYBERON's diff and blast-radius workflow.
 */
export function AuthPreviewPanel() {
  return (
    <aside
      aria-label="QYBERON product preview"
      className="hidden md:flex md:w-1/2 flex-col justify-center bg-[var(--code-bg)] px-10 py-8 lg:px-16"
    >
      <div className="mx-auto w-full max-w-[460px]">
        <p className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--accent-oxide)]">
          LIVE CONTRACT ANALYSIS
        </p>

        <h2 className="mt-3 text-3xl font-bold tracking-tight text-[var(--code-text)] lg:text-[34px]">
          Know what breaks.
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]">
          Trace the blast radius before you ship.
        </p>

        {/* Elevated dark surface previewing a real breaking diff and consumer map */}
        <div className="mt-6 overflow-hidden rounded-[6px] border border-[#34363C] bg-[var(--code-surface)]">
          {/* Card header: API name and version transition */}
          <div className="flex items-center justify-between border-b border-[#34363C] px-5 py-3.5">
            <span className="text-sm font-semibold text-[var(--code-text)]">
              Orders API
            </span>
            <span className="font-mono text-xs text-[var(--text-muted)]">
              v1.7.0 &nbsp;→&nbsp; v1.8.0
            </span>
          </div>

          {/* Breaking change summary + 3-line YAML diff */}
          <div className="border-b border-[#34363C] px-5 py-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#E07A5F]">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-[#E07A5F]"
                />
                BREAKING
              </span>
              <span className="font-mono text-xs text-[var(--text-muted)]">
                GET /v1/orders/{'{id}'}
              </span>
            </div>

            <p className="mt-2 text-sm font-medium text-[var(--code-text)]">
              Order status removed
            </p>

            <div className="mt-3 overflow-x-auto rounded border border-[#2F3137] bg-[#1B1C20] px-3.5 py-2.5 font-mono text-xs leading-6">
              <div className="flex gap-4 text-[var(--text-muted)]">
                <span className="select-none text-[#5F5B55]">45</span>
                <span>&nbsp;&nbsp;required:</span>
              </div>
              <div className="-mx-3.5 flex gap-4 bg-[#341E1E]/60 px-3.5 text-[#E88B84]">
                <span className="select-none text-[#B45E58]">46</span>
                <span>-&nbsp;&nbsp;&nbsp;- status</span>
              </div>
              <div className="-mx-3.5 flex gap-4 bg-[#1D3125]/60 px-3.5 text-[#88C299]">
                <span className="select-none text-[#588A66]">46</span>
                <span>+&nbsp;&nbsp;&nbsp;- fulfillmentState</span>
              </div>
            </div>
          </div>

          {/* Downstream consumer blast radius route diagram */}
          <div className="px-5 py-4">
            <p className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-[var(--text-muted)]">
              CONSUMER BLAST RADIUS
            </p>

            <div className="mt-3.5 flex items-center justify-between gap-2">
              <div className="shrink-0 rounded border border-[#3B3D44] bg-[#1B1C20] px-3 py-1.5 font-mono text-xs text-[var(--code-text)]">
                Orders API
              </div>

              {/* Crisp elbow connector lines linking source API to consumers */}
              <svg
                aria-hidden="true"
                viewBox="0 0 96 56"
                className="h-14 w-20 shrink-0 sm:w-24"
                fill="none"
              >
                <line
                  x1="0"
                  y1="28"
                  x2="38"
                  y2="28"
                  stroke="#B95338"
                  strokeWidth="1.5"
                />
                <circle cx="38" cy="28" r="2.5" fill="#B95338" />
                <path
                  d="M38 28 L56 12 L96 12"
                  stroke="#B95338"
                  strokeWidth="1.5"
                />
                <path
                  d="M38 28 L56 44 L96 44"
                  stroke="#B95338"
                  strokeWidth="1.5"
                />
                <circle cx="93" cy="12" r="2.5" fill="#B95338" />
                <circle cx="93" cy="44" r="2.5" fill="#B95338" />
              </svg>

              <div className="flex flex-col gap-2">
                <div className="rounded border border-[#3B3D44] bg-[#1B1C20] px-3 py-1.5 font-mono text-xs text-[var(--code-text)]">
                  Storefront Web
                </div>
                <div className="rounded border border-[#3B3D44] bg-[#1B1C20] px-3 py-1.5 font-mono text-xs text-[var(--code-text)]">
                  Ops Console
                </div>
              </div>
            </div>

            <p className="mt-3.5 text-xs font-medium text-[var(--accent-oxide)]">
              2 impacted consumers
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
}
