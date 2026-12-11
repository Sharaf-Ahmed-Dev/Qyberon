export default function HomePage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-16">
      <section className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900/70 p-8 shadow-xl">
        <p className="text-xs font-semibold uppercase tracking-widest text-cyan-400">
          API Compatibility &amp; Change Impact Analysis Platform
        </p>

        <h1 className="mt-3 text-4xl font-bold tracking-tight text-white sm:text-5xl">
          QYBERON
        </h1>

        <p className="mt-4 text-lg text-slate-300">
          Detect API Changes. Understand Their Impact. Prevent Integration Failures.
        </p>

        <div className="mt-8 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
          <p className="text-sm font-medium text-amber-300">
            Backend-First Build in Progress
          </p>
          <p className="mt-1 text-sm text-slate-300">
            Core backend APIs and background analysis workers are currently under active
            development. Interactive dashboard pages will be connected after the backend
            modules are complete and tested.
          </p>
        </div>
      </section>
    </main>
  );
}
