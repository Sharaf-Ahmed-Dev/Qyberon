'use client';

import {
  Activity,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  GitCompareArrows,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { AppShell } from '@/components/AppShell';
import { Modal } from '@/components/ui/Modal';
import { StateBanner } from '@/components/ui/StateBanner';
import { HttpMethodPill, StatusBadge } from '@/components/ui/StatusBadge';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import type {
  ApiMonitor,
  ApiService,
  ApiVersion,
  CompatibilityRun,
  CompatibilitySuite,
  Consumer,
  DiffComparison,
  EnvironmentType,
  HttpMethod,
  MonitorCheckResult,
  Project,
  RequiredEndpointRule,
} from '@/lib/types';

type QualitySectionTab = 'all' | 'compatibility' | 'monitoring';

const HTTP_METHODS: ReadonlyArray<HttpMethod> = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
];

function formatTimestamp(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  const datePart = date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
  });
  const timePart = date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${datePart}, ${timePart}`;
}

/**
 * Compatibility & Monitoring screen
 * (/dashboard/projects/[projectId]/apis/[apiId]/quality).
 * Combines automated OpenAPI compatibility suites/runs with configured
 * environment health monitoring and live HTTP check execution.
 */
export default function ApiQualityPage() {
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
  const [consumers, setConsumers] = useState<Consumer[]>([]);

  const [suites, setSuites] = useState<CompatibilitySuite[]>([]);
  const [runsBySuiteId, setRunsBySuiteId] = useState<Record<string, CompatibilityRun[]>>(
    {}
  );
  const [monitors, setMonitors] = useState<ApiMonitor[]>([]);
  const [resultsByMonitorId, setResultsByMonitorId] = useState<
    Record<string, MonitorCheckResult[]>
  >({});

  const [activeTab, setActiveTab] = useState<QualitySectionTab>('all');
  const [expandedRunIds, setExpandedRunIds] = useState<Record<string, boolean>>({});

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Create Compatibility Suite modal state
  const [isCreateSuiteOpen, setIsCreateSuiteOpen] = useState(false);
  const [suiteName, setSuiteName] = useState('');
  const [suiteDescription, setSuiteDescription] = useState('');
  const [suiteConsumerId, setSuiteConsumerId] = useState('');
  const [failOnBreaking, setFailOnBreaking] = useState(true);
  const [failOnWarning, setFailOnWarning] = useState(false);
  const [requiredEndpoints, setRequiredEndpoints] = useState<RequiredEndpointRule[]>([]);
  const [draftMethod, setDraftMethod] = useState<HttpMethod>('GET');
  const [draftPath, setDraftPath] = useState('');
  const [draftStatusCode, setDraftStatusCode] = useState('200');
  const [suiteError, setSuiteError] = useState<string | null>(null);
  const [isCreatingSuite, setIsCreatingSuite] = useState(false);

  // Run Compatibility Suite modal state
  const [suiteToRun, setSuiteToRun] = useState<CompatibilitySuite | null>(null);
  const [runVersionId, setRunVersionId] = useState('');
  const [runComparisonId, setRunComparisonId] = useState('');
  const [runSuiteError, setRunSuiteError] = useState<string | null>(null);
  const [isRunningSuite, setIsRunningSuite] = useState(false);

  // Create Monitor modal state
  const [isCreateMonitorOpen, setIsCreateMonitorOpen] = useState(false);
  const [monitorName, setMonitorName] = useState('');
  const [monitorEnv, setMonitorEnv] = useState<EnvironmentType>('PROD');
  const [monitorMethod, setMonitorMethod] = useState<HttpMethod>('GET');
  const [monitorPath, setMonitorPath] = useState('/health');
  const [monitorExpectedCode, setMonitorExpectedCode] = useState('200');
  const [monitorTimeoutMs, setMonitorTimeoutMs] = useState('5000');
  const [monitorError, setMonitorError] = useState<string | null>(null);
  const [isCreatingMonitor, setIsCreatingMonitor] = useState(false);

  // Per-item mutation loading states
  const [checkingMonitorId, setCheckingMonitorId] = useState<string | null>(null);
  const [deletingSuiteId, setDeletingSuiteId] = useState<string | null>(null);
  const [deletingMonitorId, setDeletingMonitorId] = useState<string | null>(null);

  const loadQualityData = useCallback(async () => {
    if (!projectId || !apiId) {
      return;
    }

    setIsLoading(true);
    setLoadError(null);

    try {
      const [
        projectRes,
        apisRes,
        apiRes,
        versionsRes,
        comparisonsRes,
        consumersRes,
        suitesRes,
        monitorsRes,
      ] = await Promise.all([
        apiClient.projects.get(projectId),
        apiClient.apis.list(projectId),
        apiClient.apis.get(projectId, apiId),
        apiClient.versions.list(projectId, apiId),
        apiClient.changes.list(projectId, apiId),
        apiClient.consumers.list(projectId),
        apiClient.compatibility.listSuites(projectId, apiId),
        apiClient.monitoring.listMonitors(projectId, apiId),
      ]);

      setProject(projectRes.project);
      setProjectApis(apisRes.apis);
      setApi(apiRes.api);
      setVersions(versionsRes.versions);
      setComparisons(comparisonsRes.comparisons);
      setConsumers(consumersRes.consumers);
      setSuites(suitesRes.suites);
      setMonitors(monitorsRes.monitors);

      const [runResults, monitorCheckResults] = await Promise.all([
        Promise.allSettled(
          suitesRes.suites.map((suite) =>
            apiClient.compatibility.listRuns(projectId, apiId, suite.id)
          )
        ),
        Promise.allSettled(
          monitorsRes.monitors.map((monitor) =>
            apiClient.monitoring.listResults(projectId, apiId, monitor.id)
          )
        ),
      ]);

      const nextRunsMap: Record<string, CompatibilityRun[]> = {};
      suitesRes.suites.forEach((suite, index) => {
        const res = runResults[index];
        nextRunsMap[suite.id] = res && res.status === 'fulfilled' ? res.value.runs : [];
      });
      setRunsBySuiteId(nextRunsMap);

      const nextMonitorResultsMap: Record<string, MonitorCheckResult[]> = {};
      monitorsRes.monitors.forEach((monitor, index) => {
        const res = monitorCheckResults[index];
        nextMonitorResultsMap[monitor.id] =
          res && res.status === 'fulfilled' ? res.value.results : [];
      });
      setResultsByMonitorId(nextMonitorResultsMap);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setLoadError(error.message);
      } else {
        setLoadError('Unable to load compatibility and monitoring data right now.');
      }
    } finally {
      setIsLoading(false);
    }
  }, [projectId, apiId]);

  useEffect(() => {
    if (!user || !projectId || !apiId) {
      return;
    }
    void loadQualityData();
  }, [user, projectId, apiId, loadQualityData]);

  const versionsById = useMemo(() => {
    const map: Record<string, ApiVersion> = {};
    for (const v of versions) {
      map[v.id] = v;
    }
    return map;
  }, [versions]);

  const suitesById = useMemo(() => {
    const map: Record<string, CompatibilitySuite> = {};
    for (const s of suites) {
      map[s.id] = s;
    }
    return map;
  }, [suites]);

  const monitorsById = useMemo(() => {
    const map: Record<string, ApiMonitor> = {};
    for (const m of monitors) {
      map[m.id] = m;
    }
    return map;
  }, [monitors]);

  const allRunsSorted = useMemo(() => {
    return Object.values(runsBySuiteId)
      .flat()
      .sort(
        (a, b) => new Date(b.executedAt).getTime() - new Date(a.executedAt).getTime()
      );
  }, [runsBySuiteId]);

  const allMonitorResultsSorted = useMemo(() => {
    return Object.values(resultsByMonitorId)
      .flat()
      .sort(
        (a, b) => new Date(b.checkedAt).getTime() - new Date(a.checkedAt).getTime()
      );
  }, [resultsByMonitorId]);

  const configuredEnvironments = useMemo(
    () => api?.environments ?? [],
    [api?.environments]
  );

  const upMonitorsCount = useMemo(() => {
    return monitors.filter((monitor) => {
      const latest = resultsByMonitorId[monitor.id]?.[0];
      return latest?.status === 'UP';
    }).length;
  }, [monitors, resultsByMonitorId]);

  const latestSuiteRun = allRunsSorted[0] ?? null;

  function openCreateSuiteModal() {
    setSuiteName('');
    setSuiteDescription('');
    setSuiteConsumerId('');
    setFailOnBreaking(true);
    setFailOnWarning(false);
    setRequiredEndpoints([]);
    setDraftMethod('GET');
    setDraftPath('');
    setDraftStatusCode('200');
    setSuiteError(null);
    setIsCreateSuiteOpen(true);
  }

  function handleAddRequiredEndpointRule() {
    setSuiteError(null);
    const trimmed = draftPath.trim();
    if (!trimmed.startsWith('/')) {
      setSuiteError('Required endpoint path must start with "/" (for example, /health).');
      return;
    }

    const parsedCode = Number(draftStatusCode.trim());
    const expectedStatusCodes =
      draftStatusCode.trim() && Number.isInteger(parsedCode) && parsedCode >= 100 && parsedCode <= 599
        ? [parsedCode]
        : undefined;

    setRequiredEndpoints((prev) => [
      ...prev,
      {
        httpMethod: draftMethod,
        endpointPath: trimmed,
        expectedStatusCodes,
      },
    ]);
    setDraftPath('');
  }

  async function handleCreateSuite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSuiteError(null);
    setActionSuccess(null);

    const trimmedName = suiteName.trim();
    if (trimmedName.length < 2) {
      setSuiteError('Suite name must be at least 2 characters long.');
      return;
    }

    setIsCreatingSuite(true);
    try {
      const response = await apiClient.compatibility.createSuite(projectId, apiId, {
        name: trimmedName,
        description: suiteDescription.trim() || undefined,
        consumerServiceId: suiteConsumerId || undefined,
        rules: {
          failOnBreaking,
          failOnWarning,
          requiredEndpoints,
        },
      });

      setSuites((prev) => [response.suite, ...prev]);
      setRunsBySuiteId((prev) => ({ ...prev, [response.suite.id]: [] }));
      setIsCreateSuiteOpen(false);
      setActionSuccess(`Created compatibility suite "${response.suite.name}".`);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setSuiteError(error.message);
      } else {
        setSuiteError('Unable to create compatibility suite right now.');
      }
    } finally {
      setIsCreatingSuite(false);
    }
  }

  function openRunSuiteModal(suite: CompatibilitySuite) {
    setSuiteToRun(suite);
    setRunVersionId(versions[0]?.id ?? '');
    setRunComparisonId(comparisons[0]?.id ?? '');
    setRunSuiteError(null);
  }

  async function handleRunSuite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!suiteToRun) {
      return;
    }

    setRunSuiteError(null);
    setActionSuccess(null);
    setActionError(null);

    if (!runVersionId) {
      setRunSuiteError('Select an OpenAPI specification version to evaluate.');
      return;
    }

    setIsRunningSuite(true);
    try {
      const response = await apiClient.compatibility.runCheck(
        projectId,
        apiId,
        suiteToRun.id,
        {
          apiVersionId: runVersionId,
          comparisonId: runComparisonId || undefined,
        }
      );

      setRunsBySuiteId((prev) => ({
        ...prev,
        [suiteToRun.id]: [response.run, ...(prev[suiteToRun.id] ?? [])],
      }));
      setExpandedRunIds((prev) => ({ ...prev, [response.run.id]: true }));
      setActionSuccess(
        `Compatibility suite "${suiteToRun.name}" finished with status ${response.run.status}.`
      );
      setSuiteToRun(null);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setRunSuiteError(error.message);
      } else {
        setRunSuiteError('Unable to execute compatibility check right now.');
      }
    } finally {
      setIsRunningSuite(false);
    }
  }

  async function handleDeleteSuite(suite: CompatibilitySuite) {
    setActionError(null);
    setActionSuccess(null);
    setDeletingSuiteId(suite.id);

    try {
      await apiClient.compatibility.deleteSuite(projectId, apiId, suite.id);
      setSuites((prev) => prev.filter((item) => item.id !== suite.id));
      setRunsBySuiteId((prev) => {
        const next = { ...prev };
        delete next[suite.id];
        return next;
      });
      setActionSuccess(`Deleted compatibility suite "${suite.name}".`);
    } catch (error) {
      setActionError(
        error instanceof ApiClientError
          ? error.message
          : 'Unable to delete compatibility suite right now.'
      );
    } finally {
      setDeletingSuiteId(null);
    }
  }

  function openCreateMonitorModal() {
    setMonitorName('');
    setMonitorEnv(configuredEnvironments[0]?.name ?? 'PROD');
    setMonitorMethod('GET');
    setMonitorPath('/health');
    setMonitorExpectedCode('200');
    setMonitorTimeoutMs('5000');
    setMonitorError(null);
    setIsCreateMonitorOpen(true);
  }

  async function handleCreateMonitor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMonitorError(null);
    setActionSuccess(null);

    const trimmedName = monitorName.trim();
    const trimmedPath = monitorPath.trim();
    const expectedCode = Number(monitorExpectedCode);
    const timeoutMs = Number(monitorTimeoutMs);

    if (trimmedName.length < 2) {
      setMonitorError('Monitor name must be at least 2 characters long.');
      return;
    }
    if (!trimmedPath.startsWith('/')) {
      setMonitorError('Endpoint path must start with "/" (for example, /health).');
      return;
    }
    if (!Number.isInteger(expectedCode) || expectedCode < 100 || expectedCode > 599) {
      setMonitorError('Expected HTTP status code must be between 100 and 599.');
      return;
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 500 || timeoutMs > 30000) {
      setMonitorError('Timeout must be between 500 ms and 30000 ms.');
      return;
    }

    setIsCreatingMonitor(true);
    try {
      const response = await apiClient.monitoring.createMonitor(projectId, apiId, {
        name: trimmedName,
        environment: monitorEnv,
        httpMethod: monitorMethod,
        endpointPath: trimmedPath,
        expectedStatusCode: expectedCode,
        timeoutMs,
      });

      setMonitors((prev) => [response.monitor, ...prev]);
      setResultsByMonitorId((prev) => ({ ...prev, [response.monitor.id]: [] }));
      setIsCreateMonitorOpen(false);
      setActionSuccess(`Created endpoint monitor "${response.monitor.name}".`);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setMonitorError(error.message);
      } else {
        setMonitorError('Unable to create endpoint monitor right now.');
      }
    } finally {
      setIsCreatingMonitor(false);
    }
  }

  async function handleRunMonitorCheck(monitor: ApiMonitor) {
    setActionError(null);
    setActionSuccess(null);
    setCheckingMonitorId(monitor.id);

    try {
      const response = await apiClient.monitoring.runCheck(
        projectId,
        apiId,
        monitor.id
      );

      setResultsByMonitorId((prev) => ({
        ...prev,
        [monitor.id]: [response.result, ...(prev[monitor.id] ?? [])],
      }));
      setActionSuccess(
        `Monitor "${monitor.name}" returned ${response.result.status} (${response.result.responseTimeMs} ms).`
      );
    } catch (error) {
      setActionError(
        error instanceof ApiClientError
          ? error.message
          : 'Unable to execute live endpoint check right now.'
      );
    } finally {
      setCheckingMonitorId(null);
    }
  }

  async function handleDeleteMonitor(monitor: ApiMonitor) {
    setActionError(null);
    setActionSuccess(null);
    setDeletingMonitorId(monitor.id);

    try {
      await apiClient.monitoring.deleteMonitor(projectId, apiId, monitor.id);
      setMonitors((prev) => prev.filter((item) => item.id !== monitor.id));
      setResultsByMonitorId((prev) => {
        const next = { ...prev };
        delete next[monitor.id];
        return next;
      });
      setActionSuccess(`Deleted monitor "${monitor.name}".`);
    } catch (error) {
      setActionError(
        error instanceof ApiClientError
          ? error.message
          : 'Unable to delete monitor right now.'
      );
    } finally {
      setDeletingMonitorId(null);
    }
  }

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
        { label: 'Compatibility & monitoring' },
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
            href={`/dashboard/projects/${projectId}/apis/${apiId}/changes`}
            className="inline-flex items-center gap-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-oxide)] hover:text-[var(--accent-oxide)]"
          >
            <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Diff &amp; impact</span>
          </Link>
        </div>

        {isLoading ? (
          <StateBanner
            variant="loading"
            title="Loading compatibility & monitoring"
            description="Fetching compatibility suites, execution history, configured environments, and endpoint monitors."
          />
        ) : loadError ? (
          <StateBanner
            variant="error"
            title="Could not load compatibility & monitoring"
            description={loadError}
            actionLabel="Retry"
            onAction={() => {
              void loadQualityData();
            }}
          />
        ) : api ? (
          <>
            {/* API Header */}
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="font-sans text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-[28px]">
                  Compatibility &amp; monitoring
                </h1>
                <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-2 py-0.5 font-mono text-xs text-[var(--text-primary)]">
                  {api.name} · {api.basePath}
                </span>
              </div>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                Enforce OpenAPI contract compatibility suites and run live health checks across configured environments.
              </p>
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

            {/* Overview Summary Metric Strip */}
            <section
              aria-label="Compatibility and monitoring summary"
              className="grid grid-cols-2 overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] sm:grid-cols-4"
            >
              <div className="border-r border-b border-[var(--border-hairline)] px-4 py-3.5 sm:border-b-0">
                <p className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
                  {suites.length}
                </p>
                <p className="mt-0.5 font-sans text-xs text-[var(--text-secondary)]">
                  Compatibility suites
                </p>
              </div>

              <div className="border-b border-[var(--border-hairline)] px-4 py-3.5 sm:border-r sm:border-b-0">
                <div className="flex min-h-[28px] items-center">
                  {latestSuiteRun ? (
                    <StatusBadge status={latestSuiteRun.status} />
                  ) : (
                    <span className="font-mono text-xs text-[var(--text-muted)]">
                      No runs yet
                    </span>
                  )}
                </div>
                <p className="mt-0.5 font-sans text-xs text-[var(--text-secondary)]">
                  Latest suite status ({allRunsSorted.length} runs)
                </p>
              </div>

              <div className="border-r border-[var(--border-hairline)] px-4 py-3.5">
                <p className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
                  {configuredEnvironments.length} / 3
                </p>
                <p className="mt-0.5 font-sans text-xs text-[var(--text-secondary)]">
                  Configured environments
                </p>
              </div>

              <div className="px-4 py-3.5">
                <p className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
                  {monitors.length}
                  {monitors.length > 0 && (
                    <span className="ml-2 font-mono text-xs font-normal text-[var(--text-secondary)]">
                      ({upMonitorsCount} up)
                    </span>
                  )}
                </p>
                <p className="mt-0.5 font-sans text-xs text-[var(--text-secondary)]">
                  Active monitors
                </p>
              </div>
            </section>

            {/* Section Switcher Tabs */}
            <div
              role="tablist"
              aria-label="Compatibility and monitoring sections"
              className="flex items-center gap-6 overflow-x-auto border-b border-[var(--border-hairline)]"
            >
              {(
                [
                  { id: 'all', label: 'All checks' },
                  { id: 'compatibility', label: 'Contract testing' },
                  { id: 'monitoring', label: 'Live monitoring' },
                ] as const
              ).map((tab) => {
                const isSelected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setActiveTab(tab.id)}
                    className={`shrink-0 border-b-2 pb-3 font-sans text-sm transition-colors ${
                      isSelected
                        ? 'border-[var(--accent-oxide)] font-semibold text-[var(--text-primary)]'
                        : 'border-transparent font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Section 1: Automated Compatibility Suites */}
            {(activeTab === 'all' || activeTab === 'compatibility') && (
              <section aria-label="Contract testing" className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="font-sans text-base font-semibold text-[var(--text-primary)]">
                      Contract testing
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      Evaluate OpenAPI versions and diff comparisons against breaking-change policies and required endpoint rules.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={openCreateSuiteModal}
                    className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded bg-[var(--accent-oxide)] px-3.5 py-2 font-sans text-xs font-medium text-white transition-colors hover:bg-[var(--accent-oxide-hover)] sm:w-auto"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>New suite</span>
                  </button>
                </div>

                {suites.length === 0 ? (
                  <StateBanner
                    variant="empty"
                    title="No compatibility suites yet"
                    description="Create a compatibility suite to check breaking-change policies and verify required endpoints against published API versions."
                    actionLabel="+ New suite"
                    onAction={openCreateSuiteModal}
                  />
                ) : (
                  <div className="space-y-4">
                    <div className="overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[680px] border-collapse text-left">
                          <thead>
                            <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)]">
                              <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                Suite
                              </th>
                              <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                Required
                              </th>
                              <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                Policy
                              </th>
                              <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                Latest
                              </th>
                              <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                Executed
                              </th>
                              <th className="px-4 py-2.5 text-right font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                Actions
                              </th>
                            </tr>
                          </thead>

                          <tbody className="divide-y divide-[var(--border-hairline)]">
                            {suites.map((suite) => {
                              const latestRun = runsBySuiteId[suite.id]?.[0];
                              const requiredCount =
                                suite.rulesJson.requiredEndpoints?.length ?? 0;

                              return (
                                <tr
                                  key={suite.id}
                                  className="transition-colors hover:bg-[var(--bg-canvas)]/70"
                                >
                                  <td className="px-4 py-3.5 align-top">
                                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                                      {suite.name}
                                    </p>
                                    {suite.description && (
                                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                                        {suite.description}
                                      </p>
                                    )}
                                  </td>

                                  <td className="px-4 py-3.5 align-middle font-mono text-xs text-[var(--text-primary)]">
                                    {requiredCount}{' '}
                                    {requiredCount === 1 ? 'endpoint' : 'endpoints'}
                                  </td>

                                  <td className="px-4 py-3.5 align-middle font-mono text-xs text-[var(--text-secondary)]">
                                    failOnBreaking: {String(suite.rulesJson.failOnBreaking)}
                                  </td>

                                  <td className="px-4 py-3.5 align-middle">
                                    {latestRun ? (
                                      <StatusBadge status={latestRun.status} />
                                    ) : (
                                      <span className="font-mono text-xs text-[var(--text-muted)]">
                                        Not run
                                      </span>
                                    )}
                                  </td>

                                  <td className="px-4 py-3.5 align-middle font-mono text-xs whitespace-nowrap text-[var(--text-secondary)]">
                                    {latestRun
                                      ? formatTimestamp(latestRun.executedAt)
                                      : '—'}
                                  </td>

                                  <td className="px-4 py-3.5 text-right align-middle whitespace-nowrap">
                                    <div className="inline-flex items-center gap-2">
                                      <button
                                        type="button"
                                        disabled={versions.length === 0}
                                        title={
                                          versions.length === 0
                                            ? 'Upload a specification version first'
                                            : `Run ${suite.name}`
                                        }
                                        onClick={() => openRunSuiteModal(suite)}
                                        className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 font-sans text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-oxide)] hover:text-[var(--accent-oxide)] disabled:cursor-not-allowed disabled:opacity-50"
                                      >
                                        <Play className="h-3 w-3" aria-hidden="true" />
                                        <span>Run suite</span>
                                      </button>

                                      <button
                                        type="button"
                                        disabled={deletingSuiteId === suite.id}
                                        onClick={() => {
                                          void handleDeleteSuite(suite);
                                        }}
                                        aria-label={`Delete ${suite.name}`}
                                        className="inline-flex items-center justify-center rounded border border-transparent p-1.5 text-[var(--text-secondary)] transition-colors hover:border-[var(--status-danger-border)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-text)] disabled:opacity-50"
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
                    </div>

                    {/* Execution History */}
                    {allRunsSorted.length > 0 && (
                      <div className="overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                        <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-4 py-2.5">
                          <h3 className="font-sans text-xs font-semibold text-[var(--text-secondary)]">
                            Suite execution history
                          </h3>
                        </div>

                        <div className="divide-y divide-[var(--border-hairline)]">
                          {allRunsSorted.slice(0, 10).map((run) => {
                            const suite = suitesById[run.suiteId];
                            const version = versionsById[run.apiVersionId];
                            const isExpanded = Boolean(expandedRunIds[run.id]);
                            const checks = run.resultsJson?.checks ?? [];

                            return (
                              <div key={run.id} className="px-4 py-3">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedRunIds((prev) => ({
                                        ...prev,
                                        [run.id]: !prev[run.id],
                                      }))
                                    }
                                    className="flex items-center gap-2 text-left"
                                  >
                                    {isExpanded ? (
                                      <ChevronDown
                                        className="h-3.5 w-3.5 text-[var(--text-secondary)]"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <ChevronRight
                                        className="h-3.5 w-3.5 text-[var(--text-secondary)]"
                                        aria-hidden="true"
                                      />
                                    )}
                                    <span className="text-sm font-medium text-[var(--text-primary)]">
                                      {suite?.name ?? 'Compatibility suite'}
                                    </span>
                                    {version && (
                                      <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-1.5 py-0.5 font-mono text-xs text-[var(--text-primary)]">
                                        {version.versionTag}
                                      </span>
                                    )}
                                  </button>

                                  <div className="flex flex-wrap items-center gap-3">
                                    <span className="font-mono text-xs text-[var(--text-secondary)]">
                                      {run.summaryJson.passedChecks}/
                                      {run.summaryJson.totalChecks} passed
                                    </span>
                                    <StatusBadge status={run.status} />
                                    <span className="font-mono text-xs text-[var(--text-muted)]">
                                      {formatTimestamp(run.executedAt)}
                                    </span>
                                  </div>
                                </div>

                                {isExpanded && checks.length > 0 && (
                                  <ul className="mt-3 space-y-1.5 border-t border-[var(--border-hairline)] pt-3">
                                    {checks.map((check, idx) => (
                                      <li
                                        key={`${run.id}-${idx}`}
                                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                                      >
                                        <div className="flex flex-wrap items-center gap-2">
                                          <StatusBadge
                                            status={check.passed ? 'PASS' : 'FAIL'}
                                          />
                                          {check.httpMethod && (
                                            <HttpMethodPill method={check.httpMethod} />
                                          )}
                                          {check.endpointPath && (
                                            <span className="font-mono text-[var(--text-primary)]">
                                              {check.endpointPath}
                                            </span>
                                          )}
                                          <span className="text-[var(--text-secondary)]">
                                            {check.message}
                                          </span>
                                        </div>

                                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                                          {check.ruleType}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* Section 2: Configured Environments & Live Endpoint Monitoring */}
            {(activeTab === 'all' || activeTab === 'monitoring') && (
              <section aria-label="Live endpoint monitoring" className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="font-sans text-base font-semibold text-[var(--text-primary)]">
                      Live endpoint monitoring
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      Check endpoint availability, HTTP status codes, and response latency across configured API environments.
                    </p>
                  </div>

                  {configuredEnvironments.length > 0 && (
                    <button
                      type="button"
                      onClick={openCreateMonitorModal}
                      className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded bg-[var(--accent-oxide)] px-3.5 py-2 font-sans text-xs font-medium text-white transition-colors hover:bg-[var(--accent-oxide-hover)] sm:w-auto"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>New monitor</span>
                    </button>
                  )}
                </div>

                {/* Configured Environments Strip */}
                {configuredEnvironments.length === 0 ? (
                  <StateBanner
                    variant="empty"
                    title="No environments configured yet"
                    description="Configure DEV, STAGING, or PROD base URLs on the API detail page before creating live endpoint monitors."
                    actionLabel="Configure environments"
                    onAction={() => {
                      router.push(`/dashboard/projects/${projectId}/apis/${apiId}`);
                    }}
                  />
                ) : (
                  <>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                      {(['DEV', 'STAGING', 'PROD'] as const).map((envType) => {
                        const configured = configuredEnvironments.find(
                          (item) => item.name === envType
                        );
                        return (
                          <div
                            key={envType}
                            className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                                {envType}
                              </span>
                              {configured ? (
                                <StatusBadge status="ACTIVE" />
                              ) : (
                                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                                  Not configured
                                </span>
                              )}
                            </div>
                            <p className="mt-1.5 truncate font-mono text-xs text-[var(--text-secondary)]">
                              {configured ? configured.baseUrl : '—'}
                            </p>
                          </div>
                        );
                      })}
                    </div>

                    {monitors.length === 0 ? (
                      <StateBanner
                        variant="empty"
                        title="No endpoint monitors configured yet"
                        description="Create a health monitor targeting one of your configured environments to run live availability and latency checks."
                        actionLabel="+ New monitor"
                        onAction={openCreateMonitorModal}
                      />
                    ) : (
                      <div className="space-y-4">
                        <div className="overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[740px] border-collapse text-left">
                              <thead>
                                <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)]">
                                  <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                    Monitor
                                  </th>
                                  <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                    Env
                                  </th>
                                  <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                    Method
                                  </th>
                                  <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                    Endpoint
                                  </th>
                                  <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                    Health
                                  </th>
                                  <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                    Latency
                                  </th>
                                  <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                    Last checked
                                  </th>
                                  <th className="px-4 py-2.5 text-right font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                    Actions
                                  </th>
                                </tr>
                              </thead>

                              <tbody className="divide-y divide-[var(--border-hairline)]">
                                {monitors.map((monitor) => {
                                  const latestResult =
                                    resultsByMonitorId[monitor.id]?.[0];
                                  const isChecking = checkingMonitorId === monitor.id;

                                  return (
                                    <tr
                                      key={monitor.id}
                                      className="transition-colors hover:bg-[var(--bg-canvas)]/70"
                                    >
                                      <td className="px-4 py-3.5 align-middle">
                                        <p className="text-sm font-semibold text-[var(--text-primary)]">
                                          {monitor.name}
                                        </p>
                                        <p className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                                          expects {monitor.expectedStatusCode}
                                        </p>
                                      </td>

                                      <td className="px-4 py-3.5 align-middle font-mono text-xs font-medium text-[var(--text-primary)]">
                                        {monitor.environment}
                                      </td>

                                      <td className="px-4 py-3.5 align-middle">
                                        <HttpMethodPill method={monitor.httpMethod} />
                                      </td>

                                      <td className="px-4 py-3.5 align-middle font-mono text-xs text-[var(--text-primary)]">
                                        {monitor.endpointPath}
                                      </td>

                                      <td className="px-4 py-3.5 align-middle">
                                        {latestResult ? (
                                          <StatusBadge status={latestResult.status} />
                                        ) : (
                                          <span className="font-mono text-xs text-[var(--text-muted)]">
                                            Not checked
                                          </span>
                                        )}
                                      </td>

                                      <td className="px-4 py-3.5 align-middle font-mono text-xs text-[var(--text-secondary)]">
                                        {latestResult
                                          ? `${latestResult.responseTimeMs} ms`
                                          : '—'}
                                      </td>

                                      <td className="px-4 py-3.5 align-middle font-mono text-xs whitespace-nowrap text-[var(--text-secondary)]">
                                        {latestResult
                                          ? formatTimestamp(latestResult.checkedAt)
                                          : '—'}
                                      </td>

                                      <td className="px-4 py-3.5 text-right align-middle whitespace-nowrap">
                                        <div className="inline-flex items-center gap-2">
                                          <button
                                            type="button"
                                            disabled={isChecking}
                                            onClick={() => {
                                              void handleRunMonitorCheck(monitor);
                                            }}
                                            className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 font-sans text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-oxide)] hover:text-[var(--accent-oxide)] disabled:opacity-50"
                                          >
                                            <Activity
                                              className="h-3 w-3"
                                              aria-hidden="true"
                                            />
                                            <span>
                                              {isChecking ? 'Checking...' : 'Run check'}
                                            </span>
                                          </button>

                                          <button
                                            type="button"
                                            disabled={deletingMonitorId === monitor.id}
                                            onClick={() => {
                                              void handleDeleteMonitor(monitor);
                                            }}
                                            aria-label={`Delete ${monitor.name}`}
                                            className="inline-flex items-center justify-center rounded border border-transparent p-1.5 text-[var(--text-secondary)] transition-colors hover:border-[var(--status-danger-border)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-text)] disabled:opacity-50"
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
                        </div>

                        {/* Recent Check Logs */}
                        {allMonitorResultsSorted.length > 0 && (
                          <div className="overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                            <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-4 py-2.5">
                              <h3 className="font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                Recent monitor checks
                              </h3>
                            </div>

                            <ul className="divide-y divide-[var(--border-hairline)]">
                              {allMonitorResultsSorted.slice(0, 8).map((result) => {
                                const monitor = monitorsById[result.targetId];
                                return (
                                  <li
                                    key={result.id}
                                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                                  >
                                    <div className="flex flex-wrap items-center gap-2.5">
                                      <StatusBadge status={result.status} />
                                      <span className="font-medium text-[var(--text-primary)]">
                                        {monitor?.name ?? 'Monitor'}
                                      </span>
                                      {monitor && (
                                        <span className="font-mono text-[var(--text-secondary)]">
                                          {monitor.environment} · {monitor.httpMethod}{' '}
                                          {monitor.endpointPath}
                                        </span>
                                      )}
                                      {result.errorMessage && (
                                        <span className="text-[var(--status-danger-text)]">
                                          {result.errorMessage}
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-3 font-mono text-[11px] text-[var(--text-secondary)]">
                                      <span>
                                        HTTP {result.httpStatusCode ?? '—'}
                                      </span>
                                      <span>{result.responseTimeMs} ms</span>
                                      <span className="text-[var(--text-muted)]">
                                        {formatTimestamp(result.checkedAt)}
                                      </span>
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </section>
            )}
          </>
        ) : null}
      </div>

      {/* Create Compatibility Suite Modal */}
      <Modal
        isOpen={isCreateSuiteOpen}
        onClose={() => {
          if (!isCreatingSuite) setIsCreateSuiteOpen(false);
        }}
        title="Create compatibility suite"
        subtitle="Define automated OpenAPI contract rules and breaking-change gates."
        size="md"
        footer={
          <>
            <button
              type="button"
              disabled={isCreatingSuite}
              onClick={() => setIsCreateSuiteOpen(false)}
              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 font-sans text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-secondary)] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="create-suite-form"
              disabled={isCreatingSuite}
              className="rounded bg-[var(--accent-oxide)] px-4 py-2 font-sans text-xs font-medium text-white hover:bg-[var(--accent-oxide-hover)] disabled:opacity-60"
            >
              {isCreatingSuite ? 'Creating...' : 'Create suite'}
            </button>
          </>
        }
      >
        <form id="create-suite-form" onSubmit={handleCreateSuite} className="space-y-4">
          {suiteError && (
            <StateBanner
              variant="error"
              title="Invalid compatibility suite"
              description={suiteError}
            />
          )}

          <div>
            <label
              htmlFor="suite-name"
              className="block font-sans text-xs font-medium text-[var(--text-primary)]"
            >
              Suite name
            </label>
            <input
              id="suite-name"
              type="text"
              required
              autoFocus
              maxLength={100}
              value={suiteName}
              onChange={(e) => setSuiteName(e.target.value)}
              placeholder="Orders contract suite"
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="suite-description"
              className="block font-sans text-xs font-medium text-[var(--text-primary)]"
            >
              Description{' '}
              <span className="font-normal text-[var(--text-muted)]">(optional)</span>
            </label>
            <input
              id="suite-description"
              type="text"
              maxLength={500}
              value={suiteDescription}
              onChange={(e) => setSuiteDescription(e.target.value)}
              placeholder="Ensure critical storefront endpoints remain backward-compatible"
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
            />
          </div>

          {consumers.length > 0 && (
            <div>
              <label
                htmlFor="suite-consumer"
                className="block font-sans text-xs font-medium text-[var(--text-primary)]"
              >
                Consumer scope{' '}
                <span className="font-normal text-[var(--text-muted)]">(optional)</span>
              </label>
              <select
                id="suite-consumer"
                value={suiteConsumerId}
                onChange={(e) => setSuiteConsumerId(e.target.value)}
                className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-oxide)] focus:outline-none"
              >
                <option value="">All API changes</option>
                {consumers.map((consumer) => (
                  <option key={consumer.id} value={consumer.id}>
                    {consumer.name} ({consumer.ownerTeam})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={failOnBreaking}
                onChange={(e) => setFailOnBreaking(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent-oxide)]"
              />
              <span>Fail suite when breaking changes are detected</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={failOnWarning}
                onChange={(e) => setFailOnWarning(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--accent-oxide)]"
              />
              <span>Fail suite when warning-level changes are detected</span>
            </label>
          </div>

          {/* Required Endpoints Builder */}
          <div className="space-y-2.5 border-t border-[var(--border-hairline)] pt-3">
            <p className="font-sans text-xs font-medium text-[var(--text-primary)]">
              Required endpoints{' '}
              <span className="font-normal text-[var(--text-muted)]">(optional)</span>
            </p>

            <div className="grid grid-cols-[95px_1fr_80px_auto] gap-2">
              <select
                aria-label="Required endpoint HTTP method"
                value={draftMethod}
                onChange={(e) => setDraftMethod(e.target.value as HttpMethod)}
                className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-1.5 font-mono text-xs text-[var(--text-primary)]"
              >
                {HTTP_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {method}
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={draftPath}
                onChange={(e) => setDraftPath(e.target.value)}
                placeholder="/v1/orders"
                className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />

              <input
                type="text"
                value={draftStatusCode}
                onChange={(e) => setDraftStatusCode(e.target.value)}
                placeholder="200"
                aria-label="Expected status code"
                className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)]"
              />

              <button
                type="button"
                onClick={handleAddRequiredEndpointRule}
                className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-3 py-1.5 font-sans text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-oxide)]"
              >
                Add
              </button>
            </div>

            {requiredEndpoints.length > 0 && (
              <ul className="space-y-1.5">
                {requiredEndpoints.map((rule, idx) => (
                  <li
                    key={`${rule.httpMethod}-${rule.endpointPath}-${idx}`}
                    className="flex items-center justify-between rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <HttpMethodPill method={rule.httpMethod} />
                      <span className="font-mono text-[var(--text-primary)]">
                        {rule.endpointPath}
                      </span>
                      {rule.expectedStatusCodes && (
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          ({rule.expectedStatusCodes.join(', ')})
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setRequiredEndpoints((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-xs text-[var(--status-danger-text)] hover:underline"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </form>
      </Modal>

      {/* Run Compatibility Suite Modal */}
      <Modal
        isOpen={Boolean(suiteToRun)}
        onClose={() => {
          if (!isRunningSuite) setSuiteToRun(null);
        }}
        title={suiteToRun ? `Run ${suiteToRun.name}` : 'Run suite'}
        subtitle="Select the OpenAPI specification version and optional diff comparison to evaluate."
        size="sm"
        footer={
          <>
            <button
              type="button"
              disabled={isRunningSuite}
              onClick={() => setSuiteToRun(null)}
              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 font-sans text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-secondary)] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="run-suite-form"
              disabled={isRunningSuite || !runVersionId}
              className="rounded bg-[var(--accent-oxide)] px-4 py-2 font-sans text-xs font-medium text-white hover:bg-[var(--accent-oxide-hover)] disabled:opacity-60"
            >
              {isRunningSuite ? 'Running...' : 'Run suite'}
            </button>
          </>
        }
      >
        <form id="run-suite-form" onSubmit={handleRunSuite} className="space-y-4">
          {runSuiteError && (
            <StateBanner
              variant="error"
              title="Compatibility run failed"
              description={runSuiteError}
            />
          )}

          <div>
            <label
              htmlFor="run-suite-version"
              className="block font-sans text-xs font-medium text-[var(--text-primary)]"
            >
              Specification version
            </label>
            <select
              id="run-suite-version"
              value={runVersionId}
              onChange={(e) => setRunVersionId(e.target.value)}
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
              htmlFor="run-suite-comparison"
              className="block font-sans text-xs font-medium text-[var(--text-primary)]"
            >
              Diff comparison{' '}
              <span className="font-normal text-[var(--text-muted)]">(optional)</span>
            </label>
            <select
              id="run-suite-comparison"
              value={runComparisonId}
              onChange={(e) => setRunComparisonId(e.target.value)}
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-oxide)] focus:outline-none"
            >
              <option value="">None (required endpoints only)</option>
              {comparisons.map((comparison) => {
                const baseTag =
                  versionsById[comparison.baseVersionId]?.versionTag ?? 'Base';
                const targetTag =
                  versionsById[comparison.targetVersionId]?.versionTag ?? 'Target';
                return (
                  <option key={comparison.id} value={comparison.id}>
                    {baseTag} → {targetTag} ({formatTimestamp(comparison.createdAt)})
                  </option>
                );
              })}
            </select>
          </div>
        </form>
      </Modal>

      {/* Create Endpoint Monitor Modal */}
      <Modal
        isOpen={isCreateMonitorOpen}
        onClose={() => {
          if (!isCreatingMonitor) setIsCreateMonitorOpen(false);
        }}
        title="Create endpoint monitor"
        subtitle="Check endpoint availability and response latency against a configured environment."
        size="sm"
        footer={
          <>
            <button
              type="button"
              disabled={isCreatingMonitor}
              onClick={() => setIsCreateMonitorOpen(false)}
              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 font-sans text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-secondary)] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="create-monitor-form"
              disabled={isCreatingMonitor}
              className="rounded bg-[var(--accent-oxide)] px-4 py-2 font-sans text-xs font-medium text-white hover:bg-[var(--accent-oxide-hover)] disabled:opacity-60"
            >
              {isCreatingMonitor ? 'Creating...' : 'Create monitor'}
            </button>
          </>
        }
      >
        <form id="create-monitor-form" onSubmit={handleCreateMonitor} className="space-y-4">
          {monitorError && (
            <StateBanner
              variant="error"
              title="Invalid monitor configuration"
              description={monitorError}
            />
          )}

          <div>
            <label
              htmlFor="monitor-name"
              className="block font-sans text-xs font-medium text-[var(--text-primary)]"
            >
              Monitor name
            </label>
            <input
              id="monitor-name"
              type="text"
              required
              autoFocus
              maxLength={100}
              value={monitorName}
              onChange={(e) => setMonitorName(e.target.value)}
              placeholder="Production health probe"
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="monitor-env"
                className="block font-sans text-xs font-medium text-[var(--text-primary)]"
              >
                Environment
              </label>
              <select
                id="monitor-env"
                value={monitorEnv}
                onChange={(e) => setMonitorEnv(e.target.value as EnvironmentType)}
                className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-oxide)] focus:outline-none"
              >
                {configuredEnvironments.map((env) => (
                  <option key={env.id} value={env.name}>
                    {env.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="monitor-method"
                className="block font-sans text-xs font-medium text-[var(--text-primary)]"
              >
                HTTP method
              </label>
              <select
                id="monitor-method"
                value={monitorMethod}
                onChange={(e) => setMonitorMethod(e.target.value as HttpMethod)}
                className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-oxide)] focus:outline-none"
              >
                {HTTP_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {method}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="monitor-path"
              className="block font-sans text-xs font-medium text-[var(--text-primary)]"
            >
              Endpoint path
            </label>
            <input
              id="monitor-path"
              type="text"
              required
              value={monitorPath}
              onChange={(e) => setMonitorPath(e.target.value)}
              placeholder="/health"
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="monitor-expected-code"
                className="block font-sans text-xs font-medium text-[var(--text-primary)]"
              >
                Expected status code
              </label>
              <input
                id="monitor-expected-code"
                type="number"
                min={100}
                max={599}
                value={monitorExpectedCode}
                onChange={(e) => setMonitorExpectedCode(e.target.value)}
                className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-oxide)] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="monitor-timeout"
                className="block font-sans text-xs font-medium text-[var(--text-primary)]"
              >
                Timeout (ms)
              </label>
              <input
                id="monitor-timeout"
                type="number"
                min={500}
                max={30000}
                value={monitorTimeoutMs}
                onChange={(e) => setMonitorTimeoutMs(e.target.value)}
                className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-oxide)] focus:outline-none"
              />
            </div>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
