'use client';

import { Plus, Search, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { AppShell } from '@/components/AppShell';
import { Modal } from '@/components/ui/Modal';
import { StateBanner } from '@/components/ui/StateBanner';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import type { Project } from '@/lib/types';

/**
 * Formats an ISO timestamp into a concise engineering table label such as
 * "Today, 14:05", "Yesterday", or "Dec 12".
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

function formatActivityStamp(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return 'RECENT';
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
    return `TODAY · ${timeText}`;
  }
  if (diffDays === 1) {
    return 'YESTERDAY';
  }
  return date
    .toLocaleDateString([], { month: 'short', day: 'numeric' })
    .toUpperCase();
}

/**
 * Main authenticated Projects Workspace (/dashboard) listing API projects,
 * live search filtering, recent project activity, and create/delete modals.
 */
export default function DashboardPage() {
  const { user } = useAuth();

  const [projects, setProjects] = useState<Project[]>([]);
  const [isLoadingProjects, setIsLoadingProjects] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Create project modal state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  // Delete confirmation modal state
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [confirmDeleteText, setConfirmDeleteText] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadProjects = useCallback(async () => {
    setIsLoadingProjects(true);
    setLoadError(null);

    try {
      const response = await apiClient.projects.list();
      setProjects(response.projects);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setLoadError(error.message);
      } else {
        setLoadError('Unable to load projects right now. Please try again.');
      }
    } finally {
      setIsLoadingProjects(false);
    }
  }, []);

  useEffect(() => {
    if (!user) {
      return;
    }
    void loadProjects();
  }, [user, loadProjects]);

  const filteredProjects = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) {
      return projects;
    }
    return projects.filter((project) => {
      const nameMatches = project.name.toLowerCase().includes(query);
      const descriptionMatches = (project.description ?? '').toLowerCase().includes(query);
      return nameMatches || descriptionMatches;
    });
  }, [projects, searchQuery]);

  const recentActivity = useMemo(() => {
    return [...projects]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 5);
  }, [projects]);

  function openCreateModal() {
    setNewName('');
    setNewDescription('');
    setCreateError(null);
    setIsCreateOpen(true);
  }

  function closeCreateModal() {
    if (isCreating) {
      return;
    }
    setIsCreateOpen(false);
  }

  async function handleCreateProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);

    const trimmedName = newName.trim();
    const trimmedDescription = newDescription.trim();

    if (trimmedName.length < 2) {
      setCreateError('Project name must be at least 2 characters long.');
      return;
    }

    if (trimmedName.length > 100) {
      setCreateError('Project name must be 100 characters or fewer.');
      return;
    }

    setIsCreating(true);
    try {
      const response = await apiClient.projects.create({
        name: trimmedName,
        description: trimmedDescription || undefined,
      });
      setProjects((prev) => [response.project, ...prev]);
      setIsCreateOpen(false);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setCreateError(error.message);
      } else {
        setCreateError('Unable to create project right now. Please try again.');
      }
    } finally {
      setIsCreating(false);
    }
  }

  function openDeleteModal(project: Project) {
    setProjectToDelete(project);
    setConfirmDeleteText('');
    setDeleteError(null);
  }

  function closeDeleteModal() {
    if (isDeleting) {
      return;
    }
    setProjectToDelete(null);
    setConfirmDeleteText('');
    setDeleteError(null);
  }

  async function handleDeleteProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!projectToDelete) {
      return;
    }

    if (confirmDeleteText !== projectToDelete.name) {
      setDeleteError('Entered project name does not match.');
      return;
    }

    setDeleteError(null);
    setIsDeleting(true);
    try {
      await apiClient.projects.remove(projectToDelete.id);
      setProjects((prev) => prev.filter((item) => item.id !== projectToDelete.id));
      setProjectToDelete(null);
      setConfirmDeleteText('');
    } catch (error) {
      if (error instanceof ApiClientError) {
        setDeleteError(error.message);
      } else {
        setDeleteError('Unable to delete project right now. Please try again.');
      }
    } finally {
      setIsDeleting(false);
    }
  }

  const countLabel = `${filteredProjects.length} ${
    filteredProjects.length === 1 ? 'project' : 'projects'
  }`;

  return (
    <AppShell
      breadcrumbs={[{ label: 'Workspace', href: '/dashboard' }, { label: 'Projects' }]}
      projects={projects}
    >
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Page Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--accent-oxide)]">
              PROJECT SWITCHBOARD
            </p>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-[28px]">
              Projects workspace
            </h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Find and manage API projects across your workspace.
            </p>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded bg-[var(--accent-oxide)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-oxide-hover)] sm:w-auto"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New project</span>
          </button>
        </div>

        {/* Workspace Grid: Main Table + Right Activity Panel */}
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
          <div className="min-w-0 space-y-4">
            {/* Search & Counter Row */}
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
                  placeholder="Search projects"
                  aria-label="Search projects"
                  className="w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] py-2 pr-3 pl-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
                />
              </div>

              <p className="shrink-0 font-mono text-xs text-[var(--text-secondary)] sm:pl-3">
                {countLabel}
              </p>
            </div>

            {/* Data States & Projects Table */}
            {isLoadingProjects ? (
              <StateBanner
                variant="loading"
                title="Loading projects"
                description="Fetching API projects registered in your workspace."
              />
            ) : loadError ? (
              <StateBanner
                variant="error"
                title="Could not load projects"
                description={loadError}
                actionLabel="Retry"
                onAction={() => {
                  void loadProjects();
                }}
              />
            ) : projects.length === 0 ? (
              <StateBanner
                variant="empty"
                title="No projects yet"
                description="No projects yet. Create a project to start registering APIs."
                actionLabel="+ New project"
                onAction={openCreateModal}
              />
            ) : filteredProjects.length === 0 ? (
              <StateBanner
                variant="empty"
                title="No matching projects"
                description={`No projects matched "${searchQuery.trim()}".`}
                actionLabel="Clear search"
                onAction={() => setSearchQuery('')}
              />
            ) : (
              <div className="overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)]">
                        <th className="px-4 py-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-[var(--text-secondary)]">
                          PROJECT
                        </th>
                        <th className="px-4 py-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-[var(--text-secondary)]">
                          UPDATED
                        </th>
                        <th className="px-4 py-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-[var(--text-secondary)]">
                          ACCESS
                        </th>
                        <th className="px-4 py-2.5 text-right font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-[var(--text-secondary)]">
                          ACTIONS
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-[var(--border-hairline)]">
                      {filteredProjects.map((project) => (
                        <tr
                          key={project.id}
                          className="transition-colors hover:bg-[var(--bg-canvas)]/70"
                        >
                          <td className="px-4 py-3.5 align-top">
                            <Link
                              href={`/dashboard/projects/${project.id}`}
                              className="text-sm font-semibold text-[var(--text-primary)] transition-colors hover:text-[var(--accent-oxide)]"
                            >
                              {project.name}
                            </Link>
                            {project.description ? (
                              <p className="mt-0.5 line-clamp-2 text-xs text-[var(--text-secondary)]">
                                {project.description}
                              </p>
                            ) : (
                              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                                No description provided
                              </p>
                            )}
                          </td>

                          <td className="px-4 py-3.5 align-middle font-mono text-xs whitespace-nowrap text-[var(--text-secondary)]">
                            {formatRelativeDate(project.updatedAt)}
                          </td>

                          <td className="px-4 py-3.5 align-middle whitespace-nowrap">
                            <Link
                              href={`/dashboard/projects/${project.id}`}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-oxide)] transition-colors hover:text-[var(--accent-oxide-hover)]"
                            >
                              <span>Open ↗</span>
                            </Link>
                          </td>

                          <td className="px-4 py-3.5 text-right align-middle">
                            <button
                              type="button"
                              onClick={() => openDeleteModal(project)}
                              aria-label={`Delete ${project.name}`}
                              title={`Delete ${project.name}`}
                              className="inline-flex items-center justify-center rounded border border-transparent p-1.5 text-[var(--text-secondary)] transition-colors hover:border-[var(--status-danger-border)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-text)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile swipe hint footer */}
                <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-4 py-2 font-mono text-[11px] text-[var(--text-muted)] md:hidden">
                  Swipe table for more columns →
                </div>
              </div>
            )}
          </div>

          {/* Right-hand Recent Activity Panel */}
          <aside
            aria-label="Recent activity"
            className="h-fit rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
          >
            <div className="border-b border-[var(--border-hairline)] px-4 py-3">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Recent activity
              </h2>
            </div>

            {recentActivity.length === 0 ? (
              <p className="px-4 py-5 text-xs leading-relaxed text-[var(--text-secondary)]">
                Project activity will appear here once you create or update a project.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-hairline)]">
                {recentActivity.map((project) => {
                  const isNewlyCreated = project.createdAt === project.updatedAt;
                  return (
                    <li key={project.id} className="px-4 py-3.5">
                      <p className="font-mono text-[10px] font-medium tracking-[0.08em] text-[var(--accent-oxide)]">
                        {formatActivityStamp(project.updatedAt)}
                      </p>
                      <Link
                        href={`/dashboard/projects/${project.id}`}
                        className="mt-1 block truncate text-sm font-semibold text-[var(--text-primary)] transition-colors hover:text-[var(--accent-oxide)]"
                      >
                        {project.name}
                      </Link>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        {isNewlyCreated
                          ? 'Project created in workspace.'
                          : 'Project details updated.'}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>
        </div>
      </div>

      {/* Create Project Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={closeCreateModal}
        title="Create a project"
        subtitle="Projects group APIs, specifications, and consumers."
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={closeCreateModal}
              disabled={isCreating}
              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-secondary)] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="create-project-form"
              disabled={isCreating}
              className="rounded bg-[var(--accent-oxide)] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[var(--accent-oxide-hover)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isCreating ? 'Creating...' : 'Create project'}
            </button>
          </>
        }
      >
        <form id="create-project-form" onSubmit={handleCreateProject} className="space-y-4">
          {createError && (
            <StateBanner
              variant="error"
              title="Could not create project"
              description={createError}
            />
          )}

          <div>
            <label
              htmlFor="new-project-name"
              className="block text-xs font-medium text-[var(--text-primary)]"
            >
              Project name
            </label>
            <input
              id="new-project-name"
              type="text"
              required
              autoFocus
              maxLength={100}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Commerce Platform"
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="new-project-description"
              className="block text-xs font-medium text-[var(--text-primary)]"
            >
              Description{' '}
              <span className="font-normal text-[var(--text-muted)]">(optional)</span>
            </label>
            <textarea
              id="new-project-description"
              rows={3}
              maxLength={500}
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Orders, payments and catalog services"
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
            />
          </div>
        </form>
      </Modal>

      {/* Delete Project Confirmation Modal */}
      <Modal
        isOpen={Boolean(projectToDelete)}
        onClose={closeDeleteModal}
        title={projectToDelete ? `Delete ${projectToDelete.name}?` : 'Delete project?'}
        subtitle="This action cannot be undone. To confirm, enter the project name."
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
              form="delete-project-form"
              disabled={
                isDeleting ||
                !projectToDelete ||
                confirmDeleteText !== projectToDelete.name
              }
              className="rounded bg-[var(--status-danger-text)] px-4 py-2 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {isDeleting ? 'Deleting...' : 'Delete project'}
            </button>
          </>
        }
      >
        <form id="delete-project-form" onSubmit={handleDeleteProject} className="space-y-4">
          {deleteError && (
            <StateBanner
              variant="error"
              title="Could not delete project"
              description={deleteError}
            />
          )}

          <div>
            <label
              htmlFor="confirm-delete-project-name"
              className="block text-xs font-medium text-[var(--text-primary)]"
            >
              Confirm project name
            </label>
            <input
              id="confirm-delete-project-name"
              type="text"
              autoFocus
              value={confirmDeleteText}
              onChange={(e) => setConfirmDeleteText(e.target.value)}
              placeholder={projectToDelete?.name ?? ''}
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--status-danger-text)] focus:outline-none"
            />
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
