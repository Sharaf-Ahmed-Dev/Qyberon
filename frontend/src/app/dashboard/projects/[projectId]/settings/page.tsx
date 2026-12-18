'use client';

import {
  ArrowLeft,
  Bell,
  Check,
  Copy,
  KeyRound,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { AppShell } from '@/components/AppShell';
import { Modal } from '@/components/ui/Modal';
import { StateBanner } from '@/components/ui/StateBanner';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { ApiClientError, apiClient } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import type {
  ApiService,
  CiCheckRun,
  NotificationChannel,
  NotificationDelivery,
  NotificationEventType,
  Project,
  ProjectApiKey,
} from '@/lib/types';

type SettingsSectionTab = 'all' | 'cicd' | 'webhooks';

const EVENT_TYPE_OPTIONS: ReadonlyArray<{
  value: NotificationEventType;
  label: string;
}> = [
  { value: 'BREAKING_CHANGE', label: 'Breaking API changes' },
  { value: 'COMPATIBILITY_FAILED', label: 'Compatibility suite failures' },
  { value: 'MONITOR_DOWN', label: 'Endpoint monitor outages' },
];

function formatTimestamp(isoDate: string | null): string {
  if (!isoDate) {
    return '—';
  }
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

function resolveKeyStatus(apiKey: ProjectApiKey): 'ACTIVE' | 'REVOKED' {
  if (apiKey.revokedAt) {
    return 'REVOKED';
  }
  if (apiKey.expiresAt && new Date(apiKey.expiresAt).getTime() <= Date.now()) {
    return 'REVOKED';
  }
  return 'ACTIVE';
}

/**
 * CI/CD & Webhooks settings screen (/dashboard/projects/[projectId]/settings).
 * Manages project CI/CD API keys (with one-time secret reveal), GitHub Actions
 * check run audit logs, webhook notification channels, and delivery history.
 */
export default function ProjectSettingsPage() {
  const params = useParams<{ projectId: string }>();
  const projectId = typeof params?.projectId === 'string' ? params.projectId : '';
  const { user } = useAuth();

  const [project, setProject] = useState<Project | null>(null);
  const [apis, setApis] = useState<ApiService[]>([]);
  const [apiKeys, setApiKeys] = useState<ProjectApiKey[]>([]);
  const [ciRuns, setCiRuns] = useState<CiCheckRun[]>([]);
  const [channels, setChannels] = useState<NotificationChannel[]>([]);
  const [deliveries, setDeliveries] = useState<NotificationDelivery[]>([]);

  const [activeTab, setActiveTab] = useState<SettingsSectionTab>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Create API key modal state
  const [isCreateKeyOpen, setIsCreateKeyOpen] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [expiresInDays, setExpiresInDays] = useState('90');
  const [createKeyError, setCreateKeyError] = useState<string | null>(null);
  const [isCreatingKey, setIsCreatingKey] = useState(false);

  // One-time revealed raw API key modal state
  const [revealedSecret, setRevealedSecret] = useState<{
    name: string;
    rawKey: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  // Revoke API key confirmation modal state
  const [keyToRevoke, setKeyToRevoke] = useState<ProjectApiKey | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [isRevokingKey, setIsRevokingKey] = useState(false);

  // Create webhook channel modal state
  const [isCreateWebhookOpen, setIsCreateWebhookOpen] = useState(false);
  const [channelName, setChannelName] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [selectedEvents, setSelectedEvents] = useState<NotificationEventType[]>([
    'BREAKING_CHANGE',
    'COMPATIBILITY_FAILED',
    'MONITOR_DOWN',
  ]);
  const [isChannelActive, setIsChannelActive] = useState(true);
  const [createWebhookError, setCreateWebhookError] = useState<string | null>(null);
  const [isCreatingWebhook, setIsCreatingWebhook] = useState(false);

  // Delete webhook confirmation modal & test delivery state
  const [channelToDelete, setChannelToDelete] = useState<NotificationChannel | null>(null);
  const [deleteWebhookError, setDeleteWebhookError] = useState<string | null>(null);
  const [isDeletingWebhook, setIsDeletingWebhook] = useState(false);
  const [testingChannelId, setTestingChannelId] = useState<string | null>(null);

  const loadSettingsData = useCallback(async () => {
    if (!projectId) {
      return;
    }

    setIsLoading(true);
    setLoadError(null);

    try {
      const [projectRes, apisRes, keysRes, channelsRes, deliveriesRes] =
        await Promise.all([
          apiClient.projects.get(projectId),
          apiClient.apis.list(projectId),
          apiClient.cicd.listKeys(projectId),
          apiClient.notifications.listChannels(projectId),
          apiClient.notifications.listDeliveries(projectId),
        ]);

      setProject(projectRes.project);
      setApis(apisRes.apis);
      setApiKeys(keysRes.apiKeys);
      setChannels(channelsRes.channels);
      setDeliveries(deliveriesRes.deliveries);

      if (apisRes.apis.length > 0) {
        const runResults = await Promise.allSettled(
          apisRes.apis.map((api) => apiClient.cicd.listRuns(projectId, api.id))
        );

        const mergedRuns = runResults
          .flatMap((result) =>
            result.status === 'fulfilled' ? result.value.runs : []
          )
          .sort(
            (a, b) =>
              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
        setCiRuns(mergedRuns);
      } else {
        setCiRuns([]);
      }
    } catch (error) {
      if (error instanceof ApiClientError) {
        setLoadError(error.message);
      } else {
        setLoadError('Unable to load CI/CD and webhook settings right now.');
      }
    } finally {
      setIsLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (!user || !projectId) {
      return;
    }
    void loadSettingsData();
  }, [user, projectId, loadSettingsData]);

  const apisById = useMemo(() => {
    const map: Record<string, ApiService> = {};
    for (const api of apis) {
      map[api.id] = api;
    }
    return map;
  }, [apis]);

  const channelsById = useMemo(() => {
    const map: Record<string, NotificationChannel> = {};
    for (const channel of channels) {
      map[channel.id] = channel;
    }
    return map;
  }, [channels]);

  function openCreateKeyModal() {
    setKeyName('');
    setExpiresInDays('90');
    setCreateKeyError(null);
    setIsCreateKeyOpen(true);
  }

  async function handleCreateApiKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateKeyError(null);
    setActionSuccess(null);

    const trimmedName = keyName.trim();
    if (trimmedName.length < 2) {
      setCreateKeyError('API key name must be at least 2 characters long.');
      return;
    }

    let parsedDays: number | undefined;
    if (expiresInDays.trim().length > 0) {
      parsedDays = Number(expiresInDays.trim());
      if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 365) {
        setCreateKeyError('Expiration must be a whole number between 1 and 365 days.');
        return;
      }
    }

    setIsCreatingKey(true);
    try {
      const response = await apiClient.cicd.createKey(projectId, {
        name: trimmedName,
        expiresInDays: parsedDays,
      });

      setApiKeys((prev) => [response.apiKey, ...prev]);
      setIsCreateKeyOpen(false);
      setCopiedKey(false);
      setRevealedSecret({
        name: response.apiKey.name,
        rawKey: response.rawKey,
      });
      setActionSuccess(`Created CI/CD API key "${response.apiKey.name}".`);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setCreateKeyError(error.message);
      } else {
        setCreateKeyError('Unable to create API key right now.');
      }
    } finally {
      setIsCreatingKey(false);
    }
  }

  async function handleCopyRawKey() {
    if (!revealedSecret) {
      return;
    }
    try {
      await navigator.clipboard.writeText(revealedSecret.rawKey);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      // Clipboard write may be unavailable in restricted contexts.
    }
  }

  async function handleRevokeApiKey() {
    if (!keyToRevoke) {
      return;
    }

    setRevokeError(null);
    setActionSuccess(null);
    setIsRevokingKey(true);

    try {
      await apiClient.cicd.revokeKey(projectId, keyToRevoke.id);
      const revokedTimestamp = new Date().toISOString();
      setApiKeys((prev) =>
        prev.map((item) =>
          item.id === keyToRevoke.id ? { ...item, revokedAt: revokedTimestamp } : item
        )
      );
      setActionSuccess(`Revoked CI/CD API key "${keyToRevoke.name}".`);
      setKeyToRevoke(null);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setRevokeError(error.message);
      } else {
        setRevokeError('Unable to revoke API key right now.');
      }
    } finally {
      setIsRevokingKey(false);
    }
  }

  function openCreateWebhookModal() {
    setChannelName('');
    setWebhookUrl('');
    setSelectedEvents(['BREAKING_CHANGE', 'COMPATIBILITY_FAILED', 'MONITOR_DOWN']);
    setIsChannelActive(true);
    setCreateWebhookError(null);
    setIsCreateWebhookOpen(true);
  }

  function toggleEventType(eventType: NotificationEventType) {
    setSelectedEvents((prev) =>
      prev.includes(eventType)
        ? prev.filter((item) => item !== eventType)
        : [...prev, eventType]
    );
  }

  async function handleCreateWebhook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateWebhookError(null);
    setActionSuccess(null);

    const trimmedName = channelName.trim();
    const trimmedUrl = webhookUrl.trim();

    if (trimmedName.length < 2) {
      setCreateWebhookError('Channel name must be at least 2 characters long.');
      return;
    }
    if (!isValidHttpUrl(trimmedUrl)) {
      setCreateWebhookError('Webhook URL must be a valid http:// or https:// URL.');
      return;
    }
    if (selectedEvents.length === 0) {
      setCreateWebhookError('Select at least one notification event.');
      return;
    }

    setIsCreatingWebhook(true);
    try {
      const response = await apiClient.notifications.createChannel(projectId, {
        name: trimmedName,
        webhookUrl: trimmedUrl,
        eventTypes: selectedEvents,
        isActive: isChannelActive,
      });

      setChannels((prev) => [response.channel, ...prev]);
      setIsCreateWebhookOpen(false);
      setActionSuccess(`Added webhook channel "${response.channel.name}".`);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setCreateWebhookError(error.message);
      } else {
        setCreateWebhookError('Unable to create webhook channel right now.');
      }
    } finally {
      setIsCreatingWebhook(false);
    }
  }

  async function handleTestWebhook(channel: NotificationChannel) {
    setActionError(null);
    setActionSuccess(null);
    setTestingChannelId(channel.id);

    try {
      const response = await apiClient.notifications.testChannel(projectId, channel.id);
      setDeliveries((prev) => [response.delivery, ...prev]);

      if (response.delivery.status === 'SENT') {
        setActionSuccess(
          `Test webhook delivered to "${channel.name}" (HTTP ${response.delivery.httpStatusCode ?? 200}).`
        );
      } else {
        setActionError(
          response.delivery.errorMessage ??
            `Test webhook delivery to "${channel.name}" failed.`
        );
      }
    } catch (error) {
      setActionError(
        error instanceof ApiClientError
          ? error.message
          : 'Unable to send test webhook delivery right now.'
      );
    } finally {
      setTestingChannelId(null);
    }
  }

  async function handleDeleteWebhook() {
    if (!channelToDelete) {
      return;
    }

    setDeleteWebhookError(null);
    setActionSuccess(null);
    setIsDeletingWebhook(true);

    try {
      await apiClient.notifications.deleteChannel(projectId, channelToDelete.id);
      setChannels((prev) => prev.filter((item) => item.id !== channelToDelete.id));
      setActionSuccess(`Deleted webhook channel "${channelToDelete.name}".`);
      setChannelToDelete(null);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setDeleteWebhookError(error.message);
      } else {
        setDeleteWebhookError('Unable to delete webhook channel right now.');
      }
    } finally {
      setIsDeletingWebhook(false);
    }
  }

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
        { label: 'CI/CD & webhooks' },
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
            title="Loading CI/CD & webhooks"
            description="Fetching project API keys, CI check history, webhook channels, and delivery logs."
          />
        ) : loadError ? (
          <StateBanner
            variant="error"
            title="Could not load settings"
            description={loadError}
            actionLabel="Retry"
            onAction={() => {
              void loadSettingsData();
            }}
          />
        ) : (
          <>
            {/* Page Header */}
            <div>
              <h1 className="font-sans text-2xl font-bold tracking-tight text-[var(--text-primary)] sm:text-[28px]">
                CI/CD &amp; webhooks
              </h1>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                Generate project API keys for GitHub Actions pull-request checks and configure webhook channels for breaking-change alerts.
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

            {/* Section Tabs */}
            <div
              role="tablist"
              aria-label="Project integration sections"
              className="flex items-center gap-6 overflow-x-auto border-b border-[var(--border-hairline)]"
            >
              {(
                [
                  { id: 'all', label: 'All integrations' },
                  { id: 'cicd', label: 'CI/CD API keys' },
                  { id: 'webhooks', label: 'Webhooks & deliveries' },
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

            {/* Section 1: CI/CD API Keys & PR Check History */}
            {(activeTab === 'all' || activeTab === 'cicd') && (
              <section aria-label="CI/CD API keys" className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="font-sans text-base font-semibold text-[var(--text-primary)]">
                      CI/CD API keys
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      Authenticate <code className="font-mono">POST /api/v1/cicd/check</code> requests from GitHub Actions pipelines using <code className="font-mono">X-API-Key</code>.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={openCreateKeyModal}
                    className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded bg-[var(--accent-oxide)] px-3.5 py-2 font-sans text-xs font-medium text-white transition-colors hover:bg-[var(--accent-oxide-hover)] sm:w-auto"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Create API key</span>
                  </button>
                </div>

                {apiKeys.length === 0 ? (
                  <StateBanner
                    variant="empty"
                    title="No CI/CD API keys yet"
                    description="Create a project API key to gate pull requests automatically when breaking OpenAPI changes are detected."
                    actionLabel="+ Create API key"
                    onAction={openCreateKeyModal}
                  />
                ) : (
                  <div className="overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[680px] border-collapse text-left">
                        <thead>
                          <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)]">
                            <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                              Name
                            </th>
                            <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                              Key prefix
                            </th>
                            <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                              Status
                            </th>
                            <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                              Last used
                            </th>
                            <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                              Expires
                            </th>
                            <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                              Created
                            </th>
                            <th className="px-4 py-2.5 text-right font-sans text-xs font-semibold text-[var(--text-secondary)]">
                              Actions
                            </th>
                          </tr>
                        </thead>

                        <tbody className="divide-y divide-[var(--border-hairline)]">
                          {apiKeys.map((apiKey) => {
                            const status = resolveKeyStatus(apiKey);
                            return (
                              <tr
                                key={apiKey.id}
                                className="transition-colors hover:bg-[var(--bg-canvas)]/70"
                              >
                                <td className="px-4 py-3.5 align-middle">
                                  <span className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                                    <KeyRound
                                      className="h-3.5 w-3.5 text-[var(--text-secondary)]"
                                      aria-hidden="true"
                                    />
                                    <span>{apiKey.name}</span>
                                  </span>
                                </td>

                                <td className="px-4 py-3.5 align-middle font-mono text-xs text-[var(--text-primary)]">
                                  {apiKey.keyPrefix}…
                                </td>

                                <td className="px-4 py-3.5 align-middle">
                                  <StatusBadge status={status} />
                                </td>

                                <td className="px-4 py-3.5 align-middle font-mono text-xs whitespace-nowrap text-[var(--text-secondary)]">
                                  {formatTimestamp(apiKey.lastUsedAt)}
                                </td>

                                <td className="px-4 py-3.5 align-middle font-mono text-xs whitespace-nowrap text-[var(--text-secondary)]">
                                  {apiKey.expiresAt
                                    ? formatTimestamp(apiKey.expiresAt)
                                    : 'Never'}
                                </td>

                                <td className="px-4 py-3.5 align-middle font-mono text-xs whitespace-nowrap text-[var(--text-secondary)]">
                                  {formatTimestamp(apiKey.createdAt)}
                                </td>

                                <td className="px-4 py-3.5 text-right align-middle whitespace-nowrap">
                                  {!apiKey.revokedAt ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRevokeError(null);
                                        setKeyToRevoke(apiKey);
                                      }}
                                      className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 font-sans text-xs font-medium text-[var(--status-danger-text)] transition-colors hover:border-[var(--status-danger-border)] hover:bg-[var(--status-danger-bg)]"
                                    >
                                      Revoke
                                    </button>
                                  ) : (
                                    <span className="font-mono text-xs text-[var(--text-muted)]">
                                      Revoked
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* CI/CD Check Runs History */}
                {ciRuns.length > 0 && (
                  <div className="overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                    <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-4 py-2.5">
                      <h3 className="font-sans text-xs font-semibold text-[var(--text-secondary)]">
                        Recent CI/CD pull-request checks
                      </h3>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[680px] border-collapse text-left">
                        <thead>
                          <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
                            <th className="px-4 py-2 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                              API
                            </th>
                            <th className="px-4 py-2 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                              Decision
                            </th>
                            <th className="px-4 py-2 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                              Base version
                            </th>
                            <th className="px-4 py-2 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                              Git context
                            </th>
                            <th className="px-4 py-2 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                              Findings
                            </th>
                            <th className="px-4 py-2 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                              Checked
                            </th>
                          </tr>
                        </thead>

                        <tbody className="divide-y divide-[var(--border-hairline)]">
                          {ciRuns.slice(0, 10).map((run) => {
                            const api = apisById[run.apiServiceId];
                            return (
                              <tr key={run.id}>
                                <td className="px-4 py-3 align-middle text-xs font-semibold text-[var(--text-primary)]">
                                  {api?.name ?? 'API'}
                                </td>
                                <td className="px-4 py-3 align-middle">
                                  <StatusBadge status={run.decision} />
                                </td>
                                <td className="px-4 py-3 align-middle font-mono text-xs text-[var(--text-primary)]">
                                  {run.baseVersionTag}
                                </td>
                                <td className="px-4 py-3 align-middle font-mono text-xs text-[var(--text-secondary)]">
                                  {run.branch ?? '—'}
                                  {run.pullRequestNumber
                                    ? ` #${run.pullRequestNumber}`
                                    : ''}
                                  {run.commitSha
                                    ? ` (${run.commitSha.slice(0, 7)})`
                                    : ''}
                                </td>
                                <td className="px-4 py-3 align-middle font-mono text-xs text-[var(--text-secondary)]">
                                  {run.summaryJson.breakingCount} breaking ·{' '}
                                  {run.summaryJson.warningCount} warn
                                </td>
                                <td className="px-4 py-3 align-middle font-mono text-xs whitespace-nowrap text-[var(--text-secondary)]">
                                  {formatTimestamp(run.createdAt)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Section 2: Webhook Channels & Delivery Logs */}
            {(activeTab === 'all' || activeTab === 'webhooks') && (
              <section aria-label="Webhook channels" className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="font-sans text-base font-semibold text-[var(--text-primary)]">
                      Webhook notification channels
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      Deliver real-time alerts to Slack or HTTP endpoints on breaking changes, compatibility failures, and monitor outages.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={openCreateWebhookModal}
                    className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded bg-[var(--accent-oxide)] px-3.5 py-2 font-sans text-xs font-medium text-white transition-colors hover:bg-[var(--accent-oxide-hover)] sm:w-auto"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add webhook</span>
                  </button>
                </div>

                {channels.length === 0 ? (
                  <StateBanner
                    variant="empty"
                    title="No webhook channels configured yet"
                    description="Add an HTTP or Slack webhook destination to notify teams automatically when breaking changes or outages are detected."
                    actionLabel="+ Add webhook"
                    onAction={openCreateWebhookModal}
                  />
                ) : (
                  <div className="space-y-4">
                    <div className="overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[700px] border-collapse text-left">
                          <thead>
                            <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)]">
                              <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                Channel
                              </th>
                              <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                Webhook URL
                              </th>
                              <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                Events
                              </th>
                              <th className="px-4 py-2.5 font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                Status
                              </th>
                              <th className="px-4 py-2.5 text-right font-sans text-xs font-semibold text-[var(--text-secondary)]">
                                Actions
                              </th>
                            </tr>
                          </thead>

                          <tbody className="divide-y divide-[var(--border-hairline)]">
                            {channels.map((channel) => {
                              const isTesting = testingChannelId === channel.id;
                              return (
                                <tr
                                  key={channel.id}
                                  className="transition-colors hover:bg-[var(--bg-canvas)]/70"
                                >
                                  <td className="px-4 py-3.5 align-middle">
                                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                                      <Bell
                                        className="h-3.5 w-3.5 text-[var(--text-secondary)]"
                                        aria-hidden="true"
                                      />
                                      <span>{channel.name}</span>
                                    </span>
                                  </td>

                                  <td className="max-w-[240px] truncate px-4 py-3.5 align-middle font-mono text-xs text-[var(--text-primary)]">
                                    {channel.webhookUrl}
                                  </td>

                                  <td className="px-4 py-3.5 align-middle">
                                    <div className="flex flex-wrap gap-1.5">
                                      {channel.eventTypes.map((eventType) => (
                                        <span
                                          key={eventType}
                                          className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)]"
                                        >
                                          {eventType}
                                        </span>
                                      ))}
                                    </div>
                                  </td>

                                  <td className="px-4 py-3.5 align-middle">
                                    <StatusBadge
                                      status={channel.isActive ? 'ACTIVE' : 'INFO'}
                                    />
                                  </td>

                                  <td className="px-4 py-3.5 text-right align-middle whitespace-nowrap">
                                    <div className="inline-flex items-center gap-2">
                                      <button
                                        type="button"
                                        disabled={isTesting}
                                        onClick={() => {
                                          void handleTestWebhook(channel);
                                        }}
                                        className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 font-sans text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-oxide)] hover:text-[var(--accent-oxide)] disabled:opacity-50"
                                      >
                                        <Send className="h-3 w-3" aria-hidden="true" />
                                        <span>
                                          {isTesting ? 'Sending...' : 'Test delivery'}
                                        </span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => {
                                          setDeleteWebhookError(null);
                                          setChannelToDelete(channel);
                                        }}
                                        aria-label={`Delete ${channel.name}`}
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
                    </div>

                    {/* Delivery History */}
                    <div className="overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                      <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-4 py-2.5">
                        <h3 className="font-sans text-xs font-semibold text-[var(--text-secondary)]">
                          Webhook delivery history
                        </h3>
                      </div>

                      {deliveries.length === 0 ? (
                        <p className="px-4 py-4 text-xs text-[var(--text-secondary)]">
                          No webhook deliveries recorded yet. Click &ldquo;Test delivery&rdquo; on any channel to verify your endpoint.
                        </p>
                      ) : (
                        <ul className="divide-y divide-[var(--border-hairline)]">
                          {deliveries.slice(0, 12).map((delivery) => {
                            const channel = channelsById[delivery.channelId];
                            return (
                              <li
                                key={delivery.id}
                                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                              >
                                <div className="flex flex-wrap items-center gap-2.5">
                                  <StatusBadge status={delivery.status} />
                                  <span className="font-medium text-[var(--text-primary)]">
                                    {channel?.name ?? 'Webhook channel'}
                                  </span>
                                  <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-secondary)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)]">
                                    {delivery.eventType}
                                  </span>
                                  {delivery.errorMessage && (
                                    <span className="text-[var(--status-danger-text)]">
                                      {delivery.errorMessage}
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-3 font-mono text-[11px] text-[var(--text-secondary)]">
                                  <span>HTTP {delivery.httpStatusCode ?? '—'}</span>
                                  <span className="text-[var(--text-muted)]">
                                    {formatTimestamp(delivery.sentAt)}
                                  </span>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>

      {/* Create API Key Modal */}
      <Modal
        isOpen={isCreateKeyOpen}
        onClose={() => {
          if (!isCreatingKey) setIsCreateKeyOpen(false);
        }}
        title="Create CI/CD API key"
        subtitle="Generate a project-scoped API key for automated GitHub Actions contract checks."
        size="sm"
        footer={
          <>
            <button
              type="button"
              disabled={isCreatingKey}
              onClick={() => setIsCreateKeyOpen(false)}
              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 font-sans text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-secondary)] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="create-api-key-form"
              disabled={isCreatingKey}
              className="rounded bg-[var(--accent-oxide)] px-4 py-2 font-sans text-xs font-medium text-white hover:bg-[var(--accent-oxide-hover)] disabled:opacity-60"
            >
              {isCreatingKey ? 'Creating...' : 'Create API key'}
            </button>
          </>
        }
      >
        <form id="create-api-key-form" onSubmit={handleCreateApiKey} className="space-y-4">
          {createKeyError && (
            <StateBanner
              variant="error"
              title="Could not create API key"
              description={createKeyError}
            />
          )}

          <div>
            <label
              htmlFor="cicd-key-name"
              className="block font-sans text-xs font-medium text-[var(--text-primary)]"
            >
              Key name
            </label>
            <input
              id="cicd-key-name"
              type="text"
              required
              autoFocus
              maxLength={100}
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder="GitHub Actions PR Gate"
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="cicd-key-expiry"
              className="block font-sans text-xs font-medium text-[var(--text-primary)]"
            >
              Expires in days{' '}
              <span className="font-normal text-[var(--text-muted)]">(optional, 1–365)</span>
            </label>
            <input
              id="cicd-key-expiry"
              type="number"
              min={1}
              max={365}
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(e.target.value)}
              placeholder="90"
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
            />
          </div>
        </form>
      </Modal>

      {/* One-Time Revealed Raw API Key Modal */}
      <Modal
        isOpen={Boolean(revealedSecret)}
        onClose={() => setRevealedSecret(null)}
        title="Copy your new API key"
        subtitle="This raw key is shown only once. Store it securely before closing."
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setRevealedSecret(null)}
              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 font-sans text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-secondary)]"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => {
                void handleCopyRawKey();
              }}
              className="inline-flex items-center gap-1.5 rounded bg-[var(--accent-oxide)] px-4 py-2 font-sans text-xs font-medium text-white hover:bg-[var(--accent-oxide-hover)]"
            >
              {copiedKey ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy key</span>
                </>
              )}
            </button>
          </>
        }
      >
        {revealedSecret && (
          <div className="space-y-3">
            <p className="text-xs text-[var(--text-secondary)]">
              Key name:{' '}
              <span className="font-semibold text-[var(--text-primary)]">
                {revealedSecret.name}
              </span>
            </p>
            <div className="overflow-x-auto rounded border border-[#2F3137] bg-[var(--code-bg)] px-3.5 py-2.5 font-mono text-xs text-[var(--code-text)] select-all">
              {revealedSecret.rawKey}
            </div>
          </div>
        )}
      </Modal>

      {/* Revoke API Key Confirmation Modal */}
      <Modal
        isOpen={Boolean(keyToRevoke)}
        onClose={() => {
          if (!isRevokingKey) setKeyToRevoke(null);
        }}
        title={keyToRevoke ? `Revoke ${keyToRevoke.name}?` : 'Revoke API key?'}
        subtitle="GitHub Actions workflows or scripts using this key will immediately stop authenticating."
        size="sm"
        footer={
          <>
            <button
              type="button"
              disabled={isRevokingKey}
              onClick={() => setKeyToRevoke(null)}
              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 font-sans text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-secondary)] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isRevokingKey}
              onClick={() => {
                void handleRevokeApiKey();
              }}
              className="rounded bg-[var(--status-danger-text)] px-4 py-2 font-sans text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              {isRevokingKey ? 'Revoking...' : 'Revoke key'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {revokeError && (
            <StateBanner
              variant="error"
              title="Could not revoke key"
              description={revokeError}
            />
          )}
          {keyToRevoke && (
            <p className="text-xs text-[var(--text-secondary)]">
              Prefix:{' '}
              <span className="font-mono text-[var(--text-primary)]">
                {keyToRevoke.keyPrefix}…
              </span>
            </p>
          )}
        </div>
      </Modal>

      {/* Add Webhook Channel Modal */}
      <Modal
        isOpen={isCreateWebhookOpen}
        onClose={() => {
          if (!isCreatingWebhook) setIsCreateWebhookOpen(false);
        }}
        title="Configure webhook channel"
        subtitle="Choose a destination URL and the project events to deliver."
        size="sm"
        footer={
          <>
            <button
              type="button"
              disabled={isCreatingWebhook}
              onClick={() => setIsCreateWebhookOpen(false)}
              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 font-sans text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-secondary)] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="create-webhook-form"
              disabled={isCreatingWebhook}
              className="rounded bg-[var(--accent-oxide)] px-4 py-2 font-sans text-xs font-medium text-white hover:bg-[var(--accent-oxide-hover)] disabled:opacity-60"
            >
              {isCreatingWebhook ? 'Saving...' : 'Save webhook'}
            </button>
          </>
        }
      >
        <form id="create-webhook-form" onSubmit={handleCreateWebhook} className="space-y-4">
          {createWebhookError && (
            <StateBanner
              variant="error"
              title="Could not save webhook"
              description={createWebhookError}
            />
          )}

          <div>
            <label
              htmlFor="webhook-name"
              className="block font-sans text-xs font-medium text-[var(--text-primary)]"
            >
              Channel name
            </label>
            <input
              id="webhook-name"
              type="text"
              required
              autoFocus
              maxLength={100}
              value={channelName}
              onChange={(e) => setChannelName(e.target.value)}
              placeholder="Platform Engineering Slack"
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="webhook-url"
              className="block font-sans text-xs font-medium text-[var(--text-primary)]"
            >
              Webhook URL
            </label>
            <input
              id="webhook-url"
              type="url"
              required
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://hooks.slack.com/services/..."
              className="mt-1.5 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-oxide)] focus:outline-none"
            />
          </div>

          <div className="space-y-2">
            <p className="font-sans text-xs font-medium text-[var(--text-primary)]">
              Subscribed events
            </p>
            <div className="space-y-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
              {EVENT_TYPE_OPTIONS.map((option) => (
                <label
                  key={option.value}
                  className="flex cursor-pointer items-center justify-between gap-2 text-xs"
                >
                  <span className="flex items-center gap-2 text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={selectedEvents.includes(option.value)}
                      onChange={() => toggleEventType(option.value)}
                      className="h-3.5 w-3.5 accent-[var(--accent-oxide)]"
                    />
                    <span>{option.label}</span>
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    {option.value}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={isChannelActive}
              onChange={(e) => setIsChannelActive(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--accent-oxide)]"
            />
            <span>Enable deliveries immediately</span>
          </label>
        </form>
      </Modal>

      {/* Delete Webhook Channel Confirmation Modal */}
      <Modal
        isOpen={Boolean(channelToDelete)}
        onClose={() => {
          if (!isDeletingWebhook) setChannelToDelete(null);
        }}
        title={channelToDelete ? `Delete ${channelToDelete.name}?` : 'Delete webhook?'}
        subtitle="Future project events will no longer be delivered to this webhook URL."
        size="sm"
        footer={
          <>
            <button
              type="button"
              disabled={isDeletingWebhook}
              onClick={() => setChannelToDelete(null)}
              className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 font-sans text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-secondary)] disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isDeletingWebhook}
              onClick={() => {
                void handleDeleteWebhook();
              }}
              className="rounded bg-[var(--status-danger-text)] px-4 py-2 font-sans text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              {isDeletingWebhook ? 'Deleting...' : 'Delete webhook'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {deleteWebhookError && (
            <StateBanner
              variant="error"
              title="Could not delete webhook"
              description={deleteWebhookError}
            />
          )}
          {channelToDelete && (
            <p className="truncate font-mono text-xs text-[var(--text-secondary)]">
              {channelToDelete.webhookUrl}
            </p>
          )}
        </div>
      </Modal>
    </AppShell>
  );
}
