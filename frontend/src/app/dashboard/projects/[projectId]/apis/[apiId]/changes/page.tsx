'use client';

import {
  ArrowLeft,
  ArrowRight,
  Play,
  ShieldCheck,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { StateBanner } from '@/components/ui/StateBanner';
import { HttpMethodPill, StatusBadge } from '@/components/ui/StatusBadge';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import type {
  ApiService,
  ApiVersion,
  ConsumerImpact,
  DiffComparison,
  DiffComparisonReport,
  DiffFinding,
  FindingSeverity,
  Project,
  VersionComparisonPair,
} from '@/lib/types';

type SeverityFilter = 'ALL' | FindingSeverity;

/**
 * Formats an ISO timestamp into a readable engineering date/time string.
 */
function formatTimestamp(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  const datePart = date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const timePart = date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${datePart} · ${timePart}`;
}

/**
 * Diff & Impact Analysis screen
 * (/dashboard/projects/[projectId]/apis/[apiId]/changes).
 * Compares any two OpenAPI specification versions via oasdiff, filters
 * findings by severity, and displays impacted downstream consumers.
 */
export default function ApiChangesPage() {
  const params = useParams<{ projectId: string; apiId: string }>();
  const projectId = typeof params?.projectId === 'string' ? params.projectId : '';
  const apiId = typeof params?.apiId === 'string' ? params.apiId : '';
  const router = useRouter();
  const { user } = useAuth();

  const [project, setProject] = useState<Project | null>(null);
  const [projectApis, setProjectApis] = useState<ApiService[]>([]);
  const [api, setApi] = useState<ApiService | null>(null);
  const [versions, setVersions] = useState<ApiVersion[]>([]);
  const [comparisons, setComparisons] = useState<DiffComparison[]>([]);

  // Version selectors
  const [baseVersionId, setBaseVersionId] = useState('');
  const [targetVersionId, setTargetVersionId] = useState('');

  // Active comparison report, consumer impact, and paired endpoint metadata
  const [activeReport, setActiveReport] = useState<DiffComparisonReport | null>(null);
  const [impact, setImpact] = useState<ConsumerImpact | null>(null);
  const [versionPair, setVersionPair] = useState<VersionComparisonPair | null>(null);
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('ALL');

  // Loading & error states
  const [isLoadingPage, setIsLoadingPage] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [isRunningDiff, setIsRunningDiff] = useState(false);
  const [isLoadingComparison, setIsLoadingComparison] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);

  const versionsById = useMemo(() => {
    const map: Record<string, ApiVersion> = {};
    for (const version of versions) {
      map[version.id] = version;
    }
    return map;
  }, [versions]);

  const loadComparisonDetails = useCallback(
    async (comparisonId: string, baseId: string, targetId: string) => {
      setIsLoadingComparison(true);
      setDiffError(null);

      try {
        const [reportRes, impactResult, pairResult] = await Promise.all([
          apiClient.changes.get(projectId, apiId, comparisonId),
          apiClient.impact.get(projectId, apiId, comparisonId).catch(() => null),
          apiClient.versions
            .comparePair(projectId, apiId, baseId, targetId)
            .catch(() => null),
        ]);

        setActiveReport(reportRes);
        setImpact(impactResult);
        setVersionPair(pairResult);
        setSeverityFilter('ALL');
      } catch (error) {
        if (error instanceof ApiClientError) {
          setDiffError(error.message);
        } else {
          setDiffError('Unable to load comparison findings right now.');
        }
      } finally {
        setIsLoadingComparison(false);
      }
    },
    [projectId, apiId]
  );

  const loadPageData = useCallback(async () => {
    if (!projectId || !apiId) {
      return;
    }

    setIsLoadingPage(true);
    setPageError(null);

    try {
      const [projectRes, apisRes, apiRes, versionsRes, comparisonsRes] =
        await Promise.all([
          apiClient.projects.get(projectId),
          apiClient.apis.list(projectId),
          apiClient.apis.get(projectId, apiId),
          apiClient.versions.list(projectId, apiId),
          apiClient.changes.list(projectId, apiId),
        ]);

      setProject(projectRes.project);
      setProjectApis(apisRes.apis);
      setApi(apiRes.api);
      setVersions(versionsRes.versions);
      setComparisons(comparisonsRes.comparisons);

      if (versionsRes.versions.length >= 2) {
        const latestComparison = comparisonsRes.comparisons[0];
        if (latestComparison) {
          setBaseVersionId(latestComparison.baseVersionId);
          setTargetVersionId(latestComparison.targetVersionId);
          await loadComparisonDetails(
            latestComparison.id,
            latestComparison.baseVersionId,
            latestComparison.targetVersionId
          );
        } else {
          // Default to comparing previous version -> latest version.
          setTargetVersionId(versionsRes.versions[0].id);
          setBaseVersionId(versionsRes.versions[1].id);
        }
      } else if (versionsRes.versions.length === 1) {
        setTargetVersionId(versionsRes.versions[0].id);
        setBaseVersionId('');
      }
    } catch (error) {
      if (error instanceof ApiClientError) {
        setPageError(error.message);
      } else {
        setPageError('Unable to load diff workspace right now. Please try again.');
      }
    } finally {
      setIsLoadingPage(false);
    }
  }, [projectId, apiId, loadComparisonDetails]);

  useEffect(() => {
    if (!user || !projectId || !apiId) {
      return;
    }
    void loadPageData();
  }, [user, projectId, apiId, loadPageData]);

  async function handleRunDiff() {
    setDiffError(null);

    if (!baseVersionId || !targetVersionId) {
      setDiffError('Select both a From version and a To version to run a comparison.');
      return;
    }

    if (baseVersionId === targetVersionId) {
      setDiffError('From version and To version must be different.');
      return;
    }

    setIsRunningDiff(true);
    try {
      const report = await apiClient.changes.run(
        projectId,
        apiId,
        baseVersionId,
        targetVersionId
      );

      setActiveReport(report);
      setComparisons((prev) => [
        report.comparison,
        ...prev.filter((item) => item.id !== report.comparison.id),
      ]);
      setSeverityFilter('ALL');

      const [impactResult, pairResult] = await Promise.all([
        apiClient.impact.get(projectId, apiId, report.comparison.id).catch(() => null),
        apiClient.versions
          .comparePair(projectId, apiId, baseVersionId, targetVersionId)
          .catch(() => null),
      ]);

      setImpact(impactResult);
      setVersionPair(pairResult);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setDiffError(error.message);
      } else {
        setDiffError('Failed to execute OpenAPI comparison. Please try again.');
      }
    } finally {
      setIsRunningDiff(false);
    }
  }

  function handleSelectSavedComparison(comparisonId: string) {
    const selected = comparisons.find((item) => item.id === comparisonId);
    if (!selected) {
      return;
    }
    setBaseVersionId(selected.baseVersionId);
    setTargetVersionId(selected.targetVersionId);
    void loadComparisonDetails(
      selected.id,
      selected.baseVersionId,
      selected.targetVersionId
    );
  }

  const findings = useMemo(() => activeReport?.findings ?? [], [activeReport]);

  const counts = useMemo(() => {
    const summary = activeReport?.comparison.summaryJson;
    if (summary) {
      return {
        total: summary.totalChanges,
        breaking: summary.breakingCount,
        warning: summary.warningCount,
        info: summary.infoCount,
      };
    }

    return findings.reduce(
      (acc, finding) => {
        acc.total += 1;
        if (finding.severity === 'BREAKING') acc.breaking += 1;
        else if (finding.severity === 'WARNING') acc.warning += 1;
        else acc.info += 1;
        return acc;
      },
      { total: 0, breaking: 0, warning: 0, info: 0 }
    );
  }, [activeReport, findings]);

  const filteredFindings = useMemo(() => {
    if (severityFilter === 'ALL') {
      return findings;
    }
    return findings.filter((item) => item.severity === severityFilter);
  }, [findings, severityFilter]);

  const baseOperationIndex = useMemo(() => {
    const map = new Map<string, { operationId: string | null; summary: string | null }>();
    for (const op of versionPair?.baseVersion.metadata?.operations ?? []) {
      map.set(`${op.method.toUpperCase()} ${op.path}`, {
        operationId: op.operationId,
        summary: op.summary,
      });
    }
    return map;
  }, [versionPair]);

  const targetOperationIndex = useMemo(() => {
    const map = new Map<string, { operationId: string | null; summary: string | null }>();
    for (const op of versionPair?.targetVersion.metadata?.operations ?? []) {
      map.set(`${op.method.toUpperCase()} ${op.path}`, {
        operationId: op.operationId,
        summary: op.summary,
      });
    }
    return map;
  }, [versionPair]);

  const activeBaseTag = activeReport
    ? versionsById[activeReport.comparison.baseVersionId]?.versionTag ?? 'Base'
    : versionsById[baseVersionId]?.versionTag ?? 'Base';

  const activeTargetTag = activeReport
    ? versionsById[activeReport.comparison.targetVersionId]?.versionTag ?? 'Target'
    : versionsById[targetVersionId]?.versionTag ?? 'Target';

  const affectedConsumersCount = impact?.summary.affectedConsumersCount ?? 0;

  return (
    <AppShell
      activeProjectId={projectId}
      activeApiId={apiId}
      apis={projectApis}
      breadcrumbs={[
        { label: 'Workspace', href: '/dashboard' },
        { label: 'Projects', href: '/dashboard' },
        {
          label: project?.name ?? 'Project',
          href: `/dashboard/projects/${projectId}`,
        },
        {
          label: api?.name ?? 'API',
          href: `/dashboard/projects/${projectId}/apis/${apiId}`,
        },
        { label: 'Diff & impact' },
      ]}
    >
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href={`/dashboard/projects/${projectId}/apis/${apiId}`}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--accent-oxide)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to {api?.name ?? 'API detail'}</span>
          </Link>

          <Link
            href={`/dashboard/projects/${projectId}/apis/${apiId}/quality`}
            className="inline-flex items-center gap-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-oxide)] hover:text-[var(--accent-oxide)]"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Compatibility &amp; monitoring</span>
          </Link>
        </div>

        {isLoadingPage ? (
          <StateBanner
            variant="loading"
            title="Loading change analysis"
            description="Fetching API specification versions and past comparisons."
          />
        ) : pageError ? (
          <StateBanner
            variant="error"
            title="Could not load diff workspace"
            description={pageError}
            actionLabel="Retry"
            onAction={() => {
              void loadPageData();
            }}
          />
        ) : api ? (
          <>
            {/* API Header */}
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-[28px]">
                  {api.name}
                </h1>
                <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-2 py-0.5 font-mono text-xs text-[var(--text-primary)]">
                  {api.basePath}
                </span>
              </div>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                Compare OpenAPI specification versions, classify breaking changes, and inspect downstream consumer impact.
              </p>
            </div>

            {versions.length < 2 ? (
              <StateBanner
                variant="empty"
                title="At least two specification versions are required"
                description="Upload a second OpenAPI specification version on the API detail page to run diff comparisons and impact analysis."
                actionLabel="Upload specification"
                onAction={() => {
                  router.push(`/dashboard/projects/${projectId}/apis/${apiId}`);
                }}
              />
            ) : (
              <>
                {/* Version Comparison Controls */}
                <section
                  aria-label="Version comparison controls"
                  className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:p-5"
                >
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
                    <div>
                      <label
                        htmlFor="diff-base-version"
                        className="block font-sans text-xs font-medium text-[var(--text-primary)]"
                      >
                        From version (base)
                      </label>
                      <select
                        id="diff-base-version"
                        value={baseVersionId}
                        onChange={(e) => setBaseVersionId(e.target.value)}
                        className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-oxide)] focus:outline-none"
                      >
                        {versions.map((version) => (
                          <option key={version.id} value={version.id}>
                            {version.versionTag} ({version.specFormat})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="diff-target-version"
                        className="block font-sans text-xs font-medium text-[var(--text-primary)]"
                      >
                        To version (target)
                      </label>
                      <select
                        id="diff-target-version"
                        value={targetVersionId}
                        onChange={(e) => setTargetVersionId(e.target.value)}
                        className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-oxide)] focus:outline-none"
                      >
                        {versions.map((version) => (
                          <option key={version.id} value={version.id}>
                            {version.versionTag} ({version.specFormat})
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="button"
                      disabled={
                        isRunningDiff ||
                        !baseVersionId ||
                        !targetVersionId ||
                        baseVersionId === targetVersionId
                      }
                      onClick={() => {
                        void handleRunDiff();
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded bg-[var(--accent-oxide)] px-5 py-2 font-sans text-sm font-medium text-white transition-colors hover:bg-[var(--accent-oxide-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isRunningDiff ? 'Running diff...' : 'Run diff'}</span>
                    </button>
                  </div>

                  {baseVersionId && targetVersionId && baseVersionId === targetVersionId && (
                    <p className="mt-2.5 text-xs text-[var(--status-warning-text)]">
                      Select two different specification versions to compare.
                    </p>
                  )}

                  {comparisons.length > 0 && (
                    <div className="mt-4 flex flex-col gap-2 border-t border-[var(--border-hairline)] pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                      <span className="font-sans text-xs font-medium text-[var(--text-secondary)]">
                        Saved comparisons ({comparisons.length})
                      </span>

                      <select
                        aria-label="Load a previously saved comparison"
                        value={activeReport?.comparison.id ?? ''}
                        onChange={(e) => handleSelectSavedComparison(e.target.value)}
                        className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-oxide)] focus:outline-none"
                      >
                        {!activeReport && <option value="">Select past comparison</option>}
                        {comparisons.map((comparison) => {
                          const fromTag =
                            versionsById[comparison.baseVersionId]?.versionTag ?? 'Base';
                          const toTag =
                            versionsById[comparison.targetVersionId]?.versionTag ?? 'Target';
                          return (
                            <option key={comparison.id} value={comparison.id}>
                              {fromTag} → {toTag} ({formatTimestamp(comparison.createdAt)})
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}
                </section>

                {diffError && (
                  <StateBanner
                    variant="error"
                    title="Comparison failed"
                    description={diffError}
                  />
                )}

                {isRunningDiff || isLoadingComparison ? (
                  <StateBanner
                    variant="loading"
                    title={
                      isRunningDiff
                        ? 'Analyzing specification changes'
                        : 'Loading comparison report'
                    }
                    description="Running OpenAPI diff comparison and matching impacted consumer subscriptions."
                  />
                ) : activeReport ? (
                  <>
                    {/* Summary Metric Strip */}
                    <section
                      aria-label="Comparison summary metrics"
                      className="grid grid-cols-2 overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] sm:grid-cols-4"
                    >
                      <div className="border-r border-b border-[var(--border-hairline)] px-4 py-3.5 sm:border-b-0">
                        <p className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
                          {counts.total}
                        </p>
                        <p className="mt-0.5 font-sans text-xs text-[var(--text-secondary)]">
                          Total changes
                        </p>
                      </div>

                      <div className="border-b border-[var(--border-hairline)] px-4 py-3.5 sm:border-r sm:border-b-0">
                        <p
                          className={`text-xl font-bold tracking-tight ${counts.breaking > 0
                            ? 'text-[var(--status-danger-text)]'
                            : 'text-[var(--text-primary)]'
                            }`}
                        >
                          {counts.breaking}
                        </p>
                        <p className="mt-0.5 font-sans text-xs text-[var(--text-secondary)]">
                          Breaking changes
                        </p>
                      </div>

                      <div className="border-r border-[var(--border-hairline)] px-4 py-3.5">
                        <p
                          className={`text-xl font-bold tracking-tight ${counts.warning > 0
                            ? 'text-[var(--status-warning-text)]'
                            : 'text-[var(--text-primary)]'
                            }`}
                        >
                          {counts.warning}
                        </p>
                        <p className="mt-0.5 font-sans text-xs text-[var(--text-secondary)]">
                          Warnings
                        </p>
                      </div>

                      <div className="px-4 py-3.5">
                        <p
                          className={`text-xl font-bold tracking-tight ${affectedConsumersCount > 0
                            ? 'text-[var(--accent-oxide)]'
                            : 'text-[var(--text-primary)]'
                            }`}
                        >
                          {affectedConsumersCount}
                        </p>
                        <p className="mt-0.5 font-sans text-xs text-[var(--text-secondary)]">
                          Impacted consumers
                        </p>
                      </div>
                    </section>

                    {/* Detected Changes Section */}
                    <section aria-label="Detected API changes" className="space-y-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="font-sans text-base font-semibold text-[var(--text-primary)]">
                              Detected changes
                            </h2>
                            <span className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-xs text-[var(--text-secondary)]">
                              <span>{activeBaseTag}</span>
                              <ArrowRight className="h-3 w-3" aria-hidden="true" />
                              <span>{activeTargetTag}</span>
                            </span>
                          </div>
                          <p className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                            Compared {formatTimestamp(activeReport.comparison.createdAt)}
                          </p>
                        </div>

                        {/* Severity Filter Pills */}
                        <div
                          role="group"
                          aria-label="Filter changes by severity"
                          className="flex flex-wrap items-center gap-1.5"
                        >
                          {(
                            [
                              { id: 'ALL', label: `All (${counts.total})` },
                              { id: 'BREAKING', label: `Breaking (${counts.breaking})` },
                              { id: 'WARNING', label: `Warning (${counts.warning})` },
                              { id: 'INFO', label: `Safe (${counts.info})` },
                            ] as const
                          ).map((pill) => {
                            const isSelected = severityFilter === pill.id;
                            return (
                              <button
                                key={pill.id}
                                type="button"
                                onClick={() => setSeverityFilter(pill.id)}
                                className={`rounded border px-3 py-1.5 font-sans text-xs font-medium transition-colors ${isSelected
                                  ? 'border-[var(--accent-oxide)] bg-[var(--accent-oxide)] text-white'
                                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                                  }`}
                              >
                                {pill.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {counts.total === 0 ? (
                        <StateBanner
                          variant="success"
                          title="No contract differences detected"
                          description={`${activeBaseTag} and ${activeTargetTag} have identical OpenAPI endpoint contracts.`}
                        />
                      ) : filteredFindings.length === 0 ? (
                        <StateBanner
                          variant="empty"
                          title="No findings match this filter"
                          description="Switch back to All to view all detected changes."
                          actionLabel="Show all changes"
                          onAction={() => setSeverityFilter('ALL')}
                        />
                      ) : (
                        <div className="divide-y divide-[var(--border-hairline)] overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                          {filteredFindings.map((finding: DiffFinding) => {
                            const key = `${finding.httpMethod.toUpperCase()} ${finding.endpointPath}`;
                            const beforeOp = baseOperationIndex.get(key);
                            const afterOp = targetOperationIndex.get(key);

                            return (
                              <article key={finding.id} className="p-4 sm:p-5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2.5">
                                    <HttpMethodPill method={finding.httpMethod} />
                                    <span className="font-mono text-xs font-medium text-[var(--text-primary)] sm:text-sm">
                                      {finding.endpointPath}
                                    </span>
                                  </div>

                                  <StatusBadge status={finding.severity} />
                                </div>

                                <p className="mt-2.5 font-sans text-sm text-[var(--text-primary)]">
                                  {finding.description}
                                </p>

                                {/* Technical before/after & oasdiff rule block in IBM Plex Mono */}
                                <div className="mt-3 rounded border border-[#2F3137] bg-[var(--code-bg)] px-3.5 py-2.5 font-mono text-xs text-[var(--code-text)]">
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                                    <span>rule: {finding.changeType}</span>
                                    <span>
                                      {activeBaseTag} → {activeTargetTag}
                                    </span>
                                  </div>

                                  {versionPair && finding.httpMethod.toUpperCase() !== 'ALL' && finding.endpointPath !== '/' && (
                                    <div className="mt-2 space-y-1 border-t border-[#2F3137] pt-2 text-[11px]">
                                      <div className="flex flex-wrap gap-2 text-[#E88B84]">
                                        <span className="select-none">-</span>
                                        <span>
                                          {activeBaseTag}:{' '}
                                          {beforeOp
                                            ? `defined${beforeOp.operationId
                                              ? ` (operationId: ${beforeOp.operationId})`
                                              : ''
                                            }`
                                            : 'endpoint absent'}
                                        </span>
                                      </div>
                                      <div className="flex flex-wrap gap-2 text-[#88C299]">
                                        <span className="select-none">+</span>
                                        <span>
                                          {activeTargetTag}:{' '}
                                          {afterOp
                                            ? `defined${afterOp.operationId
                                              ? ` (operationId: ${afterOp.operationId})`
                                              : ''
                                            }`
                                            : 'endpoint absent'}
                                        </span>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      )}
                    </section>

                    {/* Consumer Blast Radius Section */}
                    <section aria-label="Impacted consumers" className="space-y-4">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <h2 className="font-sans text-base font-semibold text-[var(--text-primary)]">
                            Impacted consumers
                          </h2>
                          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                            Downstream services subscribed to endpoints modified in this comparison.
                          </p>
                        </div>

                        <Link
                          href={`/dashboard/projects/${projectId}/consumers`}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-oxide)] transition-colors hover:text-[var(--accent-oxide-hover)]"
                        >
                          <Users className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Manage consumers ↗</span>
                        </Link>
                      </div>

                      {impact && impact.unmappedBreakingFindings.length > 0 && (
                        <StateBanner
                          variant="confirmation"
                          title={`${impact.unmappedBreakingFindings.length} breaking ${impact.unmappedBreakingFindings.length === 1
                            ? 'change has'
                            : 'changes have'
                            } no mapped consumer subscriptions`}
                          description="Register consumer endpoint dependencies to ensure blast-radius reports track every breaking route."
                        />
                      )}

                      {!impact || impact.impactedConsumers.length === 0 ? (
                        <StateBanner
                          variant="empty"
                          title="No impacted consumers"
                          description="No registered consumer subscriptions matched the changed endpoints in this comparison."
                          actionLabel="Manage consumers"
                          onAction={() => {
                            router.push(`/dashboard/projects/${projectId}/consumers`);
                          }}
                        />
                      ) : (
                        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                          {impact.impactedConsumers.map((consumer) => (
                            <div
                              key={consumer.consumerId}
                              className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4"
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <h3 className="truncate font-sans text-sm font-semibold text-[var(--text-primary)]">
                                    {consumer.name}
                                  </h3>
                                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                                    {consumer.ownerTeam} · {consumer.contactEmail}
                                  </p>
                                </div>

                                <StatusBadge status={consumer.highestSeverity} />
                              </div>

                              <div className="mt-3 flex flex-wrap gap-3 font-mono text-[11px] text-[var(--text-secondary)]">
                                <span>{consumer.breakingCount} breaking</span>
                                <span>·</span>
                                <span>{consumer.warningCount} warning</span>
                                <span>·</span>
                                <span>{consumer.infoCount} info</span>
                              </div>

                              <div className="mt-3 space-y-2 border-t border-[var(--border-hairline)] pt-3">
                                {consumer.affectedDependencies.map((dep) => (
                                  <div
                                    key={dep.dependencyId}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2"
                                  >
                                    <div className="flex min-w-0 items-center gap-2">
                                      <HttpMethodPill method={dep.httpMethod} />
                                      <span className="truncate font-mono text-xs text-[var(--text-primary)]">
                                        {dep.endpointPath}
                                      </span>
                                    </div>

                                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                                      {dep.findings.length}{' '}
                                      {dep.findings.length === 1 ? 'finding' : 'findings'}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  </>
                ) : (
                  <StateBanner
                    variant="empty"
                    title="Ready to compare versions"
                    description='Choose a From version and To version above, then click "Run diff" to detect contract changes and consumer impact.'
                    actionLabel="Run diff"
                    onAction={() => {
                      void handleRunDiff();
                    }}
                  />
                )}
              </>
            )}
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
