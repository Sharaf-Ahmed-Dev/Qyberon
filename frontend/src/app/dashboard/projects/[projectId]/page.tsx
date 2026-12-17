'use client';

import { ArrowLeft, Plus, Search, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { AppShell } from '@/components/AppShell';
import { Modal } from '@/components/ui/Modal';
import { StateBanner } from '@/components/ui/StateBanner';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import type { ApiService, ApiVersion, EnvironmentType, Project } from '@/lib/types';

const ENVIRONMENT_SLOTS: ReadonlyArray<{ type: EnvironmentType; shortLabel: string }> = [
  { type: 'DEV', shortLabel: 'DEV' },
  { type: 'STAGING', shortLabel: 'STG' },
  { type: 'PROD', shortLabel: 'PROD' },
];

/**
 * Formats an ISO timestamp into a concise label such as "Today, 14:05",
 * "Yesterday", or "Dec 12".
 */
function formatRelativeDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round(
    (startOfToday.getTime() - startOfTarget.getTime()) / (1000 * 60 * 60 * 24)
  );

  const timeText = date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  if (diffDays === 0) {
    return `Today, ${timeText}`;
  }
  if (diffDays === 1) {
    return 'Yesterday';
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/**
 * Project Overview & API Registry screen (/dashboard/projects/[projectId]).
 * Displays inline project metrics, a searchable API registry with latest
 * OpenAPI version tags and environment badges, and Register / Delete API modals.
 */
export default function ProjectOverviewPage() {
  const params = useParams<{ projectId: string }>();
  const projectId = typeof params?.projectId === 'string' ? params.projectId : '';
  const { user } = useAuth();

  const [project, setProject] = useState<Project | null>(null);
  const [apis, setApis] = useState<ApiService[]>([]);
  const [versionsByApiId, setVersionsByApiId] = useState<Record<string, ApiVersion[]>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Register API modal state
  const [isRegisterOpen, setIsRegisterOpen] = useState(false);
  const [apiName, setApiName] = useState('');
  const [basePath, setBasePath] = useState('');
  const [apiDescription, setApiDescription] = useState('');
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [isRegistering, setIsRegistering] = useState(false);

  // Delete API confirmation modal state
  const [apiToDelete, setApiToDelete] = useState<ApiService | null>(null);
  const [confirmDeleteText, setConfirmDeleteText] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadProjectWorkspace = useCallback(async () => {
    if (!projectId) {
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const [projectRes, apisRes] = await Promise.all([
        apiClient.projects.get(projectId),
        apiClient.apis.list(projectId),
      ]);

      setProject(projectRes.project);
      setApis(apisRes.apis);

      // Load specification versions for each registered API in parallel so
      // rows display real version tags and total version counts.
      const versionResults = await Promise.allSettled(
        apisRes.apis.map((api) => apiClient.versions.list(projectId, api.id))
      );

      const nextVersionsMap: Record<string, ApiVersion[]> = {};
      apisRes.apis.forEach((api, index) => {
        const result = versionResults[index];
        nextVersionsMap[api.id] =
          result && result.status === 'fulfilled' ? result.value.versions : [];
      });
      setVersionsByApiId(nextVersionsMap);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Unable to load project workspace right now. Please try again.');
      }
    } finally {
      setIsLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (!user || !projectId) {
      return;
    }
    void loadProjectWorkspace();
  }, [user, projectId, loadProjectWorkspace]);

  const filteredApis = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) {
      return apis;
    }
    return apis.filter((api) => {
      const nameMatch = api.name.toLowerCase().includes(query);
      const pathMatch = api.basePath.toLowerCase().includes(query);
      const descMatch = (api.description ?? '').toLowerCase().includes(query);
      return nameMatch || pathMatch || descMatch;
    });
  }, [apis, searchQuery]);

  const totalSpecVersions = useMemo(() => {
    return apis.reduce((sum, api) => sum + (versionsByApiId[api.id]?.length ?? 0), 0);
  }, [apis, versionsByApiId]);

  const totalConfiguredEnvs = useMemo(() => {
    return apis.reduce((sum, api) => sum + (api.environments?.length ?? 0), 0);
  }, [apis]);

  function openRegisterModal() {
    setApiName('');
    setBasePath('');
    setApiDescription('');
    setRegisterError(null);
    setIsRegisterOpen(true);
  }

  function closeRegisterModal() {
    if (isRegistering) {
      return;
    }
    setIsRegisterOpen(false);
  }

  async function handleRegisterApi(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRegisterError(null);

    const trimmedName = apiName.trim();
    const trimmedPath = basePath.trim();
    const trimmedDesc = apiDescription.trim();

    if (trimmedName.length < 2) {
      setRegisterError('API name must be at least 2 characters long.');
      return;
    }

    if (trimmedName.length > 100) {
      setRegisterError('API name must be 100 characters or fewer.');
      return;
    }

    if (!trimmedPath.startsWith('/')) {
      setRegisterError('Base path must start with "/" (for example, /v1/orders).');
      return;
    }

    setIsRegistering(true);
    try {
      const response = await apiClient.apis.create(projectId, {
        name: trimmedName,
        basePath: trimmedPath,
        description: trimmedDesc || undefined,
      });

      setApis((prev) => [response.api, ...prev]);
      setVersionsByApiId((prev) => ({
        ...prev,
        [response.api.id]: [],
      }));
      setIsRegisterOpen(false);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setRegisterError(error.message);
      } else {
        setRegisterError('Unable to register API right now. Please try again.');
      }
    } finally {
      setIsRegistering(false);
    }
  }

  function openDeleteModal(api: ApiService) {
    setApiToDelete(api);
    setConfirmDeleteText('');
    setDeleteError(null);
  }

  function closeDeleteModal() {
    if (isDeleting) {
      return;
    }
    setApiToDelete(null);
    setConfirmDeleteText('');
    setDeleteError(null);
  }

  async function handleDeleteApi(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!apiToDelete) {
      return;
    }

    if (confirmDeleteText !== apiToDelete.name) {
      setDeleteError('Entered API name does not match.');
      return;
    }

    setDeleteError(null);
    setIsDeleting(true);
    try {
      await apiClient.apis.remove(projectId, apiToDelete.id);
      setApis((prev) => prev.filter((item) => item.id !== apiToDelete.id));
      setVersionsByApiId((prev) => {
        const next = { ...prev };
        delete next[apiToDelete.id];
        return next;
      });
      setApiToDelete(null);
      setConfirmDeleteText('');
    } catch (error) {
      if (error instanceof ApiClientError) {
        setDeleteError(error.message);
      } else {
        setDeleteError('Unable to delete API right now. Please try again.');
      }
    } finally {
      setIsDeleting(false);
    }
  }

  const apiCountLabel = `${filteredApis.length} ${filteredApis.length === 1 ? 'API' : 'APIs'}`;

  return (
    <AppShell
      activeProjectId={projectId}
      apis={apis}
      breadcrumbs={[
        { label: 'Workspace', href: '/dashboard' },
        { label: 'Projects', href: '/dashboard' },
        { label: project?.name ?? 'Project overview' },
      ]}
    >
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--accent-oxide)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to projects</span>
          </Link>
        </div>

        {isLoading ? (
          <StateBanner
            variant="loading"
            title="Loading project registry"
            description="Fetching project metadata, registered APIs, and specification versions."
          />
        ) : errorMessage ? (
          <StateBanner
            variant="error"
            title="Could not load project"
            description={errorMessage}
            actionLabel="Retry"
            onAction={() => {
              void loadProjectWorkspace();
            }}
          />
        ) : project ? (
          <>
            {/* Project Header */}
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-[28px]">
                  {project.name}
                </h1>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                  {project.description || 'No project description provided.'}
                </p>
              </div>

              <button
                type="button"
                onClick={openRegisterModal}
                className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded bg-[var(--accent-oxide)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-oxide-hover)] sm:w-auto"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Register API</span>
              </button>
            </div>

            {/* Inline Metric Strip */}
            <section
              aria-label="Project summary metrics"
              className="grid grid-cols-2 overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] sm:grid-cols-4"
            >
              <div className="border-r border-b border-[var(--border-hairline)] px-4 py-3.5 sm:border-b-0">
                <p className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
                  {apis.length}
                </p>
                <p className="mt-0.5 font-sans text-xs text-[var(--text-secondary)]">
                  Registered APIs
                </p>
              </div>

              <div className="border-b border-[var(--border-hairline)] px-4 py-3.5 sm:border-r sm:border-b-0">
                <p className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
                  {totalSpecVersions}
                </p>
                <p className="mt-0.5 font-sans text-xs text-[var(--text-secondary)]">
                  Specification versions
                </p>
              </div>

              <div className="border-r border-[var(--border-hairline)] px-4 py-3.5">
                <p className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
                  {totalConfiguredEnvs}
                </p>
                <p className="mt-0.5 font-sans text-xs text-[var(--text-secondary)]">
                  Configured environments
                </p>
              </div>

              <div className="px-4 py-3.5">
                <p className="font-mono text-sm font-semibold leading-7 text-[var(--text-primary)]">
                  {formatRelativeDate(project.updatedAt)}
                </p>
                <p className="mt-0.5 font-sans text-xs text-[var(--text-secondary)]">
                  Latest activity
                </p>
              </div>
            </section>

            {/* API Registry Section */}
            <section aria-label="API registry" className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    API registry
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Latest OpenAPI version and environment configuration per service.
                  </p>
                </div>

                <p className="font-sans text-xs font-medium text-[var(--text-secondary)]">
                  {apiCountLabel}
                </p>
              </div>

              {/* Search Input */}
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search APIs by name or base path"
                  aria-label="Search APIs by name or base path"
                  className="w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] py-2 pr-3 pl-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
                />
              </div>

              {apis.length === 0 ? (
                <StateBanner
                  variant="empty"
                  title="No APIs registered yet"
                  description="No APIs registered in this project yet. Register an API to start tracking OpenAPI versions."
                  actionLabel="+ Register API"
                  onAction={openRegisterModal}
                />
              ) : filteredApis.length === 0 ? (
                <StateBanner
                  variant="empty"
                  title="No matching APIs"
                  description={`No registered APIs matched "${searchQuery.trim()}".`}
                  actionLabel="Clear search"
                  onAction={() => setSearchQuery('')}
                />
              ) : (
                <div className="overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[700px] border-collapse text-left">
                      <thead>
                        <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)]">
                          <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                            API
                          </th>
                          <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                            Base path
                          </th>
                          <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                            Latest version
                          </th>
                          <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                            Environments
                          </th>
                          <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                            Updated
                          </th>
                          <th className="px-4 py-2.5 text-right font-sans text-xs font-semibold text-[var(--text-secondary)]">
                            Actions
                          </th>
                        </tr>
                      </thead>

                      <tbody className="divide-y divide-[var(--border-hairline)]">
                        {filteredApis.map((api) => {
                          const versions = versionsByApiId[api.id] ?? [];
                          const latestVersion = versions[0];
                          const configuredEnvs = api.environments ?? [];

                          return (
                            <tr
                              key={api.id}
                              className="transition-colors hover:bg-[var(--bg-canvas)]/70"
                            >
                              <td className="px-4 py-3.5 align-top">
                                <Link
                                  href={`/dashboard/projects/${projectId}/apis/${api.id}`}
                                  className="text-sm font-semibold text-[var(--text-primary)] transition-colors hover:text-[var(--accent-oxide)]"
                                >
                                  {api.name}
                                </Link>
                                {api.description ? (
                                  <p className="mt-0.5 line-clamp-1 text-xs text-[var(--text-secondary)]">
                                    {api.description}
                                  </p>
                                ) : (
                                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                                    No description
                                  </p>
                                )}
                              </td>

                              <td className="px-4 py-3.5 align-middle font-mono text-xs whitespace-nowrap text-[var(--text-primary)]">
                                {api.basePath}
                              </td>

                              <td className="px-4 py-3.5 align-middle whitespace-nowrap">
                                {latestVersion ? (
                                  <span className="font-mono text-xs font-medium text-[var(--text-primary)]">
                                    {latestVersion.versionTag}
                                  </span>
                                ) : (
                                  <span className="font-mono text-xs text-[var(--text-muted)]">
                                    No spec yet
                                  </span>
                                )}
                              </td>

                              <td className="px-4 py-3.5 align-middle whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  {ENVIRONMENT_SLOTS.map((slot) => {
                                    const match = configuredEnvs.find(
                                      (env) => env.name === slot.type
                                    );
                                    return (
                                      <span
                                        key={slot.type}
                                        title={
                                          match
                                            ? `${slot.type}: ${match.baseUrl}`
                                            : `${slot.type}: Not configured`
                                        }
                                        className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${
                                          match
                                            ? 'border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] font-medium text-[var(--text-primary)]'
                                            : 'text-[var(--text-muted)]/60'
                                        }`}
                                      >
                                        {slot.shortLabel}
                                      </span>
                                    );
                                  })}
                                </div>
                              </td>

                              <td className="px-4 py-3.5 align-middle font-mono text-xs whitespace-nowrap text-[var(--text-secondary)]">
                                {formatRelativeDate(api.updatedAt)}
                              </td>

                              <td className="px-4 py-3.5 text-right align-middle whitespace-nowrap">
                                <div className="inline-flex items-center gap-2.5">
                                  <Link
                                    href={`/dashboard/projects/${projectId}/apis/${api.id}`}
                                    className="text-xs font-medium text-[var(--accent-oxide)] transition-colors hover:text-[var(--accent-oxide-hover)]"
                                  >
                                    Open ↗
                                  </Link>

                                  <button
                                    type="button"
                                    onClick={() => openDeleteModal(api)}
                                    aria-label={`Delete ${api.name}`}
                                    title={`Delete ${api.name}`}
                                    className="inline-flex items-center justify-center rounded border border-transparent p-1.5 text-[var(--text-secondary)] transition-colors hover:border-[var(--status-danger-border)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-text)]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile swipe hint footer */}
                  <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-4 py-2 font-mono text-[11px] text-[var(--text-muted)] md:hidden">
                    Swipe table for more columns →
                  </div>
                </div>
              )}
            </section>
          </>
        ) : null}
      </div>

      {/* Register API Modal */}
      <Modal
        isOpen={isRegisterOpen}
        onClose={closeRegisterModal}
        title="Register an API"
        subtitle={
          project
            ? `Add a service contract to ${project.name}.`
            : 'Add a service contract to this project.'
        }
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={closeRegisterModal}
              disabled={isRegistering}
              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-secondary)] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="register-api-form"
              disabled={isRegistering}
              className="rounded bg-[var(--accent-oxide)] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-oxide-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isRegistering ? 'Registering...' : 'Register API'}
            </button>
          </>
        }
      >
        <form id="register-api-form" onSubmit={handleRegisterApi} className="space-y-4">
          {registerError && (
            <StateBanner
              variant="error"
              title="Could not register API"
              description={registerError}
            />
          )}

          <div>
            <label
              htmlFor="register-api-name"
              className="block text-xs font-medium text-[var(--text-primary)]"
            >
              API name
            </label>
            <input
              id="register-api-name"
              type="text"
              required
              autoFocus
              maxLength={100}
              value={apiName}
              onChange={(e) => setApiName(e.target.value)}
              placeholder="Orders API"
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="register-api-base-path"
              className="block text-xs font-medium text-[var(--text-primary)]"
            >
              Base path
            </label>
            <input
              id="register-api-base-path"
              type="text"
              required
              value={basePath}
              onChange={(e) => setBasePath(e.target.value)}
              placeholder="/v1/orders"
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="register-api-description"
              className="block text-xs font-medium text-[var(--text-primary)]"
            >
              Description{' '}
              <span className="font-normal text-[var(--text-muted)]">(optional)</span>
            </label>
            <textarea
              id="register-api-description"
              rows={3}
              maxLength={500}
              value={apiDescription}
              onChange={(e) => setApiDescription(e.target.value)}
              placeholder="Order lifecycle, fulfillment state, and checkout webhooks"
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
            />
          </div>
        </form>
      </Modal>

      {/* Delete API Confirmation Modal */}
      <Modal
        isOpen={Boolean(apiToDelete)}
        onClose={closeDeleteModal}
        title={apiToDelete ? `Delete ${apiToDelete.name}?` : 'Delete API?'}
        subtitle="This action cannot be undone. To confirm, enter the API name."
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={closeDeleteModal}
              disabled={isDeleting}
              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-secondary)] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="delete-api-form"
              disabled={
                isDeleting || !apiToDelete || confirmDeleteText !== apiToDelete.name
              }
              className="rounded bg-[var(--status-danger-text)] px-4 py-2 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {isDeleting ? 'Deleting...' : 'Delete API'}
            </button>
          </>
        }
      >
        <form id="delete-api-form" onSubmit={handleDeleteApi} className="space-y-4">
          {deleteError && (
            <StateBanner
              variant="error"
              title="Could not delete API"
              description={deleteError}
            />
          )}

          <div>
            <label
              htmlFor="confirm-delete-api-name"
              className="block text-xs font-medium text-[var(--text-primary)]"
            >
              Confirm API name
            </label>
            <input
              id="confirm-delete-api-name"
              type="text"
              autoFocus
              value={confirmDeleteText}
              onChange={(e) => setConfirmDeleteText(e.target.value)}
              placeholder={apiToDelete?.name ?? ''}
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--status-danger-text)] focus:outline-none"
            />
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
