'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AuthPreviewPanel } from '@/components/auth/AuthPreviewPanel';
import { Logo } from '@/components/ui/Logo';
import { StateBanner } from '@/components/ui/StateBanner';
import { ApiClientError } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Weak' | 'Fair' | 'Good' | 'Strong';
}

/**
 * Computes a simple 4-segment password strength indicator from length and
 * character variety so engineers get immediate visual feedback while typing.
 */
function evaluatePasswordStrength(value: string): PasswordStrength {
  if (!value) {
    return { score: 0, label: 'Weak' };
  }

  let points = 0;
  if (value.length >= 8) points += 1;
  if (value.length >= 12) points += 1;
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) points += 1;
  if (/[0-9]/.test(value) || /[^A-Za-z0-9]/.test(value)) points += 1;

  if (points <= 1) return { score: 1, label: 'Weak' };
  if (points === 2) return { score: 2, label: 'Fair' };
  if (points === 3) return { score: 3, label: 'Good' };
  return { score: 4, label: 'Strong' };
}

const STRENGTH_COLOR_MAP: Record<PasswordStrength['score'], string> = {
  0: 'bg-[var(--border-hairline)]',
  1: 'bg-[var(--status-danger-text)]',
  2: 'bg-[var(--status-warning-text)]',
  3: 'bg-[var(--accent-oxide)]',
  4: 'bg-[var(--status-success-text)]',
};

/**
 * Registration page matching the split workbench layout with client-side
 * password validation, strength feedback, and terms acceptance.
 */
export default function RegisterPage() {
  const { user, isLoading, register } = useAuth();
  const router = useRouter();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const strength = evaluatePasswordStrength(password);

  useEffect(() => {
    if (!isLoading && user) {
      router.replace('/dashboard');
    }
  }, [isLoading, user, router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (trimmedName.length < 2) {
      setErrorMessage('Full name must be at least 2 characters long.');
      return;
    }

    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMessage('Please enter a valid work email address.');
      return;
    }

    if (password.length < 8) {
      setErrorMessage('Password must be at least 8 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match. Please re-enter them.');
      return;
    }

    if (!acceptedTerms) {
      setErrorMessage('Please accept the Terms and Privacy Policy to continue.');
      return;
    }

    setIsSubmitting(true);
    try {
      await register({
        name: trimmedName,
        email: trimmedEmail,
        password,
      });
      router.replace('/dashboard');
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Unable to create account right now. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)] lg:h-screen lg:overflow-hidden">
      {/* Left 50%: Warm Stone account registration form */}
      <main className="flex w-full flex-col justify-between px-6 pt-6 pb-12 sm:px-10 md:w-1/2 lg:px-16 lg:pt-7 lg:pb-7">
        <div>
          <Logo variant="full" tone="light" />
        </div>

        <div className="mx-auto my-auto w-full max-w-[380px] py-4 lg:py-2">
          <h1 className="text-[28px] font-bold tracking-tight text-[var(--text-primary)] sm:text-[30px]">
            Create your account
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
            Get started with engineering intelligence for API evolution.
          </p>

          {errorMessage && (
            <StateBanner
              variant="error"
              title="Could not create account"
              description={errorMessage}
              className="mt-4"
            />
          )}

          <form onSubmit={handleSubmit} className="mt-4 space-y-3.5" noValidate>
            <div>
              <label
                htmlFor="register-name"
                className="block text-xs font-medium text-[var(--text-primary)]"
              >
                Full name
              </label>
              <input
                id="register-name"
                name="name"
                type="text"
                autoComplete="name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex Chen"
                className="mt-1 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="register-email"
                className="block text-xs font-medium text-[var(--text-primary)]"
              >
                Work email
              </label>
              <input
                id="register-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="mt-1 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="register-password"
                className="block text-xs font-medium text-[var(--text-primary)]"
              >
                Password
              </label>
              <input
                id="register-password"
                name="password"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="mt-1 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
              />

              {/* 4-segment password strength indicator */}
              <div className="mt-1.5">
                <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
                  {[1, 2, 3, 4].map((segment) => {
                    const isFilled = strength.score >= segment;
                    return (
                      <div
                        key={segment}
                        className={`h-1 rounded-full transition-colors ${
                          isFilled
                            ? STRENGTH_COLOR_MAP[strength.score]
                            : 'bg-[var(--border-hairline)]'
                        }`}
                      />
                    );
                  })}
                </div>
                <p className="mt-1 font-mono text-[11px] text-[var(--text-secondary)]">
                  Password strength:{' '}
                  <span className="font-medium text-[var(--text-primary)]">
                    {password ? strength.label : 'Enter password'}
                  </span>
                </p>
              </div>
            </div>

            <div>
              <label
                htmlFor="register-confirm-password"
                className="block text-xs font-medium text-[var(--text-primary)]"
              >
                Confirm password
              </label>
              <input
                id="register-confirm-password"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                className="mt-1 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
              />
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 pt-0.5 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 rounded border-[var(--border-hairline)] accent-[var(--accent-oxide)]"
              />
              <span>I accept the Terms and Privacy Policy</span>
            </label>

            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-1 w-full rounded bg-[var(--accent-oxide)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-oxide-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? 'Creating account...' : 'Create account'}
            </button>
          </form>

          <div className="mt-4 border-t border-[var(--border-hairline)] pt-3.5 text-sm text-[var(--text-secondary)]">
            Already registered?{' '}
            <Link
              href="/login"
              className="font-medium text-[var(--accent-oxide)] transition-colors hover:text-[var(--accent-oxide-hover)]"
            >
              Sign in ↗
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
