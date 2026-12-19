import type {
  AddDependencyInput,
  ApiEnvironment,
  ApiErrorResponse,
  ApiMonitor,
  ApiService,
  ApiSpecification,
  ApiVersion,
  AuthResponse,
  CiCheckRun,
  CompatibilityRun,
  CompatibilitySuite,
  Consumer,
  ConsumerDependency,
  ConsumerImpact,
  CreateApiInput,
  CreateCompatibilitySuiteInput,
  CreateConsumerInput,
  CreateMonitorInput,
  CreateNotificationChannelInput,
  CreateProjectApiKeyInput,
  CreateProjectApiKeyResponse,
  CreateProjectInput,
  DiffComparison,
  DiffComparisonReport,
  EnvironmentType,
  LoginInput,
  MonitorCheckResult,
  NotificationChannel,
  NotificationDelivery,
  Project,
  ProjectApiKey,
  RegisterInput,
  UpdateApiInput,
  UpdateProjectInput,
  UploadSpecificationInput,
  User,
  VersionComparisonPair,
} from './types';

const TOKEN_STORAGE_KEY = 'qyberon_access_token';
const DEFAULT_API_BASE_URL = 'http://localhost:4000/api/v1';

// Structured client error mirroring the Express backend error response payload.
export class ApiClientError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, statusCode: number, code: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function getApiBaseUrl(): string {
  const configured =
    process.env.NEXT_PUBLIC_API_BASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_API_URL?.trim();
  const base = configured && configured.length > 0 ? configured : DEFAULT_API_BASE_URL;
  return base.replace(/\/+$/, '');
}

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
}

export function clearStoredToken(): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.localStorage.removeItem(TOKEN_STORAGE_KEY);
}

type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

// Allow AuthProvider to react immediately when any API call clears an expired/invalid 401 token.
export function subscribeUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function notifyUnauthorized(): void {
  for (const listener of unauthorizedListeners) {
    listener();
  }
}

function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
  if (typeof value !== 'object' || value === null || !('error' in value)) {
    return false;
  }
  const errObj = (value as { error: unknown }).error;
  return (
    typeof errObj === 'object' &&
    errObj !== null &&
    typeof (errObj as { code?: unknown }).code === 'string' &&
    typeof (errObj as { message?: unknown }).message === 'string'
  );
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  skipAuth?: boolean;
  signal?: AbortSignal;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {};

  const token = options.skipAuth ? null : getStoredToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let serializedBody: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    serializedBody = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, {
      method,
      headers,
      body: serializedBody,
      signal: options.signal,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Unable to reach the QYBERON backend server';
    throw new ApiClientError(message, 0, 'NETWORK_ERROR');
  }

  if (response.status === 204) {
    return undefined as T;
  }

  let payload: unknown = null;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    payload = await response.json().catch(() => null);
  }

  if (!response.ok) {
    if (response.status === 401 && !options.skipAuth) {
      clearStoredToken();
      notifyUnauthorized();
    }

    if (isApiErrorResponse(payload)) {
      throw new ApiClientError(
        payload.error.message,
        response.status,
        payload.error.code,
        payload.error.details
      );
    }

    throw new ApiClientError(
      `Request failed with status ${response.status}`,
      response.status,
      'HTTP_ERROR'
    );
  }

  return payload as T;
}

// Grouped typed methods matching QYBERON's Express REST API endpoints.
export const apiClient = {
  auth: {
    register(input: RegisterInput): Promise<AuthResponse> {
      return request<AuthResponse>('/auth/register', {
        method: 'POST',
        body: input,
        skipAuth: true,
      });
    },
    login(input: LoginInput): Promise<AuthResponse> {
      return request<AuthResponse>('/auth/login', {
        method: 'POST',
        body: input,
        skipAuth: true,
      });
    },
    logout(): Promise<{ message: string }> {
      return request<{ message: string }>('/auth/logout', { method: 'POST' });
    },
    me(): Promise<{ user: User }> {
      return request<{ user: User }>('/auth/me');
    },
  },

  projects: {
    list(): Promise<{ projects: Project[] }> {
      return request<{ projects: Project[] }>('/projects');
    },
    get(projectId: string): Promise<{ project: Project }> {
      return request<{ project: Project }>(`/projects/${projectId}`);
    },
    create(input: CreateProjectInput): Promise<{ project: Project }> {
      return request<{ project: Project }>('/projects', { method: 'POST', body: input });
    },
    update(projectId: string, input: UpdateProjectInput): Promise<{ project: Project }> {
      return request<{ project: Project }>(`/projects/${projectId}`, {
        method: 'PATCH',
        body: input,
      });
    },
    remove(projectId: string): Promise<void> {
      return request<void>(`/projects/${projectId}`, { method: 'DELETE' });
    },
  },

  apis: {
    list(projectId: string): Promise<{ apis: ApiService[] }> {
      return request<{ apis: ApiService[] }>(`/projects/${projectId}/apis`);
    },
    get(projectId: string, apiId: string): Promise<{ api: ApiService }> {
      return request<{ api: ApiService }>(`/projects/${projectId}/apis/${apiId}`);
    },
    create(projectId: string, input: CreateApiInput): Promise<{ api: ApiService }> {
      return request<{ api: ApiService }>(`/projects/${projectId}/apis`, {
        method: 'POST',
        body: input,
      });
    },
    update(projectId: string, apiId: string, input: UpdateApiInput): Promise<{ api: ApiService }> {
      return request<{ api: ApiService }>(`/projects/${projectId}/apis/${apiId}`, {
        method: 'PATCH',
        body: input,
      });
    },
    remove(projectId: string, apiId: string): Promise<void> {
      return request<void>(`/projects/${projectId}/apis/${apiId}`, { method: 'DELETE' });
    },
    upsertEnvironment(
      projectId: string,
      apiId: string,
      environment: EnvironmentType,
      baseUrl: string
    ): Promise<{ environment: ApiEnvironment }> {
      return request<{ environment: ApiEnvironment }>(
        `/projects/${projectId}/apis/${apiId}/environments/${environment}`,
        { method: 'PUT', body: { baseUrl } }
      );
    },
    removeEnvironment(
      projectId: string,
      apiId: string,
      environment: EnvironmentType
    ): Promise<void> {
      return request<void>(`/projects/${projectId}/apis/${apiId}/environments/${environment}`, {
        method: 'DELETE',
      });
    },
  },

  specifications: {
    upload(
      projectId: string,
      apiId: string,
      input: UploadSpecificationInput
    ): Promise<ApiSpecification> {
      return request<ApiSpecification>(
        `/projects/${projectId}/apis/${apiId}/specifications`,
        { method: 'POST', body: input }
      );
    },
  },

  versions: {
    list(projectId: string, apiId: string): Promise<{ versions: ApiVersion[] }> {
      return request<{ versions: ApiVersion[] }>(
        `/projects/${projectId}/apis/${apiId}/versions`
      );
    },
    get(projectId: string, apiId: string, versionId: string): Promise<{ version: ApiVersion }> {
      return request<{ version: ApiVersion }>(
        `/projects/${projectId}/apis/${apiId}/versions/${versionId}`
      );
    },
    comparePair(
      projectId: string,
      apiId: string,
      baseVersionId: string,
      targetVersionId: string
    ): Promise<VersionComparisonPair> {
      const params = new URLSearchParams({ baseVersionId, targetVersionId });
      return request<VersionComparisonPair>(
        `/projects/${projectId}/apis/${apiId}/versions/compare?${params.toString()}`
      );
    },
  },

  changes: {
    run(
      projectId: string,
      apiId: string,
      baseVersionId: string,
      targetVersionId: string,
      asyncMode = false
    ): Promise<DiffComparisonReport> {
      const suffix = asyncMode ? '?async=true' : '';
      return request<DiffComparisonReport>(
        `/projects/${projectId}/apis/${apiId}/changes${suffix}`,
        {
          method: 'POST',
          body: { baseVersionId, targetVersionId },
        }
      );
    },
    list(projectId: string, apiId: string): Promise<{ comparisons: DiffComparison[] }> {
      return request<{ comparisons: DiffComparison[] }>(
        `/projects/${projectId}/apis/${apiId}/changes`
      );
    },
    get(
      projectId: string,
      apiId: string,
      comparisonId: string
    ): Promise<DiffComparisonReport> {
      return request<DiffComparisonReport>(
        `/projects/${projectId}/apis/${apiId}/changes/${comparisonId}`
      );
    },
  },

  consumers: {
    list(projectId: string): Promise<{ consumers: Consumer[] }> {
      return request<{ consumers: Consumer[] }>(`/projects/${projectId}/consumers`);
    },
    get(projectId: string, consumerId: string): Promise<{ consumer: Consumer }> {
      return request<{ consumer: Consumer }>(`/projects/${projectId}/consumers/${consumerId}`);
    },
    create(projectId: string, input: CreateConsumerInput): Promise<{ consumer: Consumer }> {
      return request<{ consumer: Consumer }>(`/projects/${projectId}/consumers`, {
        method: 'POST',
        body: input,
      });
    },
    remove(projectId: string, consumerId: string): Promise<void> {
      return request<void>(`/projects/${projectId}/consumers/${consumerId}`, {
        method: 'DELETE',
      });
    },
    addDependency(
      projectId: string,
      consumerId: string,
      input: AddDependencyInput
    ): Promise<{ dependency: ConsumerDependency }> {
      return request<{ dependency: ConsumerDependency }>(
        `/projects/${projectId}/consumers/${consumerId}/dependencies`,
        { method: 'POST', body: input }
      );
    },
    removeDependency(projectId: string, consumerId: string, dependencyId: string): Promise<void> {
      return request<void>(
        `/projects/${projectId}/consumers/${consumerId}/dependencies/${dependencyId}`,
        { method: 'DELETE' }
      );
    },
  },

  impact: {
    get(projectId: string, apiId: string, comparisonId: string): Promise<ConsumerImpact> {
      return request<ConsumerImpact>(
        `/projects/${projectId}/apis/${apiId}/changes/${comparisonId}/impact`
      );
    },
  },

  compatibility: {
    listSuites(projectId: string, apiId: string): Promise<{ suites: CompatibilitySuite[] }> {
      return request<{ suites: CompatibilitySuite[] }>(
        `/projects/${projectId}/apis/${apiId}/compatibility/suites`
      );
    },
    getSuite(
      projectId: string,
      apiId: string,
      suiteId: string
    ): Promise<{ suite: CompatibilitySuite }> {
      return request<{ suite: CompatibilitySuite }>(
        `/projects/${projectId}/apis/${apiId}/compatibility/suites/${suiteId}`
      );
    },
    createSuite(
      projectId: string,
      apiId: string,
      input: CreateCompatibilitySuiteInput
    ): Promise<{ suite: CompatibilitySuite }> {
      return request<{ suite: CompatibilitySuite }>(
        `/projects/${projectId}/apis/${apiId}/compatibility/suites`,
        { method: 'POST', body: input }
      );
    },
    deleteSuite(projectId: string, apiId: string, suiteId: string): Promise<void> {
      return request<void>(
        `/projects/${projectId}/apis/${apiId}/compatibility/suites/${suiteId}`,
        { method: 'DELETE' }
      );
    },
    runCheck(
      projectId: string,
      apiId: string,
      suiteId: string,
      input: { apiVersionId: string; comparisonId?: string },
      asyncMode = false
    ): Promise<{ run: CompatibilityRun; queued?: boolean }> {
      const suffix = asyncMode ? '?async=true' : '';
      return request<{ run: CompatibilityRun; queued?: boolean }>(
        `/projects/${projectId}/apis/${apiId}/compatibility/suites/${suiteId}/runs${suffix}`,
        { method: 'POST', body: input }
      );
    },
    listRuns(
      projectId: string,
      apiId: string,
      suiteId: string
    ): Promise<{ runs: CompatibilityRun[] }> {
      return request<{ runs: CompatibilityRun[] }>(
        `/projects/${projectId}/apis/${apiId}/compatibility/suites/${suiteId}/runs`
      );
    },
    getRun(
      projectId: string,
      apiId: string,
      suiteId: string,
      runId: string
    ): Promise<{ run: CompatibilityRun }> {
      return request<{ run: CompatibilityRun }>(
        `/projects/${projectId}/apis/${apiId}/compatibility/suites/${suiteId}/runs/${runId}`
      );
    },
  },

  monitoring: {
    listMonitors(projectId: string, apiId: string): Promise<{ monitors: ApiMonitor[] }> {
      return request<{ monitors: ApiMonitor[] }>(`/projects/${projectId}/apis/${apiId}/monitors`);
    },
    createMonitor(
      projectId: string,
      apiId: string,
      input: CreateMonitorInput
    ): Promise<{ monitor: ApiMonitor }> {
      return request<{ monitor: ApiMonitor }>(`/projects/${projectId}/apis/${apiId}/monitors`, {
        method: 'POST',
        body: input,
      });
    },
    deleteMonitor(projectId: string, apiId: string, monitorId: string): Promise<void> {
      return request<void>(`/projects/${projectId}/apis/${apiId}/monitors/${monitorId}`, {
        method: 'DELETE',
      });
    },
    runCheck(
      projectId: string,
      apiId: string,
      monitorId: string
    ): Promise<{ result: MonitorCheckResult }> {
      return request<{ result: MonitorCheckResult }>(
        `/projects/${projectId}/apis/${apiId}/monitors/${monitorId}/check`,
        { method: 'POST' }
      );
    },
    listResults(
      projectId: string,
      apiId: string,
      monitorId: string
    ): Promise<{ results: MonitorCheckResult[] }> {
      return request<{ results: MonitorCheckResult[] }>(
        `/projects/${projectId}/apis/${apiId}/monitors/${monitorId}/results`
      );
    },
  },

  notifications: {
    listChannels(projectId: string): Promise<{ channels: NotificationChannel[] }> {
      return request<{ channels: NotificationChannel[] }>(
        `/projects/${projectId}/notifications/channels`
      );
    },
    createChannel(
      projectId: string,
      input: CreateNotificationChannelInput
    ): Promise<{ channel: NotificationChannel }> {
      return request<{ channel: NotificationChannel }>(
        `/projects/${projectId}/notifications/channels`,
        { method: 'POST', body: input }
      );
    },
    deleteChannel(projectId: string, channelId: string): Promise<void> {
      return request<void>(`/projects/${projectId}/notifications/channels/${channelId}`, {
        method: 'DELETE',
      });
    },
    testChannel(projectId: string, channelId: string): Promise<{ delivery: NotificationDelivery }> {
      return request<{ delivery: NotificationDelivery }>(
        `/projects/${projectId}/notifications/channels/${channelId}/test`,
        { method: 'POST' }
      );
    },
    listDeliveries(projectId: string): Promise<{ deliveries: NotificationDelivery[] }> {
      return request<{ deliveries: NotificationDelivery[] }>(
        `/projects/${projectId}/notifications/deliveries`
      );
    },
  },

  cicd: {
    listKeys(projectId: string): Promise<{ apiKeys: ProjectApiKey[] }> {
      return request<{ apiKeys: ProjectApiKey[] }>(`/projects/${projectId}/cicd/keys`);
    },
    createKey(
      projectId: string,
      input: CreateProjectApiKeyInput
    ): Promise<CreateProjectApiKeyResponse> {
      return request<CreateProjectApiKeyResponse>(`/projects/${projectId}/cicd/keys`, {
        method: 'POST',
        body: input,
      });
    },
    revokeKey(projectId: string, keyId: string): Promise<void> {
      return request<void>(`/projects/${projectId}/cicd/keys/${keyId}`, { method: 'DELETE' });
    },
    listRuns(projectId: string, apiId: string): Promise<{ runs: CiCheckRun[] }> {
      return request<{ runs: CiCheckRun[] }>(`/projects/${projectId}/cicd/apis/${apiId}/runs`);
    },
  },
};
