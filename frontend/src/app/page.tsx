'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Logo } from '@/components/ui/Logo';
import { useAuth } from '@/lib/auth-context';

/**
 * Root entry page that checks the user's session state and routes them
 * to either the authenticated workbench or the sign-in screen.
 */
export default function HomePage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) {
      return;
    }

    if (user) {
      router.replace('/dashboard');
    } else {
      router.replace('/login');
    }
  }, [isLoading, user, router]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] px-6">
      <div className="flex flex-col items-center gap-5">
        <Logo variant="full" tone="light" />
        <div className="flex items-center gap-2.5 text-xs font-mono uppercase tracking-[0.12em] text-[var(--text-secondary)]">
          <span
            aria-hidden="true"
            className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--border-hairline)] border-t-[var(--accent-oxide)]"
          />
          <span>Checking workspace session</span>
        </div>
      </div>
    </main>
  );
}
