'use client';

import { ArrowLeft, Plus, Search, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { AppShell } from '@/components/AppShell';
import { Modal } from '@/components/ui/Modal';
import { StateBanner } from '@/components/ui/StateBanner';
import { HttpMethodPill } from '@/components/ui/StatusBadge';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import type { ApiService, Consumer, HttpMethod, Project } from '@/lib/types';

const HTTP_METHOD_OPTIONS: ReadonlyArray<HttpMethod> = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
];

/**
 * Consumers & Dependencies screen (/dashboard/projects/[projectId]/consumers).
 * Manages downstream consumer applications and maps the specific API endpoints
 * each consumer depends on for breaking-change blast-radius analysis.
 */
export default function ProjectConsumersPage() {
  const params = useParams<{ projectId: string }>();
  const projectId = typeof params?.projectId === 'string' ? params.projectId : '';
  const { user } = useAuth();

  const [project, setProject] = useState<Project | null>(null);
  const [apis, setApis] = useState<ApiService[]>([]);
  const [consumers, setConsumers] = useState<Consumer[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Register consumer modal state
  const [isRegisterOpen, setIsRegisterOpen] = useState(false);
  const [consumerName, setConsumerName] = useState('');
  const [ownerTeam, setOwnerTeam] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [consumerDescription, setConsumerDescription] = useState('');
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [isRegistering, setIsRegistering] = useState(false);

  // Add endpoint dependency modal state
  const [dependencyTargetConsumer, setDependencyTargetConsumer] = useState<Consumer | null>(
    null
  );
  const [selectedApiId, setSelectedApiId] = useState('');
  const [selectedMethod, setSelectedMethod] = useState<HttpMethod>('GET');
  const [endpointPath, setEndpointPath] = useState('');
  const [dependencyNotes, setDependencyNotes] = useState('');
  const [dependencyError, setDependencyError] = useState<string | null>(null);
  const [isAddingDependency, setIsAddingDependency] = useState(false);

  // Delete consumer confirmation modal state
  const [consumerToDelete, setConsumerToDelete] = useState<Consumer | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeletingConsumer, setIsDeletingConsumer] = useState(false);

  // Inline dependency removal loading state
  const [removingDependencyId, setRemovingDependencyId] = useState<string | null>(null);

  const loadConsumersWorkspace = useCallback(async () => {
    if (!projectId) {
      return;
    }

    setIsLoading(true);
    setLoadError(null);

    try {
      const [projectRes, apisRes, consumersRes] = await Promise.all([
        apiClient.projects.get(projectId),
        apiClient.apis.list(projectId),
        apiClient.consumers.list(projectId),
      ]);

      setProject(projectRes.project);
      setApis(apisRes.apis);
      setConsumers(consumersRes.consumers);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setLoadError(error.message);
      } else {
        setLoadError('Unable to load project consumers right now. Please try again.');
      }
    } finally {
      setIsLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (!user || !projectId) {
      return;
    }
    void loadConsumersWorkspace();
  }, [user, projectId, loadConsumersWorkspace]);

  const apisById = useMemo(() => {
    const map: Record<string, ApiService> = {};
    for (const api of apis) {
      map[api.id] = api;
    }
    return map;
  }, [apis]);

  const filteredConsumers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) {
      return consumers;
    }
    return consumers.filter((consumer) => {
      return (
        consumer.name.toLowerCase().includes(query) ||
        consumer.ownerTeam.toLowerCase().includes(query) ||
        consumer.contactEmail.toLowerCase().includes(query)
      );
    });
  }, [consumers, searchQuery]);

  function openRegisterModal() {
    setConsumerName('');
    setOwnerTeam('');
    setContactEmail('');
    setConsumerDescription('');
    setRegisterError(null);
    setIsRegisterOpen(true);
  }

  function closeRegisterModal() {
    if (isRegistering) {
      return;
    }
    setIsRegisterOpen(false);
  }

  async function handleRegisterConsumer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRegisterError(null);
    setActionSuccess(null);

    const trimmedName = consumerName.trim();
    const trimmedTeam = ownerTeam.trim();
    const trimmedEmail = contactEmail.trim();
    const trimmedDesc = consumerDescription.trim();

    if (trimmedName.length < 2) {
      setRegisterError('Consumer name must be at least 2 characters long.');
      return;
    }

    if (trimmedTeam.length < 2) {
      setRegisterError('Owner team must be at least 2 characters long.');
      return;
    }

    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setRegisterError('Please enter a valid contact email address.');
      return;
    }

    setIsRegistering(true);
    try {
      const response = await apiClient.consumers.create(projectId, {
        name: trimmedName,
        ownerTeam: trimmedTeam,
        contactEmail: trimmedEmail,
        description: trimmedDesc || undefined,
      });

      setConsumers((prev) => [
        {
          ...response.consumer,
          dependencies: response.consumer.dependencies ?? [],
        },
        ...prev,
      ]);
      setIsRegisterOpen(false);
      setActionSuccess(`Registered consumer "${response.consumer.name}".`);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setRegisterError(error.message);
      } else {
        setRegisterError('Unable to register consumer right now. Please try again.');
      }
    } finally {
      setIsRegistering(false);
    }
  }

  function openAddDependencyModal(consumer: Consumer) {
    setDependencyTargetConsumer(consumer);
    setSelectedApiId(apis[0]?.id ?? '');
    setSelectedMethod('GET');
    setEndpointPath('');
    setDependencyNotes('');
    setDependencyError(null);
  }

  function closeAddDependencyModal() {
    if (isAddingDependency) {
      return;
    }
    setDependencyTargetConsumer(null);
  }

  async function handleAddDependency(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dependencyTargetConsumer) {
      return;
    }

    setDependencyError(null);
    setActionSuccess(null);

    if (!selectedApiId) {
      setDependencyError('Select a registered API service first.');
      return;
    }

    const trimmedPath = endpointPath.trim();
    if (!trimmedPath.startsWith('/')) {
      setDependencyError('Endpoint path must start with "/" (for example, /payments).');
      return;
    }

    setIsAddingDependency(true);
    try {
      const response = await apiClient.consumers.addDependency(
        projectId,
        dependencyTargetConsumer.id,
        {
          apiServiceId: selectedApiId,
          httpMethod: selectedMethod,
          endpointPath: trimmedPath,
          notes: dependencyNotes.trim() || undefined,
        }
      );

      setConsumers((prev) =>
        prev.map((item) => {
          if (item.id !== dependencyTargetConsumer.id) {
            return item;
          }
          return {
            ...item,
            dependencies: [...(item.dependencies ?? []), response.dependency],
          };
        })
      );

      setActionSuccess(
        `Mapped ${response.dependency.httpMethod} ${response.dependency.endpointPath} to ${dependencyTargetConsumer.name}.`
      );
      setDependencyTargetConsumer(null);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setDependencyError(error.message);
      } else {
        setDependencyError('Unable to add endpoint dependency right now.');
      }
    } finally {
      setIsAddingDependency(false);
    }
  }

  async function handleRemoveDependency(consumerId: string, dependencyId: string) {
    setActionError(null);
    setActionSuccess(null);
    setRemovingDependencyId(dependencyId);

    try {
      await apiClient.consumers.removeDependency(projectId, consumerId, dependencyId);
      setConsumers((prev) =>
        prev.map((item) => {
          if (item.id !== consumerId) {
            return item;
          }
          return {
            ...item,
            dependencies: (item.dependencies ?? []).filter(
              (dep) => dep.id !== dependencyId
            ),
          };
        })
      );
      setActionSuccess('Removed endpoint dependency.');
    } catch (error) {
      if (error instanceof ApiClientError) {
        setActionError(error.message);
      } else {
        setActionError('Unable to remove endpoint dependency right now.');
      }
    } finally {
      setRemovingDependencyId(null);
    }
  }

  function openDeleteConsumerModal(consumer: Consumer) {
    setConsumerToDelete(consumer);
    setDeleteError(null);
  }

  function closeDeleteConsumerModal() {
    if (isDeletingConsumer) {
      return;
    }
    setConsumerToDelete(null);
  }

  async function handleDeleteConsumer() {
    if (!consumerToDelete) {
      return;
    }

    setDeleteError(null);
    setActionSuccess(null);
    setIsDeletingConsumer(true);

    try {
      await apiClient.consumers.remove(projectId, consumerToDelete.id);
      setConsumers((prev) => prev.filter((item) => item.id !== consumerToDelete.id));
      setActionSuccess(`Removed consumer "${consumerToDelete.name}".`);
      setConsumerToDelete(null);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setDeleteError(error.message);
      } else {
        setDeleteError('Unable to delete consumer right now. Please try again.');
      }
    } finally {
      setIsDeletingConsumer(false);
    }
  }

  const consumerCountLabel = `${filteredConsumers.length} ${
    filteredConsumers.length === 1 ? 'consumer' : 'consumers'
  }`;

  return (
    <AppShell
      activeProjectId={projectId}
      apis={apis}
      breadcrumbs={[
        { label: 'Workspace', href: '/dashboard' },
        { label: 'Projects', href: '/dashboard' },
        {
          label: project?.name ?? 'Project',
          href: `/dashboard/projects/${projectId}`,
        },
        { label: 'Consumers & dependencies' },
      ]}
    >
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <Link
            href={`/dashboard/projects/${projectId}`}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--accent-oxide)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to {project?.name ?? 'project'}</span>
          </Link>
        </div>

        {isLoading ? (
          <StateBanner
            variant="loading"
            title="Loading consumers"
            description="Fetching registered downstream services and their endpoint dependencies."
          />
        ) : loadError ? (
          <StateBanner
            variant="error"
            title="Could not load consumers"
            description={loadError}
            actionLabel="Retry"
            onAction={() => {
              void loadConsumersWorkspace();
            }}
          />
        ) : (
          <>
            {/* Page Header */}
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h1 className="font-sans text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-[28px]">
                  Consumers &amp; dependencies
                </h1>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                  Register downstream services and map the API endpoints they rely on to calculate breaking-change blast radius.
                </p>
              </div>

              <button
                type="button"
                onClick={openRegisterModal}
                className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded bg-[var(--accent-oxide)] px-4 py-2 font-sans text-sm font-medium text-white transition-colors hover:bg-[var(--accent-oxide-hover)] sm:w-auto"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Register consumer</span>
              </button>
            </div>

            {actionSuccess && (
              <StateBanner variant="success" title="Updated" description={actionSuccess} />
            )}

            {actionError && (
              <StateBanner
                variant="error"
                title="Action failed"
                description={actionError}
              />
            )}

            {consumers.length === 0 ? (
              <StateBanner
                variant="empty"
                title="No consumers registered yet"
                description="No consumers registered yet. Register a downstream service to map endpoint dependencies and trace breaking-change blast radius."
                actionLabel="+ Register consumer"
                onAction={openRegisterModal}
              />
            ) : (
              <div className="space-y-4">
                {/* Search & Count Row */}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="relative flex-1">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search consumers by name, team, or email"
                      aria-label="Search consumers"
                      className="w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] py-2 pr-3 pl-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
                    />
                  </div>

                  <p className="shrink-0 font-sans text-xs font-medium text-[var(--text-secondary)] sm:pl-3">
                    {consumerCountLabel}
                  </p>
                </div>

                {filteredConsumers.length === 0 ? (
                  <StateBanner
                    variant="empty"
                    title="No matching consumers"
                    description={`No consumers matched "${searchQuery.trim()}".`}
                    actionLabel="Clear search"
                    onAction={() => setSearchQuery('')}
                  />
                ) : (
                  <div className="space-y-4">
                    {filteredConsumers.map((consumer) => {
                      const dependencies = consumer.dependencies ?? [];
                      return (
                        <section
                          key={consumer.id}
                          aria-label={consumer.name}
                          className="overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                        >
                          {/* Consumer Card Header */}
                          <div className="flex flex-col gap-3 border-b border-[var(--border-hairline)] px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2.5">
                                <h2 className="font-sans text-base font-semibold text-[var(--text-primary)]">
                                  {consumer.name}
                                </h2>
                                <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-2 py-0.5 font-sans text-[11px] font-medium text-[var(--text-secondary)]">
                                  {dependencies.length}{' '}
                                  {dependencies.length === 1 ? 'dependency' : 'dependencies'}
                                </span>
                              </div>
                              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                                {consumer.ownerTeam} · {consumer.contactEmail}
                              </p>
                              {consumer.description && (
                                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                                  {consumer.description}
                                </p>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openAddDependencyModal(consumer)}
                                className="inline-flex items-center gap-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 font-sans text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-oxide)] hover:text-[var(--accent-oxide)]"
                              >
                                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Add dependency</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => openDeleteConsumerModal(consumer)}
                                aria-label={`Delete ${consumer.name}`}
                                title={`Delete ${consumer.name}`}
                                className="inline-flex items-center justify-center rounded border border-transparent p-1.5 text-[var(--text-secondary)] transition-colors hover:border-[var(--status-danger-border)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-text)]"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          {/* Subscribed Endpoint Dependencies */}
                          {dependencies.length === 0 ? (
                            <div className="px-5 py-4 text-xs text-[var(--text-secondary)]">
                              No endpoint dependencies mapped yet. Click{' '}
                              <button
                                type="button"
                                onClick={() => openAddDependencyModal(consumer)}
                                className="font-medium text-[var(--accent-oxide)] hover:underline"
                              >
                                + Add dependency
                              </button>{' '}
                              to link this consumer to an API route.
                            </div>
                          ) : (
                            <div className="overflow-x-auto">
                              <table className="w-full min-w-[600px] border-collapse text-left">
                                <thead>
                                  <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)]">
                                    <th className="px-5 py-2 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                      API
                                    </th>
                                    <th className="px-4 py-2 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                      Method
                                    </th>
                                    <th className="px-4 py-2 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                      Endpoint path
                                    </th>
                                    <th className="px-4 py-2 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                      Notes
                                    </th>
                                    <th className="px-5 py-2 text-right font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                      Actions
                                    </th>
                                  </tr>
                                </thead>

                                <tbody className="divide-y divide-[var(--border-hairline)]">
                                  {dependencies.map((dep) => {
                                    const targetApi = apisById[dep.apiServiceId];
                                    const isRemovingThis = removingDependencyId === dep.id;
                                    return (
                                      <tr
                                        key={dep.id}
                                        className="transition-colors hover:bg-[var(--bg-canvas)]/60"
                                      >
                                        <td className="px-5 py-3 align-middle">
                                          {targetApi ? (
                                            <Link
                                              href={`/dashboard/projects/${projectId}/apis/${targetApi.id}`}
                                              className="text-xs font-semibold text-[var(--text-primary)] transition-colors hover:text-[var(--accent-oxide)]"
                                            >
                                              {targetApi.name}
                                            </Link>
                                          ) : (
                                            <span className="text-xs text-[var(--text-muted)]">
                                              Unknown API
                                            </span>
                                          )}
                                          {targetApi && (
                                            <span className="ml-2 font-mono text-[11px] text-[var(--text-muted)]">
                                              {targetApi.basePath}
                                            </span>
                                          )}
                                        </td>

                                        <td className="px-4 py-3 align-middle whitespace-nowrap">
                                          <HttpMethodPill method={dep.httpMethod} />
                                        </td>

                                        <td className="px-4 py-3 align-middle font-mono text-xs text-[var(--text-primary)]">
                                          {dep.endpointPath}
                                        </td>

                                        <td className="px-4 py-3 align-middle text-xs text-[var(--text-secondary)]">
                                          {dep.notes || '—'}
                                        </td>

                                        <td className="px-5 py-3 text-right align-middle whitespace-nowrap">
                                          <button
                                            type="button"
                                            disabled={isRemovingThis}
                                            onClick={() => {
                                              void handleRemoveDependency(
                                                consumer.id,
                                                dep.id
                                              );
                                            }}
                                            aria-label={`Remove ${dep.httpMethod} ${dep.endpointPath}`}
                                            className="inline-flex items-center gap-1 rounded border border-transparent px-2 py-1 font-sans text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--status-danger-border)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-text)] disabled:opacity-50"
                                          >
                                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                                            <span>{isRemovingThis ? 'Removing' : 'Remove'}</span>
                                          </button>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </section>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Register Consumer Modal */}
      <Modal
        isOpen={isRegisterOpen}
        onClose={closeRegisterModal}
        title="Register a consumer"
        subtitle="Associate a downstream application with its owner team and contact email."
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={closeRegisterModal}
              disabled={isRegistering}
              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 font-sans text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-secondary)] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="register-consumer-form"
              disabled={isRegistering}
              className="rounded bg-[var(--accent-oxide)] px-4 py-2 font-sans text-xs font-medium text-white transition-colors hover:bg-[var(--accent-oxide-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isRegistering ? 'Registering...' : 'Register consumer'}
            </button>
          </>
        }
      >
        <form id="register-consumer-form" onSubmit={handleRegisterConsumer} className="space-y-4">
          {registerError && (
            <StateBanner
              variant="error"
              title="Could not register consumer"
              description={registerError}
            />
          )}

          <div>
            <label
              htmlFor="consumer-name"
              className="block font-sans text-xs font-medium text-[var(--text-primary)]"
            >
              Consumer name
            </label>
            <input
              id="consumer-name"
              type="text"
              required
              autoFocus
              maxLength={100}
              value={consumerName}
              onChange={(e) => setConsumerName(e.target.value)}
              placeholder="Storefront Web"
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="consumer-owner-team"
              className="block font-sans text-xs font-medium text-[var(--text-primary)]"
            >
              Owner team
            </label>
            <input
              id="consumer-owner-team"
              type="text"
              required
              maxLength={100}
              value={ownerTeam}
              onChange={(e) => setOwnerTeam(e.target.value)}
              placeholder="Commerce UX"
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="consumer-contact-email"
              className="block font-sans text-xs font-medium text-[var(--text-primary)]"
            >
              Contact email
            </label>
            <input
              id="consumer-contact-email"
              type="email"
              required
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="storefront@company.com"
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="consumer-description"
              className="block font-sans text-xs font-medium text-[var(--text-primary)]"
            >
              Description{' '}
              <span className="font-normal text-[var(--text-muted)]">(optional)</span>
            </label>
            <textarea
              id="consumer-description"
              rows={2}
              maxLength={500}
              value={consumerDescription}
              onChange={(e) => setConsumerDescription(e.target.value)}
              placeholder="Customer checkout and order tracking web client"
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
            />
          </div>
        </form>
      </Modal>

      {/* Add Endpoint Dependency Modal */}
      <Modal
        isOpen={Boolean(dependencyTargetConsumer)}
        onClose={closeAddDependencyModal}
        title="Add endpoint dependency"
        subtitle={
          dependencyTargetConsumer
            ? `Subscribe ${dependencyTargetConsumer.name} to an API endpoint.`
            : undefined
        }
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={closeAddDependencyModal}
              disabled={isAddingDependency}
              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 font-sans text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-secondary)] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="add-dependency-form"
              disabled={isAddingDependency || apis.length === 0}
              className="rounded bg-[var(--accent-oxide)] px-4 py-2 font-sans text-xs font-medium text-white transition-colors hover:bg-[var(--accent-oxide-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isAddingDependency ? 'Adding...' : 'Add dependency'}
            </button>
          </>
        }
      >
        <form id="add-dependency-form" onSubmit={handleAddDependency} className="space-y-4">
          {dependencyError && (
            <StateBanner
              variant="error"
              title="Could not add dependency"
              description={dependencyError}
            />
          )}

          {apis.length === 0 ? (
            <StateBanner
              variant="empty"
              title="No APIs registered in this project"
              description="Register at least one API in the project registry before mapping endpoint dependencies."
            />
          ) : (
            <>
              <div>
                <label
                  htmlFor="dep-api-select"
                  className="block font-sans text-xs font-medium text-[var(--text-primary)]"
                >
                  API
                </label>
                <select
                  id="dep-api-select"
                  value={selectedApiId}
                  onChange={(e) => setSelectedApiId(e.target.value)}
                  className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-oxide)] focus:outline-none"
                >
                  {apis.map((api) => (
                    <option key={api.id} value={api.id}>
                      {api.name} ({api.basePath})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[130px_1fr]">
                <div>
                  <label
                    htmlFor="dep-http-method"
                    className="block font-sans text-xs font-medium text-[var(--text-primary)]"
                  >
                    HTTP method
                  </label>
                  <select
                    id="dep-http-method"
                    value={selectedMethod}
                    onChange={(e) => setSelectedMethod(e.target.value as HttpMethod)}
                    className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-sm text-[var(--text-primary)] focus:border-[var(--accent-oxide)] focus:outline-none"
                  >
                    {HTTP_METHOD_OPTIONS.map((method) => (
                      <option key={method} value={method}>
                        {method}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="dep-endpoint-path"
                    className="block font-sans text-xs font-medium text-[var(--text-primary)]"
                  >
                    Endpoint path
                  </label>
                  <input
                    id="dep-endpoint-path"
                    type="text"
                    required
                    value={endpointPath}
                    onChange={(e) => setEndpointPath(e.target.value)}
                    placeholder="/payments"
                    className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="dep-notes"
                  className="block font-sans text-xs font-medium text-[var(--text-primary)]"
                >
                  Notes{' '}
                  <span className="font-normal text-[var(--text-muted)]">(optional)</span>
                </label>
                <input
                  id="dep-notes"
                  type="text"
                  maxLength={300}
                  value={dependencyNotes}
                  onChange={(e) => setDependencyNotes(e.target.value)}
                  placeholder="Checkout payment confirmation view"
                  className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
                />
              </div>
            </>
          )}
        </form>
      </Modal>

      {/* Delete Consumer Confirmation Modal */}
      <Modal
        isOpen={Boolean(consumerToDelete)}
        onClose={closeDeleteConsumerModal}
        title={consumerToDelete ? `Delete ${consumerToDelete.name}?` : 'Delete consumer?'}
        subtitle="This removes the consumer service and all of its mapped endpoint dependencies."
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={closeDeleteConsumerModal}
              disabled={isDeletingConsumer}
              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 font-sans text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-secondary)] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isDeletingConsumer}
              onClick={() => {
                void handleDeleteConsumer();
              }}
              className="rounded bg-[var(--status-danger-text)] px-4 py-2 font-sans text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isDeletingConsumer ? 'Deleting...' : 'Delete consumer'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {deleteError && (
            <StateBanner
              variant="error"
              title="Could not delete consumer"
              description={deleteError}
            />
          )}

          {consumerToDelete && (
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Are you sure you want to remove{' '}
              <span className="font-semibold text-[var(--text-primary)]">
                {consumerToDelete.name}
              </span>{' '}
              ({consumerToDelete.ownerTeam})? This action cannot be undone.
            </p>
          )}
        </div>
      </Modal>
    </AppShell>
  );
}
