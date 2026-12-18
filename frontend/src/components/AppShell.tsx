'use client';

import {
  Bell,
  ChevronDown,
  ChevronRight,
  FileCode2,
  Folder,
  GitFork,
  LogOut,
  Menu,
  Settings,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Logo } from '@/components/ui/Logo';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import type { ApiService, NotificationDelivery, Project } from '@/lib/types';

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

interface AppShellProps {
  children: ReactNode;
  breadcrumbs?: BreadcrumbItem[];
  activeProjectId?: string;
  activeApiId?: string;
  projects?: Project[];
  apis?: ApiService[];
}

function getUserInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return 'QY';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatAlertTimestamp(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  const datePart = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  const timePart = date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${datePart} · ${timePart}`;
}

/**
 * Protected responsive workspace shell providing QYBERON's two-level desktop
 * navigation (dark utility rail + warm stone project explorer), tablet rail,
 * and mobile slide-over drawer.
 */
export function AppShell({
  children,
  breadcrumbs,
  activeProjectId,
  activeApiId,
  projects: providedProjects,
  apis: providedApis,
}: AppShellProps) {
  const { user, isLoading, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams<{ projectId?: string; apiId?: string }>();

  const resolvedProjectId =
    activeProjectId ?? (typeof params?.projectId === 'string' ? params.projectId : undefined);
  const resolvedApiId =
    activeApiId ?? (typeof params?.apiId === 'string' ? params.apiId : undefined);

  const [fetchedProjects, setFetchedProjects] = useState<Project[]>([]);
  const [fetchedApis, setFetchedApis] = useState<ApiService[]>([]);
  const [deliveries, setDeliveries] = useState<NotificationDelivery[]>([]);
  const [isSwitcherOpen, setIsSwitcherOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [expandedApiIds, setExpandedApiIds] = useState<Record<string, boolean>>({});
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const notificationsRef = useRef<HTMLDivElement | null>(null);

  const projects = providedProjects ?? fetchedProjects;
  const apis = providedApis ?? fetchedApis;

  // Redirect unauthenticated visitors back to the sign-in screen.
  useEffect(() => {
    if (!isLoading && !user) {
      router.replace('/login');
    }
  }, [isLoading, user, router]);

  // Load projects for the switcher if the host page did not supply them directly.
  useEffect(() => {
    if (!user || providedProjects !== undefined) {
      return;
    }

    let cancelled = false;
    apiClient.projects
      .list()
      .then((res) => {
        if (!cancelled) {
          setFetchedProjects(res.projects);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFetchedProjects([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user, providedProjects]);

  // Load APIs for the active project so the explorer tree can list endpoints.
  useEffect(() => {
    if (!user || !resolvedProjectId || providedApis !== undefined) {
      if (!resolvedProjectId) {
        setFetchedApis([]);
      }
      return;
    }

    let cancelled = false;
    apiClient.apis
      .list(resolvedProjectId)
      .then((res) => {
        if (!cancelled) {
          setFetchedApis(res.apis);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFetchedApis([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user, resolvedProjectId, providedApis]);

  // Keep the currently visited API expanded automatically inside the sidebar tree.
  useEffect(() => {
    if (resolvedApiId) {
      setExpandedApiIds((prev) => ({ ...prev, [resolvedApiId]: true }));
    }
  }, [resolvedApiId]);

  // Close mobile drawer and header popovers when route changes.
  useEffect(() => {
    setIsMobileDrawerOpen(false);
    setIsSwitcherOpen(false);
    setIsNotificationsOpen(false);
  }, [pathname]);

  // Close the notification bell popover when clicking outside or pressing Escape.
  useEffect(() => {
    if (!isNotificationsOpen) {
      return;
    }

    function handleMouseDown(event: MouseEvent) {
      if (
        notificationsRef.current &&
        !notificationsRef.current.contains(event.target as Node)
      ) {
        setIsNotificationsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsNotificationsOpen(false);
      }
    }

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isNotificationsOpen]);

  const activeProject = useMemo(() => {
    if (resolvedProjectId) {
      return projects.find((project) => project.id === resolvedProjectId) ?? null;
    }
    return projects[0] ?? null;
  }, [projects, resolvedProjectId]);

  const targetProjectId = resolvedProjectId ?? activeProject?.id;

  // Fetch recent webhook deliveries for the active project's notification bell.
  useEffect(() => {
    if (!user || !targetProjectId) {
      setDeliveries([]);
      return;
    }

    let cancelled = false;
    apiClient.notifications
      .listDeliveries(targetProjectId)
      .then((res) => {
        if (!cancelled) {
          setDeliveries(res.deliveries);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDeliveries([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user, targetProjectId]);

  const recentDeliveries = useMemo(() => deliveries.slice(0, 5), [deliveries]);
  const hasAlerts = deliveries.length > 0;
  const hasFailedAlert = useMemo(
    () => deliveries.some((delivery) => delivery.status === 'FAILED'),
    [deliveries]
  );

  const isDashboardRoot = pathname === '/dashboard';
  const isConsumersRoute = Boolean(
    targetProjectId && pathname.startsWith(`/dashboard/projects/${targetProjectId}/consumers`)
  );
  const isSettingsRoute = Boolean(
    targetProjectId && pathname.startsWith(`/dashboard/projects/${targetProjectId}/settings`)
  );
  const isRegistryRoute = Boolean(
    targetProjectId &&
    pathname.startsWith(`/dashboard/projects/${targetProjectId}`) &&
    !isConsumersRoute &&
    !isSettingsRoute
  );

  const initials = useMemo(() => getUserInitials(user?.name ?? 'QY'), [user?.name]);

  const resolvedBreadcrumbs: BreadcrumbItem[] = breadcrumbs ?? [
    { label: 'Workspace', href: '/dashboard' },
    { label: 'Projects' },
  ];

  async function handleLogout() {
    setIsLoggingOut(true);
    try {
      await logout();
      router.replace('/login');
    } finally {
      setIsLoggingOut(false);
    }
  }

  function toggleApiExpanded(apiId: string) {
    setExpandedApiIds((prev) => ({ ...prev, [apiId]: !prev[apiId] }));
  }

  if (isLoading || !user) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg-canvas)] px-6">
        <div className="flex flex-col items-center gap-5">
          <Logo variant="full" tone="light" />
          <div className="flex items-center gap-2.5 font-mono text-xs uppercase tracking-[0.12em] text-[var(--text-secondary)]">
            <span
              aria-hidden="true"
              className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--border-hairline)] border-t-[var(--accent-oxide)]"
            />
            <span>Loading workspace</span>
          </div>
        </div>
      </main>
    );
  }

  const railItems = [
    {
      label: 'All projects',
      href: '/dashboard',
      icon: Folder,
      active: isDashboardRoot,
      disabled: false,
    },
    {
      label: 'API registry',
      href: targetProjectId ? `/dashboard/projects/${targetProjectId}` : '/dashboard',
      icon: FileCode2,
      active: isRegistryRoute,
      disabled: !targetProjectId,
    },
    {
      label: 'Consumers',
      href: targetProjectId ? `/dashboard/projects/${targetProjectId}/consumers` : '/dashboard',
      icon: GitFork,
      active: isConsumersRoute,
      disabled: !targetProjectId,
    },
    {
      label: 'CI/CD & webhooks',
      href: targetProjectId ? `/dashboard/projects/${targetProjectId}/settings` : '/dashboard',
      icon: Settings,
      active: isSettingsRoute,
      disabled: !targetProjectId,
    },
  ];

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] md:h-screen md:overflow-hidden">
      {/* Level 1: Dark Graphite Utility Rail (Tablet md+ and Desktop lg+) */}
      <aside
        aria-label="Primary workbench navigation"
        className="hidden md:flex md:w-[60px] shrink-0 flex-col items-center justify-between bg-[var(--code-bg)] py-3"
      >
        <div className="flex w-full flex-col items-center gap-4">
          <Link
            href="/dashboard"
            aria-label="QYBERON Projects workspace"
            className="flex h-10 w-10 items-center justify-center rounded transition-opacity hover:opacity-90"
          >
            <Logo variant="compact" tone="dark" />
          </Link>

          <nav className="flex w-full flex-col items-center gap-2 px-2">
            {railItems.map((item) => {
              const Icon = item.icon;
              if (item.disabled) {
                return (
                  <span
                    key={item.label}
                    title={`${item.label} (create a project first)`}
                    className="flex h-10 w-10 cursor-not-allowed items-center justify-center rounded text-[#5A5752]"
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                );
              }

              return (
                <Link
                  key={item.label}
                  href={item.href}
                  title={item.label}
                  aria-label={item.label}
                  className={`relative flex h-10 w-10 items-center justify-center rounded transition-colors ${item.active
                      ? 'border border-[var(--accent-oxide)]/60 bg-[var(--code-surface)] text-[var(--code-text)]'
                      : 'text-[#9B9690] hover:bg-[var(--code-surface)]/70 hover:text-[var(--code-text)]'
                    }`}
                >
                  {item.active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r bg-[var(--accent-oxide)]"
                    />
                  )}
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </Link>
              );
            })}
          </nav>
        </div>

        <div
          title={`${user.name} (${user.email})`}
          className="flex h-9 w-9 items-center justify-center rounded border border-[#34363C] bg-[var(--code-surface)] font-mono text-xs font-medium text-[var(--code-text)]"
        >
          {initials}
        </div>
      </aside>

      {/* Level 2: Contextual Project Explorer (Desktop lg+) */}
      <aside
        aria-label="Project explorer"
        className="hidden lg:flex lg:w-[236px] shrink-0 flex-col justify-between border-r border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)]"
      >
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Workspace Header & Project Switcher */}
          <div className="border-b border-[var(--border-hairline)] px-4 py-3.5">
            <p className="font-sans text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              WORKSPACE
            </p>
            <p
              className="mt-1 truncate text-sm font-semibold text-[var(--text-primary)]"
              title={`${user.name}'s Workspace`}
            >
              {user.name}&apos;s Workspace
            </p>

            {/* Project Switcher Dropdown */}
            <div className="relative mt-3">
              <button
                type="button"
                onClick={() => setIsSwitcherOpen((prev) => !prev)}
                aria-expanded={isSwitcherOpen}
                className="flex w-full items-center justify-between gap-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--text-muted)]"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                  <span className="truncate">
                    {activeProject ? activeProject.name : 'No projects yet'}
                  </span>
                </span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
              </button>

              {isSwitcherOpen && (
                <div className="absolute left-0 right-0 z-30 mt-1 max-h-56 overflow-y-auto rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] py-1 shadow-md">
                  {projects.length === 0 ? (
                    <p className="px-3 py-2 text-xs text-[var(--text-muted)]">
                      Create a project to switch here
                    </p>
                  ) : (
                    projects.map((project) => {
                      const isCurrent = project.id === resolvedProjectId;
                      return (
                        <button
                          key={project.id}
                          type="button"
                          onClick={() => {
                            setIsSwitcherOpen(false);
                            router.push(`/dashboard/projects/${project.id}`);
                          }}
                          className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs transition-colors ${isCurrent
                              ? 'bg-[var(--bg-surface-selected)] font-medium text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-secondary)] hover:text-[var(--text-primary)]'
                            }`}
                        >
                          <span className="truncate">{project.name}</span>
                          {isCurrent && (
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-oxide)]"
                            />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Explorer Navigation Tree */}
          <nav className="flex-1 overflow-y-auto px-3 py-4">
            <p className="px-2 font-sans text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              PROJECT EXPLORER
            </p>

            <div className="mt-2 space-y-1">
              <Link
                href="/dashboard"
                className={`flex items-center gap-2 rounded px-2.5 py-1.5 text-xs transition-colors ${isDashboardRoot
                    ? 'bg-[var(--bg-surface-selected)] font-semibold text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-selected)]/60 hover:text-[var(--text-primary)]'
                  }`}
              >
                <Folder
                  className={`h-3.5 w-3.5 shrink-0 ${isDashboardRoot ? 'text-[var(--accent-oxide)]' : 'text-[var(--text-secondary)]'
                    }`}
                  aria-hidden="true"
                />
                <span>All projects</span>
              </Link>

              {resolvedProjectId ? (
                <>
                  <Link
                    href={`/dashboard/projects/${resolvedProjectId}`}
                    className={`flex items-center gap-2 rounded px-2.5 py-1.5 text-xs transition-colors ${pathname === `/dashboard/projects/${resolvedProjectId}`
                        ? 'bg-[var(--bg-surface-selected)] font-semibold text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-selected)]/60 hover:text-[var(--text-primary)]'
                      }`}
                  >
                    <FileCode2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>API registry</span>
                  </Link>

                  {/* Registered API sub-tree for the active project */}
                  {apis.length > 0 && (
                    <div className="space-y-1 pt-1">
                      {apis.map((api) => {
                        const isExpanded = Boolean(expandedApiIds[api.id]);
                        const apiBase = `/dashboard/projects/${resolvedProjectId}/apis/${api.id}`;
                        return (
                          <div key={api.id} className="space-y-0.5">
                            <button
                              type="button"
                              onClick={() => toggleApiExpanded(api.id)}
                              className="flex w-full items-center gap-1.5 rounded px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-selected)]/60"
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-3 w-3 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                              ) : (
                                <ChevronRight className="h-3 w-3 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                              )}
                              <span className="truncate">{api.name}</span>
                            </button>

                            {isExpanded && (
                              <div className="ml-4 space-y-0.5 border-l border-[var(--border-hairline)] pl-2.5">
                                <Link
                                  href={apiBase}
                                  className={`block rounded px-2 py-1 text-xs transition-colors ${pathname === apiBase
                                      ? 'bg-[var(--bg-surface-selected)] font-medium text-[var(--text-primary)]'
                                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                    }`}
                                >
                                  Versions &amp; specifications
                                </Link>
                                <Link
                                  href={`${apiBase}/changes`}
                                  className={`block rounded px-2 py-1 text-xs transition-colors ${pathname.startsWith(`${apiBase}/changes`)
                                      ? 'bg-[var(--bg-surface-selected)] font-medium text-[var(--text-primary)]'
                                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                    }`}
                                >
                                  Diff &amp; impact
                                </Link>
                                <Link
                                  href={`${apiBase}/quality`}
                                  className={`block rounded px-2 py-1 text-xs transition-colors ${pathname.startsWith(`${apiBase}/quality`)
                                      ? 'bg-[var(--bg-surface-selected)] font-medium text-[var(--text-primary)]'
                                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                    }`}
                                >
                                  Compatibility &amp; monitoring
                                </Link>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <Link
                    href={`/dashboard/projects/${resolvedProjectId}/consumers`}
                    className={`flex items-center gap-2 rounded px-2.5 py-1.5 text-xs transition-colors ${isConsumersRoute
                        ? 'bg-[var(--bg-surface-selected)] font-semibold text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-selected)]/60 hover:text-[var(--text-primary)]'
                      }`}
                  >
                    <GitFork className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Consumers &amp; dependencies</span>
                  </Link>

                  <Link
                    href={`/dashboard/projects/${resolvedProjectId}/settings`}
                    className={`flex items-center gap-2 rounded px-2.5 py-1.5 text-xs transition-colors ${isSettingsRoute
                        ? 'bg-[var(--bg-surface-selected)] font-semibold text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-selected)]/60 hover:text-[var(--text-primary)]'
                      }`}
                  >
                    <Settings className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>CI/CD &amp; webhooks</span>
                  </Link>
                </>
              ) : (
                <>
                  {activeProject ? (
                    <>
                      <Link
                        href={`/dashboard/projects/${activeProject.id}`}
                        className="flex items-center gap-2 rounded px-2.5 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-selected)]/60 hover:text-[var(--text-primary)]"
                      >
                        <FileCode2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>API registry</span>
                      </Link>
                      <Link
                        href={`/dashboard/projects/${activeProject.id}/consumers`}
                        className="flex items-center gap-2 rounded px-2.5 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-selected)]/60 hover:text-[var(--text-primary)]"
                      >
                        <GitFork className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Consumers &amp; dependencies</span>
                      </Link>
                      <Link
                        href={`/dashboard/projects/${activeProject.id}/settings`}
                        className="flex items-center gap-2 rounded px-2.5 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface-selected)]/60 hover:text-[var(--text-primary)]"
                      >
                        <Settings className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>CI/CD &amp; webhooks</span>
                      </Link>
                    </>
                  ) : (
                    <div className="space-y-1 opacity-55">
                      <span className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-[var(--text-muted)]">
                        <FileCode2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>API registry</span>
                      </span>
                      <span className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-[var(--text-muted)]">
                        <GitFork className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Consumers &amp; dependencies</span>
                      </span>
                      <span className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-[var(--text-muted)]">
                        <Settings className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>CI/CD &amp; webhooks</span>
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>
          </nav>
        </div>

        {/* Bottom User Profile & Logout */}
        <div className="border-t border-[var(--border-hairline)] px-4 py-3">
          <p className="truncate font-sans text-xs text-[var(--text-secondary)]">
            {user.email}
          </p>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="truncate text-xs font-medium text-[var(--text-primary)]">
              {user.name}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--accent-oxide)] disabled:opacity-60"
            >
              <LogOut className="h-3 w-3" aria-hidden="true" />
              <span>{isLoggingOut ? 'Signing out' : 'Log out'}</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column: Mobile Topbar / Desktop Command Strip + Page Content */}
      <div className="flex min-w-0 flex-1 flex-col md:min-h-0 md:overflow-hidden">
        {/* Mobile Header (< md) */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 md:hidden">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsMobileDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="rounded border border-transparent p-1.5 text-[var(--text-primary)] transition-colors hover:border-[var(--border-hairline)] hover:bg-[var(--bg-surface-secondary)]"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <Link href="/dashboard" aria-label="QYBERON Projects workspace">
              <Logo variant="full" tone="light" />
            </Link>
          </div>

          <span
            title={user.name}
            className="font-sans text-xs font-medium text-[var(--text-secondary)]"
          >
            {initials}
          </span>
        </header>

        {/* Desktop & Tablet Top Command Strip (md+) */}
        <header className="hidden h-12 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-6 md:flex lg:px-8">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs">
            {resolvedBreadcrumbs.map((crumb, index) => {
              const isLast = index === resolvedBreadcrumbs.length - 1;
              return (
                <span key={`${crumb.label}-${index}`} className="flex items-center gap-1.5">
                  {index > 0 && (
                    <ChevronRight
                      className="h-3.5 w-3.5 text-[var(--text-muted)]"
                      aria-hidden="true"
                    />
                  )}
                  {crumb.href && !isLast ? (
                    <Link
                      href={crumb.href}
                      className="text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                    >
                      {crumb.label}
                    </Link>
                  ) : (
                    <span
                      className={
                        isLast
                          ? 'font-semibold text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)]'
                      }
                    >
                      {crumb.label}
                    </span>
                  )}
                </span>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5">
            {/* Notification Bell Popover */}
            <div ref={notificationsRef} className="relative">
              <button
                type="button"
                onClick={() => setIsNotificationsOpen((prev) => !prev)}
                aria-expanded={isNotificationsOpen}
                aria-label={
                  hasFailedAlert
                    ? 'Recent alerts (includes failed deliveries)'
                    : 'Recent alerts'
                }
                title="Recent alerts"
                className="relative flex h-7 w-7 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-oxide)] hover:text-[var(--text-primary)]"
              >
                <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                {hasAlerts && (
                  <span
                    aria-hidden="true"
                    className={`absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-[var(--accent-oxide)] ${
                      hasFailedAlert ? 'ring-2 ring-[var(--bg-surface)]' : ''
                    }`}
                  />
                )}
              </button>

              {isNotificationsOpen && (
                <div
                  role="region"
                  aria-label="Recent webhook deliveries"
                  className="absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-lg"
                >
                  <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-3.5 py-2.5">
                    <span className="font-sans text-xs font-semibold text-[var(--text-primary)]">
                      Recent alerts
                    </span>
                    {hasAlerts && (
                      <span className="font-sans text-[11px] text-[var(--text-secondary)]">
                        Latest {recentDeliveries.length}
                      </span>
                    )}
                  </div>

                  {recentDeliveries.length === 0 ? (
                    <p className="px-3.5 py-5 text-center font-sans text-xs text-[var(--text-secondary)]">
                      No recent alerts
                    </p>
                  ) : (
                    <ul className="divide-y divide-[var(--border-hairline)]">
                      {recentDeliveries.map((delivery) => (
                        <li key={delivery.id} className="px-3.5 py-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <StatusBadge status={delivery.status} />
                            <span className="font-mono text-[11px] text-[var(--text-muted)]">
                              {formatAlertTimestamp(delivery.sentAt)}
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center justify-between gap-2">
                            <span className="truncate font-mono text-xs text-[var(--text-primary)]">
                              {delivery.eventType}
                            </span>
                            <span className="shrink-0 font-mono text-[11px] text-[var(--text-secondary)]">
                              HTTP {delivery.httpStatusCode ?? '—'}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  {targetProjectId && (
                    <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-3.5 py-2">
                      <Link
                        href={`/dashboard/projects/${targetProjectId}/settings`}
                        onClick={() => setIsNotificationsOpen(false)}
                        className="block font-sans text-xs font-medium text-[var(--accent-oxide)] transition-colors hover:text-[var(--accent-oxide-hover)]"
                      >
                        View all in CI/CD &amp; webhooks →
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </div>

            <span
              title={`${user.name} (${user.email})`}
              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-2 py-0.5 font-sans text-[11px] font-medium text-[var(--text-primary)]"
            >
              {initials}
            </span>
          </div>
        </header>

        {/* Main Workspace Content */}
        <main className="flex-1 px-4 py-6 sm:px-6 md:overflow-y-auto lg:px-8 lg:py-7">{children}</main>
      </div>

      {/* Mobile Dark Graphite Slide-Over Navigation Drawer */}
      {isMobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile workspace navigation"
        >
          <div
            className="fixed inset-0 bg-[#202124]/50"
            onClick={() => setIsMobileDrawerOpen(false)}
          />

          <div className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col justify-between bg-[var(--code-bg)] text-[var(--code-text)] shadow-xl">
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center justify-between border-b border-[#2E3036] px-4 py-3.5">
                <Logo variant="full" tone="dark" />
                <button
                  type="button"
                  onClick={() => setIsMobileDrawerOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded p-1 text-[#9B9690] transition-colors hover:bg-[var(--code-surface)] hover:text-[var(--code-text)]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="border-b border-[#2E3036] px-4 py-3.5">
                <p className="font-sans text-[11px] font-semibold uppercase tracking-wider text-[#9B9690]">
                  WORKSPACE
                </p>
                <p className="mt-1 truncate text-xs font-medium text-[var(--code-text)]">
                  {user.name}&apos;s Workspace
                </p>

                <label htmlFor="mobile-project-switcher" className="sr-only">
                  Switch project
                </label>
                <select
                  id="mobile-project-switcher"
                  value={resolvedProjectId ?? ''}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setIsMobileDrawerOpen(false);
                    if (nextId) {
                      router.push(`/dashboard/projects/${nextId}`);
                    } else {
                      router.push('/dashboard');
                    }
                  }}
                  className="mt-2.5 w-full rounded border border-[#36383F] bg-[var(--code-surface)] px-2.5 py-1.5 text-xs text-[var(--code-text)] focus:border-[var(--accent-oxide)] focus:outline-none"
                >
                  <option value="">All projects</option>
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
              </div>

              <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4 text-xs">
                <Link
                  href="/dashboard"
                  className={`block rounded px-3 py-2 transition-colors ${isDashboardRoot
                      ? 'border-l-2 border-[var(--accent-oxide)] bg-[#2A201E] font-medium text-[var(--code-text)]'
                      : 'text-[#C6C2BC] hover:bg-[var(--code-surface)] hover:text-[var(--code-text)]'
                    }`}
                >
                  All projects
                </Link>

                {targetProjectId && (
                  <>
                    <Link
                      href={`/dashboard/projects/${targetProjectId}`}
                      className={`block rounded px-3 py-2 transition-colors ${pathname === `/dashboard/projects/${targetProjectId}`
                          ? 'border-l-2 border-[var(--accent-oxide)] bg-[#2A201E] font-medium text-[var(--code-text)]'
                          : 'text-[#C6C2BC] hover:bg-[var(--code-surface)] hover:text-[var(--code-text)]'
                        }`}
                    >
                      API registry
                    </Link>

                    {resolvedProjectId && apis.length > 0 && (
                      <div className="space-y-1 py-1">
                        {apis.map((api) => {
                          const apiBase = `/dashboard/projects/${resolvedProjectId}/apis/${api.id}`;
                          return (
                            <div key={api.id} className="space-y-0.5">
                              <p className="px-3 py-1 font-medium text-[var(--code-text)]">
                                {api.name}
                              </p>
                              <div className="ml-3 space-y-0.5 border-l border-[#34363C] pl-2.5">
                                <Link
                                  href={apiBase}
                                  className="block rounded px-2.5 py-1.5 text-[#9B9690] hover:bg-[var(--code-surface)] hover:text-[var(--code-text)]"
                                >
                                  Versions &amp; specifications
                                </Link>
                                <Link
                                  href={`${apiBase}/changes`}
                                  className="block rounded px-2.5 py-1.5 text-[#9B9690] hover:bg-[var(--code-surface)] hover:text-[var(--code-text)]"
                                >
                                  Diff &amp; impact
                                </Link>
                                <Link
                                  href={`${apiBase}/quality`}
                                  className="block rounded px-2.5 py-1.5 text-[#9B9690] hover:bg-[var(--code-surface)] hover:text-[var(--code-text)]"
                                >
                                  Compatibility &amp; monitoring
                                </Link>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <Link
                      href={`/dashboard/projects/${targetProjectId}/consumers`}
                      className={`block rounded px-3 py-2 transition-colors ${isConsumersRoute
                          ? 'border-l-2 border-[var(--accent-oxide)] bg-[#2A201E] font-medium text-[var(--code-text)]'
                          : 'text-[#C6C2BC] hover:bg-[var(--code-surface)] hover:text-[var(--code-text)]'
                        }`}
                    >
                      Consumers &amp; dependencies
                    </Link>

                    <Link
                      href={`/dashboard/projects/${targetProjectId}/settings`}
                      className={`block rounded px-3 py-2 transition-colors ${isSettingsRoute
                          ? 'border-l-2 border-[var(--accent-oxide)] bg-[#2A201E] font-medium text-[var(--code-text)]'
                          : 'text-[#C6C2BC] hover:bg-[var(--code-surface)] hover:text-[var(--code-text)]'
                        }`}
                    >
                      CI/CD &amp; webhooks
                    </Link>
                  </>
                )}
              </nav>
            </div>

            <div className="flex items-center justify-between border-t border-[#2E3036] px-4 py-3.5 text-xs">
              <span className="truncate text-[#C6C2BC]">{user.name}</span>
              <button
                type="button"
                onClick={handleLogout}
                disabled={isLoggingOut}
                className="inline-flex items-center gap-1.5 font-medium text-[var(--accent-oxide)] hover:text-[#E07A5F] disabled:opacity-60"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isLoggingOut ? 'Signing out' : 'Log out'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
