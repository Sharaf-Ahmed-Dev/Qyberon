'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { StateBanner } from '@/components/ui/StateBanner';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import type { Project } from '@/lib/types';

/**
 * Temporary placeholder view for /dashboard/projects/[projectId] so project
 * navigation works cleanly until Chapter 13.4 adds the full API registry.
 */
export default function ProjectDetailPlaceholderPage() {
  const params = useParams<{ projectId: string }>();
  const projectId = typeof params?.projectId === 'string' ? params.projectId : '';
  const { user } = useAuth();

  const [project, setProject] = useState<Project | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadProject = useCallback(async () => {
    if (!projectId) {
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    try {
      const response = await apiClient.projects.get(projectId);
      setProject(response.project);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Unable to load project details right now.');
      }
    } finally {
      setIsLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (!user || !projectId) {
      return;
    }
    void loadProject();
  }, [user, projectId, loadProject]);

  return (
    <AppShell
      activeProjectId={projectId}
      breadcrumbs={[
        { label: 'Workspace', href: '/dashboard' },
        { label: 'Projects', href: '/dashboard' },
        { label: project?.name ?? 'Project overview' },
      ]}
    >
      <div className="mx-auto max-w-4xl space-y-6">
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
            title="Loading project"
            description="Fetching project metadata from your workspace."
          />
        ) : errorMessage ? (
          <StateBanner
            variant="error"
            title="Could not load project"
            description={errorMessage}
            actionLabel="Retry"
            onAction={() => {
              void loadProject();
            }}
          />
        ) : project ? (
          <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[var(--accent-oxide)]">
              PROJECT WORKSPACE
            </p>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              {project.name}
            </h1>
            <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
              {project.description || 'No project description provided.'}
            </p>

            <StateBanner
              variant="empty"
              title="API registry coming in Chapter 13.4"
              description="You can navigate back to the projects switchboard or continue once the API registry, OpenAPI upload, and environment views are added next."
              className="mt-6"
            />
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
