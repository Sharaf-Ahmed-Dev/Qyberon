'use client';

import {
  ArrowLeft,
  Check,
  Copy,
  FileUp,
  GitCompareArrows,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { AppShell } from '@/components/AppShell';
import { StateBanner } from '@/components/ui/StateBanner';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import type {
  ApiService,
  ApiVersion,
  EnvironmentType,
  Project,
  SpecFormat,
} from '@/lib/types';

type ApiDetailTab = 'versions' | 'environments' | 'upload';

const ENVIRONMENT_DEFINITIONS: ReadonlyArray<{
  type: EnvironmentType;
  label: string;
  placeholder: string;
}> = [
    {
      type: 'DEV',
      label: 'Development',
      placeholder: 'https://dev-api.example.com',
    },
    {
      type: 'STAGING',
      label: 'Staging',
      placeholder: 'https://staging-api.example.com',
    },
    {
      type: 'PROD',
      label: 'Production',
      placeholder: 'https://api.example.com',
    },
  ];

const VERSION_TAG_PATTERN = /^[a-zA-Z0-9._-]+$/;

/**
 * Formats an ISO timestamp into a readable date and 24-hour time string.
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

function isValidHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * API Detail workspace screen (/dashboard/projects/[projectId]/apis/[apiId])
 * providing specification version history with a dark code viewer,
 * environment base URL management, and OpenAPI YAML/JSON upload.
 */
export default function ApiDetailPage() {
  const params = useParams<{ projectId: string; apiId: string }>();
  const projectId = typeof params?.projectId === 'string' ? params.projectId : '';
  const apiId = typeof params?.apiId === 'string' ? params.apiId : '';
  const { user } = useAuth();

  const [project, setProject] = useState<Project | null>(null);
  const [projectApis, setProjectApis] = useState<ApiService[]>([]);
  const [api, setApi] = useState<ApiService | null>(null);
  const [versions, setVersions] = useState<ApiVersion[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [fullVersionsById, setFullVersionsById] = useState<Record<string, ApiVersion>>({});

  const [activeTab, setActiveTab] = useState<ApiDetailTab>('versions');
  const [isLoadingPage, setIsLoadingPage] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);

  // Selected version full-content loading & copy state
  const [isLoadingVersionDetail, setIsLoadingVersionDetail] = useState(false);
  const [versionDetailError, setVersionDetailError] = useState<string | null>(null);
  const [copiedSpec, setCopiedSpec] = useState(false);
  const [uploadSuccessBanner, setUploadSuccessBanner] = useState<string | null>(null);

  // Environments tab state
  const [envUrlDrafts, setEnvUrlDrafts] = useState<Record<EnvironmentType, string>>({
    DEV: '',
    STAGING: '',
    PROD: '',
  });
  const [savingEnv, setSavingEnv] = useState<EnvironmentType | null>(null);
  const [removingEnv, setRemovingEnv] = useState<EnvironmentType | null>(null);
  const [envFeedback, setEnvFeedback] = useState<{
    variant: 'success' | 'error';
    title: string;
    description: string;
  } | null>(null);

  // Upload specification tab state
  const [versionTag, setVersionTag] = useState('');
  const [specFormat, setSpecFormat] = useState<SpecFormat>('YAML');
  const [rawSpecContent, setRawSpecContent] = useState('');
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const syncEnvDraftsFromApi = useCallback((service: ApiService) => {
    const envs = service.environments ?? [];
    setEnvUrlDrafts({
      DEV: envs.find((item) => item.name === 'DEV')?.baseUrl ?? '',
      STAGING: envs.find((item) => item.name === 'STAGING')?.baseUrl ?? '',
      PROD: envs.find((item) => item.name === 'PROD')?.baseUrl ?? '',
    });
  }, []);

  const loadApiWorkspace = useCallback(async () => {
    if (!projectId || !apiId) {
      return;
    }

    setIsLoadingPage(true);
    setPageError(null);

    try {
      const [projectRes, apisRes, apiRes, versionsRes] = await Promise.all([
        apiClient.projects.get(projectId),
        apiClient.apis.list(projectId),
        apiClient.apis.get(projectId, apiId),
        apiClient.versions.list(projectId, apiId),
      ]);

      setProject(projectRes.project);
      setProjectApis(apisRes.apis);
      setApi(apiRes.api);
      syncEnvDraftsFromApi(apiRes.api);
      setVersions(versionsRes.versions);

      if (versionsRes.versions.length > 0) {
        setSelectedVersionId((current) =>
          current && versionsRes.versions.some((v) => v.id === current)
            ? current
            : versionsRes.versions[0].id
        );
      } else {
        setSelectedVersionId(null);
      }
    } catch (error) {
      if (error instanceof ApiClientError) {
        setPageError(error.message);
      } else {
        setPageError('Unable to load API details right now. Please try again.');
      }
    } finally {
      setIsLoadingPage(false);
    }
  }, [projectId, apiId, syncEnvDraftsFromApi]);

  useEffect(() => {
    if (!user || !projectId || !apiId) {
      return;
    }
    void loadApiWorkspace();
  }, [user, projectId, apiId, loadApiWorkspace]);

  const loadSingleVersionDetail = useCallback(
    async (versionId: string) => {
      if (!projectId || !apiId || !versionId) {
        return;
      }

      setIsLoadingVersionDetail(true);
      setVersionDetailError(null);
      try {
        const response = await apiClient.versions.get(projectId, apiId, versionId);
        setFullVersionsById((prev) => ({
          ...prev,
          [versionId]: response.version,
        }));
      } catch (error) {
        if (error instanceof ApiClientError) {
          setVersionDetailError(error.message);
        } else {
          setVersionDetailError('Unable to load specification content right now.');
        }
      } finally {
        setIsLoadingVersionDetail(false);
      }
    },
    [projectId, apiId]
  );

  // Fetch full rawSpecContent when selecting a version that is not yet cached.
  useEffect(() => {
    if (!user || !selectedVersionId) {
      return;
    }
    if (fullVersionsById[selectedVersionId]?.rawSpecContent !== undefined) {
      return;
    }
    void loadSingleVersionDetail(selectedVersionId);
  }, [user, selectedVersionId, fullVersionsById, loadSingleVersionDetail]);

  const selectedVersionSummary = useMemo(
    () => versions.find((item) => item.id === selectedVersionId) ?? null,
    [versions, selectedVersionId]
  );

  const selectedFullVersion = selectedVersionId
    ? fullVersionsById[selectedVersionId] ?? selectedVersionSummary
    : null;

  const specLines = useMemo(() => {
    const content = selectedFullVersion?.rawSpecContent;
    if (typeof content !== 'string') {
      return [];
    }
    return content.split(/\r?\n/);
  }, [selectedFullVersion?.rawSpecContent]);

  async function handleCopySpecification() {
    const content = selectedFullVersion?.rawSpecContent;
    if (!content) {
      return;
    }
    try {
      await navigator.clipboard.writeText(content);
      setCopiedSpec(true);
      setTimeout(() => setCopiedSpec(false), 2000);
    } catch {
      // Clipboard write may be unavailable in restricted contexts; fail quietly.
    }
  }

  async function handleSaveEnvironment(envType: EnvironmentType) {
    setEnvFeedback(null);
    const trimmedUrl = envUrlDrafts[envType].trim();

    if (!isValidHttpUrl(trimmedUrl)) {
      setEnvFeedback({
        variant: 'error',
        title: `Invalid ${envType} URL`,
        description: 'Enter a valid http:// or https:// base URL before saving.',
      });
      return;
    }

    setSavingEnv(envType);
    try {
      const response = await apiClient.apis.upsertEnvironment(
        projectId,
        apiId,
        envType,
        trimmedUrl
      );

      setApi((prev) => {
        if (!prev) {
          return prev;
        }
        const existing = prev.environments ?? [];
        const withoutTarget = existing.filter((item) => item.name !== envType);
        const updated: ApiService = {
          ...prev,
          environments: [...withoutTarget, response.environment],
        };
        return updated;
      });

      setEnvUrlDrafts((prev) => ({
        ...prev,
        [envType]: response.environment.baseUrl,
      }));

      setEnvFeedback({
        variant: 'success',
        title: `${envType} environment saved`,
        description: `Base URL updated to ${response.environment.baseUrl}.`,
      });
    } catch (error) {
      setEnvFeedback({
        variant: 'error',
        title: `Could not save ${envType} environment`,
        description:
          error instanceof ApiClientError
            ? error.message
            : 'Unable to update environment URL right now.',
      });
    } finally {
      setSavingEnv(null);
    }
  }

  async function handleRemoveEnvironment(envType: EnvironmentType) {
    setEnvFeedback(null);
    setRemovingEnv(envType);
    try {
      await apiClient.apis.removeEnvironment(projectId, apiId, envType);
      setApi((prev) => {
        if (!prev) {
          return prev;
        }
        return {
          ...prev,
          environments: (prev.environments ?? []).filter((item) => item.name !== envType),
        };
      });
      setEnvUrlDrafts((prev) => ({ ...prev, [envType]: '' }));
      setEnvFeedback({
        variant: 'success',
        title: `${envType} environment removed`,
        description: `Cleared the configured ${envType} base URL for this API.`,
      });
    } catch (error) {
      setEnvFeedback({
        variant: 'error',
        title: `Could not remove ${envType} environment`,
        description:
          error instanceof ApiClientError
            ? error.message
            : 'Unable to remove environment URL right now.',
      });
    } finally {
      setRemovingEnv(null);
    }
  }

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    setUploadError(null);
    const text = await file.text();
    setRawSpecContent(text);
    setSelectedFileName(file.name);

    const lower = file.name.toLowerCase();
    if (lower.endsWith('.json')) {
      setSpecFormat('JSON');
    } else if (lower.endsWith('.yaml') || lower.endsWith('.yml')) {
      setSpecFormat('YAML');
    }
  }

  async function handleUploadSpecification(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setUploadError(null);
    setUploadSuccessBanner(null);

    const trimmedTag = versionTag.trim();
    if (!trimmedTag || trimmedTag.length > 50 || !VERSION_TAG_PATTERN.test(trimmedTag)) {
      setUploadError(
        'Version tag must be 1–50 characters using letters, numbers, dots, underscores, or hyphens (for example, v1.0.0).'
      );
      return;
    }

    if (!rawSpecContent.trim()) {
      setUploadError('Please paste an OpenAPI specification or load a YAML/JSON file.');
      return;
    }

    setIsUploading(true);
    try {
      const response = await apiClient.specifications.upload(projectId, apiId, {
        versionTag: trimmedTag,
        specFormat,
        rawSpecContent,
      });

      const uploadedVersion: ApiVersion = {
        ...response.version,
        metadata: response.metadata,
      };

      setVersions((prev) => [uploadedVersion, ...prev]);
      setFullVersionsById((prev) => ({
        ...prev,
        [uploadedVersion.id]: uploadedVersion,
      }));
      setSelectedVersionId(uploadedVersion.id);
      setVersionTag('');
      setRawSpecContent('');
      setSelectedFileName(null);
      setUploadSuccessBanner(
        `Uploaded ${uploadedVersion.versionTag} (${uploadedVersion.specFormat}) with ${response.metadata.endpointCount} endpoints.`
      );
      setActiveTab('versions');
    } catch (error) {
      if (error instanceof ApiClientError) {
        setUploadError(error.message);
      } else {
        setUploadError('Unable to upload specification right now. Please try again.');
      }
    } finally {
      setIsUploading(false);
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
        { label: api?.name ?? 'API detail' },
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

        {isLoadingPage ? (
          <StateBanner
            variant="loading"
            title="Loading API details"
            description="Fetching API configuration, environments, and OpenAPI versions."
          />
        ) : pageError ? (
          <StateBanner
            variant="error"
            title="Could not load API"
            description={pageError}
            actionLabel="Retry"
            onAction={() => {
              void loadApiWorkspace();
            }}
          />
        ) : api ? (
          <>
            {/* API Header & Quick Navigation Links */}
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-3">
                  <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-[28px]">
                    {api.name}
                  </h1>
                  <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-2 py-0.5 font-mono text-xs text-[var(--text-primary)]">
                    {api.basePath}
                  </span>
                </div>
                <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                  {api.description || 'No description provided for this API service.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <Link
                  href={`/dashboard/projects/${projectId}/apis/${apiId}/changes`}
                  className="inline-flex items-center gap-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-oxide)] hover:text-[var(--accent-oxide)]"
                >
                  <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Diff &amp; impact</span>
                </Link>

                <Link
                  href={`/dashboard/projects/${projectId}/apis/${apiId}/quality`}
                  className="inline-flex items-center gap-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-oxide)] hover:text-[var(--accent-oxide)]"
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Compatibility &amp; monitoring</span>
                </Link>
              </div>
            </div>

            {/* 3-Tab Navigation Strip */}
            <div
              role="tablist"
              aria-label="API specification workspace sections"
              className="flex items-center gap-6 overflow-x-auto border-b border-[var(--border-hairline)]"
            >
              {(
                [
                  { id: 'versions', label: 'Versions & specifications' },
                  { id: 'environments', label: 'Environments' },
                  { id: 'upload', label: 'Upload specification' },
                ] as const
              ).map((tab) => {
                const isSelected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => {
                      setActiveTab(tab.id);
                      setUploadSuccessBanner(null);
                    }}
                    className={`shrink-0 border-b-2 pb-3 font-sans text-sm transition-colors ${isSelected
                        ? 'border-[var(--accent-oxide)] font-semibold text-[var(--text-primary)]'
                        : 'border-transparent font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Tab 1: Versions & specifications */}
            {activeTab === 'versions' && (
              <div className="space-y-4">
                {uploadSuccessBanner && (
                  <StateBanner
                    variant="success"
                    title="Specification published"
                    description={uploadSuccessBanner}
                  />
                )}

                {versions.length === 0 ? (
                  <StateBanner
                    variant="empty"
                    title="No specification versions yet"
                    description="Upload an OpenAPI 3.0 or 3.1 YAML/JSON file to track versions, extract endpoints, and run compatibility diffs."
                    actionLabel="Upload specification"
                    onAction={() => setActiveTab('upload')}
                  />
                ) : (
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-[310px_minmax(0,1fr)]">
                    {/* Version History List */}
                    <section
                      aria-label="Version history"
                      className="h-fit overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                    >
                      <div className="border-b border-[var(--border-hairline)] px-4 py-3">
                        <h2 className="font-sans text-sm font-semibold text-[var(--text-primary)]">
                          Version history
                        </h2>
                        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                          {versions.length}{' '}
                          {versions.length === 1
                            ? 'published specification'
                            : 'published specifications'}
                        </p>
                      </div>

                      <ul className="divide-y divide-[var(--border-hairline)]">
                        {versions.map((version) => {
                          const isSelected = version.id === selectedVersionId;
                          return (
                            <li key={version.id}>
                              <button
                                type="button"
                                onClick={() => setSelectedVersionId(version.id)}
                                className={`w-full px-4 py-3.5 text-left transition-colors ${isSelected
                                    ? 'bg-[var(--bg-surface-selected)]/70'
                                    : 'hover:bg-[var(--bg-canvas)]/70'
                                  }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-2 font-mono text-sm font-semibold text-[var(--text-primary)]">
                                    <span
                                      aria-hidden="true"
                                      className={`h-2 w-2 rounded-full ${isSelected
                                          ? 'bg-[var(--accent-oxide)]'
                                          : 'bg-[var(--text-primary)]'
                                        }`}
                                    />
                                    <span>{version.versionTag}</span>
                                  </span>

                                  <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-[var(--text-secondary)]">
                                    {isSelected ? 'SELECTED' : version.specFormat}
                                  </span>
                                </div>

                                <p className="mt-1.5 font-mono text-xs text-[var(--text-secondary)]">
                                  {formatTimestamp(version.createdAt)} · {version.specFormat}
                                </p>

                                <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                                  SHA-256 {version.specHash.slice(0, 12)}…
                                </p>

                                {version.metadata && (
                                  <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
                                    {version.metadata.endpointCount} endpoints ·{' '}
                                    {version.metadata.schemaCount} schemas
                                  </p>
                                )}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </section>

                    {/* Dark Graphite Specification Code Viewer */}
                    <section
                      aria-label="Specification viewer"
                      className="min-w-0 overflow-hidden rounded-md border border-[#2F3137] bg-[var(--code-bg)] text-[var(--code-text)]"
                    >
                      {selectedFullVersion ? (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2F3137] bg-[#1F2024] px-4 py-3">
                            <div className="flex items-center gap-2 font-mono text-xs">
                              <span>
                                openapi.{selectedFullVersion.specFormat.toLowerCase()}
                              </span>
                              <span className="text-[var(--text-muted)]">/</span>
                              <span className="font-semibold text-[var(--code-text)]">
                                {selectedFullVersion.versionTag}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                void handleCopySpecification();
                              }}
                              disabled={!selectedFullVersion.rawSpecContent}
                              className="inline-flex items-center gap-1.5 rounded border border-[#36383F] bg-[var(--code-surface)] px-2.5 py-1 font-sans text-xs font-medium text-[var(--code-text)] transition-colors hover:border-[var(--accent-oxide)] disabled:opacity-50"
                            >
                              {copiedSpec ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-[#88C299]" aria-hidden="true" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2B2D33] px-4 py-2 font-mono text-[11px] text-[var(--text-muted)]">
                            <span className="break-all">
                              SHA-256: {selectedFullVersion.specHash}
                            </span>
                            {selectedFullVersion.metadata && (
                              <span className="shrink-0">
                                OpenAPI {selectedFullVersion.metadata.openapiVersion}
                              </span>
                            )}
                          </div>

                          {isLoadingVersionDetail && !selectedFullVersion.rawSpecContent ? (
                            <div className="flex items-center gap-2.5 px-4 py-10 font-mono text-xs text-[var(--text-muted)]">
                              <span
                                aria-hidden="true"
                                className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#34363C] border-t-[var(--accent-oxide)]"
                              />
                              <span>Loading specification content...</span>
                            </div>
                          ) : versionDetailError && !selectedFullVersion.rawSpecContent ? (
                            <div className="p-4">
                              <StateBanner
                                variant="error"
                                title="Could not load specification"
                                description={versionDetailError}
                                actionLabel="Retry"
                                onAction={() => {
                                  if (selectedVersionId) {
                                    void loadSingleVersionDetail(selectedVersionId);
                                  }
                                }}
                              />
                            </div>
                          ) : (
                            <div className="max-h-[540px] overflow-auto px-4 py-3.5 font-mono text-xs leading-6">
                              {specLines.map((line, index) => (
                                <div key={index} className="flex gap-4">
                                  <span className="w-8 shrink-0 text-right select-none text-[#5F5B55]">
                                    {String(index + 1).padStart(2, '0')}
                                  </span>
                                  <span className="whitespace-pre text-[var(--code-text)]">
                                    {line.length > 0 ? line : ' '}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          <div className="flex items-center justify-between border-t border-[#2F3137] bg-[#1F2024] px-4 py-2 font-mono text-[11px] text-[var(--text-muted)]">
                            <span>{selectedFullVersion.specFormat} · UTF-8</span>
                            <span>{specLines.length} lines</span>
                          </div>
                        </>
                      ) : null}
                    </section>
                  </div>
                )}
              </div>
            )}

            {/* Tab 2: Environments */}
            {activeTab === 'environments' && (
              <section aria-label="API environments" className="space-y-4">
                <div>
                  <h2 className="font-sans text-base font-semibold text-[var(--text-primary)]">
                    Environment base URLs
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Configure base URLs for development, staging, and production monitoring targets.
                  </p>
                </div>

                {envFeedback && (
                  <StateBanner
                    variant={envFeedback.variant}
                    title={envFeedback.title}
                    description={envFeedback.description}
                  />
                )}

                <div className="divide-y divide-[var(--border-hairline)] overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                  {ENVIRONMENT_DEFINITIONS.map((envDef) => {
                    const configured = (api.environments ?? []).find(
                      (item) => item.name === envDef.type
                    );
                    const isSaving = savingEnv === envDef.type;
                    const isRemoving = removingEnv === envDef.type;

                    return (
                      <div
                        key={envDef.type}
                        className="flex flex-col gap-4 px-5 py-4 lg:flex-row lg:items-center lg:justify-between"
                      >
                        <div className="min-w-0 lg:w-56">
                          <div className="flex items-center gap-2">
                            <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-2 py-0.5 font-mono text-xs font-medium text-[var(--text-primary)]">
                              {envDef.type}
                            </span>
                            <span className="font-sans text-sm font-semibold text-[var(--text-primary)]">
                              {envDef.label}
                            </span>
                          </div>
                          <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
                            {configured
                              ? `Updated ${formatTimestamp(configured.updatedAt)}`
                              : 'Not configured'}
                          </p>
                        </div>

                        <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:items-center">
                          <label htmlFor={`env-url-${envDef.type}`} className="sr-only">
                            {envDef.label} base URL
                          </label>
                          <input
                            id={`env-url-${envDef.type}`}
                            type="url"
                            value={envUrlDrafts[envDef.type]}
                            onChange={(e) =>
                              setEnvUrlDrafts((prev) => ({
                                ...prev,
                                [envDef.type]: e.target.value,
                              }))
                            }
                            placeholder={envDef.placeholder}
                            className="w-full flex-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
                          />

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isSaving || isRemoving}
                              onClick={() => {
                                void handleSaveEnvironment(envDef.type);
                              }}
                              className="rounded bg-[var(--accent-oxide)] px-4 py-2 font-sans text-xs font-medium text-white transition-colors hover:bg-[var(--accent-oxide-hover)] disabled:opacity-60"
                            >
                              {isSaving ? 'Saving...' : 'Save'}
                            </button>

                            {configured && (
                              <button
                                type="button"
                                disabled={isSaving || isRemoving}
                                onClick={() => {
                                  void handleRemoveEnvironment(envDef.type);
                                }}
                                aria-label={`Remove ${envDef.type} environment`}
                                className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-sans text-xs font-medium text-[var(--status-danger-text)] transition-colors hover:border-[var(--status-danger-border)] hover:bg-[var(--status-danger-bg)] disabled:opacity-60"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{isRemoving ? 'Removing...' : 'Remove'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Tab 3: Upload specification */}
            {activeTab === 'upload' && (
              <section
                aria-label="Upload OpenAPI specification"
                className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6"
              >
                <div className="flex flex-col gap-3 border-b border-[var(--border-hairline)] pb-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="font-sans text-base font-semibold text-[var(--text-primary)]">
                      Upload OpenAPI specification
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      Publish an immutable OpenAPI 3.0 or 3.1 contract version in YAML or JSON format.
                    </p>
                  </div>

                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-3 py-2 font-sans text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-oxide)]">
                    <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{selectedFileName ?? 'Load from file'}</span>
                    <input
                      type="file"
                      accept=".yaml,.yml,.json,application/json,text/yaml"
                      onChange={(e) => {
                        void handleFileSelect(e);
                      }}
                      className="sr-only"
                    />
                  </label>
                </div>

                <form onSubmit={handleUploadSpecification} className="mt-5 space-y-4">
                  {uploadError && (
                    <StateBanner
                      variant="error"
                      title="Specification validation failed"
                      description={uploadError}
                    />
                  )}

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="spec-version-tag"
                        className="block font-sans text-xs font-medium text-[var(--text-primary)]"
                      >
                        Version tag
                      </label>
                      <input
                        id="spec-version-tag"
                        type="text"
                        required
                        maxLength={50}
                        value={versionTag}
                        onChange={(e) => setVersionTag(e.target.value)}
                        placeholder="v1.0.0"
                        className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="spec-format"
                        className="block font-sans text-xs font-medium text-[var(--text-primary)]"
                      >
                        Format
                      </label>
                      <select
                        id="spec-format"
                        value={specFormat}
                        onChange={(e) => setSpecFormat(e.target.value as SpecFormat)}
                        className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-sm text-[var(--text-primary)] focus:border-[var(--accent-oxide)] focus:outline-none"
                      >
                        <option value="YAML">YAML</option>
                        <option value="JSON">JSON</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="spec-raw-content"
                      className="block font-sans text-xs font-medium text-[var(--text-primary)]"
                    >
                      OpenAPI 3.0 / 3.1 specification content
                    </label>
                    <textarea
                      id="spec-raw-content"
                      rows={15}
                      required
                      spellCheck={false}
                      value={rawSpecContent}
                      onChange={(e) => setRawSpecContent(e.target.value)}
                      placeholder={`openapi: 3.0.3\ninfo:\n  title: ${api.name}\n  version: 1.0.0\npaths:\n  /health:\n    get:\n      responses:\n        "200":\n          description: OK`}
                      className="mt-1.5 w-full rounded border border-[#2F3137] bg-[var(--code-bg)] p-3.5 font-mono text-xs leading-6 text-[var(--code-text)] placeholder:text-[#6B6761] focus:border-[var(--accent-oxide)] focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setActiveTab('versions')}
                      disabled={isUploading}
                      className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2 font-sans text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-surface-secondary)] disabled:opacity-60"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isUploading}
                      className="rounded bg-[var(--accent-oxide)] px-4 py-2 font-sans text-xs font-medium text-white transition-colors hover:bg-[var(--accent-oxide-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isUploading ? 'Uploading specification...' : 'Upload specification'}
                    </button>
                  </div>
                </form>
              </section>
            )}
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
