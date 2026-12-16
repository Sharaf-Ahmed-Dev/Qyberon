'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AuthPreviewPanel } from '@/components/auth/AuthPreviewPanel';
import { Logo } from '@/components/ui/Logo';
import { StateBanner } from '@/components/ui/StateBanner';
import { ApiClientError } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

/**
 * Sign-in page featuring a 50/50 split layout on desktop/tablet and a clean
 * single-column warm-stone form on mobile devices.
 */
export default function LoginPage() {
  const { user, isLoading, login } = useAuth();
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [showForgotNote, setShowForgotNote] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoading && user) {
      router.replace('/dashboard');
    }
  }, [isLoading, user, router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMessage('Please enter both your work email and password.');
      return;
    }

    setIsSubmitting(true);
    try {
      await login({ email: trimmedEmail, password });
      router.replace('/dashboard');
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Unable to sign in right now. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)] lg:h-screen lg:overflow-hidden">
      {/* Left 50%: Warm Stone authentication form */}
      <main className="flex w-full flex-col justify-between px-6 pt-6 pb-12 sm:px-10 md:w-1/2 lg:px-16 lg:pt-7 lg:pb-7">
        <div>
          <Logo variant="full" tone="light" />
        </div>

        <div className="mx-auto my-auto w-full max-w-[380px] py-4 lg:py-2">
          <h1 className="text-[28px] font-bold tracking-tight text-[var(--text-primary)] sm:text-[32px]">
            Sign in to QYBERON
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
            Access your projects, specifications, and compatibility reports.
          </p>

          {errorMessage && (
            <StateBanner
              variant="error"
              title="Authentication failed"
              description={errorMessage}
              className="mt-4"
            />
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-3.5" noValidate>
            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-medium text-[var(--text-primary)]"
              >
                Work email
              </label>
              <input
                id="login-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="mt-1 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-medium text-[var(--text-primary)]"
              >
                Password
              </label>
              <input
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="mt-1 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between pt-0.5 text-xs">
              <label className="flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-[var(--border-hairline)] accent-[var(--accent-oxide)]"
                />
                <span>Remember me</span>
              </label>

              <button
                type="button"
                onClick={() => setShowForgotNote((prev) => !prev)}
                className="font-medium text-[var(--accent-oxide)] transition-colors hover:text-[var(--accent-oxide-hover)]"
              >
                Forgot password?
              </button>
            </div>

            {showForgotNote && (
              <p className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                Contact your workspace administrator to reset credentials
              </p>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-2 w-full rounded bg-[var(--accent-oxide)] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-oxide-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          <div className="mt-5 border-t border-[var(--border-hairline)] pt-4 text-sm text-[var(--text-secondary)]">
            New to QYBERON?{' '}
            <Link
              href="/register"
              className="font-medium text-[var(--accent-oxide)] transition-colors hover:text-[var(--accent-oxide-hover)]"
            >
              Create account ↗
            </Link>
          </div>
        </div>

        <footer className="border-t border-[var(--border-hairline)] pt-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">
            ENGINEERING INTELLIGENCE FOR API EVOLUTION
          </p>
        </footer>
      </main>

      {/* Right 50%: Dark Graphite preview panel */}
      <AuthPreviewPanel />
    </div>
  );
}
