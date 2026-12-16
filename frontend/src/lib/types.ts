// Shared TypeScript contracts matching the QYBERON Express backend JSON responses.

export interface ApiErrorDetail {
  path: string;
  message: string;
}

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[] | unknown;
  };
}

// --- Authentication ---

export interface User {
  id: string;
  email: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthResponse {
  user: User;
  accessToken: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
}

// --- Projects & Registered APIs ---

export interface Project {
  id: string;
  name: string;
  description: string | null;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProjectInput {
  name: string;
  description?: string;
}

export interface UpdateProjectInput {
  name?: string;
  description?: string | null;
}

export type EnvironmentType = 'DEV' | 'STAGING' | 'PROD';

export interface ApiEnvironment {
  id: string;
  apiServiceId: string;
  name: EnvironmentType;
  baseUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApiService {
  id: string;
  projectId: string;
  name: string;
  basePath: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  environments: ApiEnvironment[];
}

export interface CreateApiInput {
  name: string;
  basePath: string;
  description?: string;
}

export interface UpdateApiInput {
  name?: string;
  basePath?: string;
  description?: string | null;
}

// --- OpenAPI Specifications & Versions ---

export type SpecFormat = 'YAML' | 'JSON';

export interface OpenApiOperationMetadata {
  method: string;
  path: string;
  operationId: string | null;
  summary: string | null;
}

export interface OpenApiMetadata {
  openapiVersion: string;
  title: string;
  apiSpecVersion: string;
  endpointCount: number;
  schemaCount: number;
  operations: OpenApiOperationMetadata[];
}

export interface ApiVersion {
  id: string;
  apiServiceId: string;
  versionTag: string;
  specFormat: SpecFormat;
  rawSpecContent?: string;
  specHash: string;
  createdAt: string;
  metadata?: OpenApiMetadata;
}

export interface ApiSpecification {
  version: ApiVersion & { rawSpecContent: string };
  metadata: OpenApiMetadata;
}

export interface UploadSpecificationInput {
  versionTag: string;
  specFormat: SpecFormat;
  rawSpecContent: string;
}

export interface VersionComparisonPair {
  baseVersion: ApiVersion & { rawSpecContent: string; metadata: OpenApiMetadata };
  targetVersion: ApiVersion & { rawSpecContent: string; metadata: OpenApiMetadata };
}

// --- Change Detection & oasdiff Findings ---

export type DiffStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';
export type FindingSeverity = 'BREAKING' | 'WARNING' | 'INFO';

export interface DiffSummary {
  totalChanges: number;
  breakingCount: number;
  warningCount: number;
  infoCount: number;
  hasBreakingChanges: boolean;
  error?: string;
}

export interface DiffComparison {
  id: string;
  apiServiceId: string;
  baseVersionId: string;
  targetVersionId: string;
  status: DiffStatus;
  summaryJson: DiffSummary | null;
  createdAt: string;
}

export interface DiffFinding {
  id: string;
  comparisonId: string;
  severity: FindingSeverity;
  changeType: string;
  endpointPath: string;
  httpMethod: string;
  description: string;
  createdAt: string;
}

export interface DiffComparisonReport {
  comparison: DiffComparison;
  findings: DiffFinding[];
  queued?: boolean;
}

// --- Consumers & Blast-Radius Impact ---

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export interface ConsumerDependency {
  id: string;
  consumerServiceId: string;
  apiServiceId: string;
  httpMethod: string;
  endpointPath: string;
  notes: string | null;
  createdAt: string;
}

export interface Consumer {
  id: string;
  projectId: string;
  name: string;
  ownerTeam: string;
  contactEmail: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  dependencies?: ConsumerDependency[];
}

export interface CreateConsumerInput {
  name: string;
  ownerTeam: string;
  contactEmail: string;
  description?: string;
}

export interface AddDependencyInput {
  apiServiceId: string;
  httpMethod: HttpMethod;
  endpointPath: string;
  notes?: string;
}

export interface MatchedDependencyImpact {
  dependencyId: string;
  httpMethod: string;
  endpointPath: string;
  notes: string | null;
  hasBreakingChanges: boolean;
  findings: DiffFinding[];
}

export interface ImpactedConsumerReport {
  consumerId: string;
  name: string;
  ownerTeam: string;
  contactEmail: string;
  highestSeverity: FindingSeverity;
  breakingCount: number;
  warningCount: number;
  infoCount: number;
  affectedDependencies: MatchedDependencyImpact[];
}

export interface ConsumerImpact {
  comparisonId: string;
  apiServiceId: string;
  summary: {
    totalFindings: number;
    breakingFindings: number;
    affectedConsumersCount: number;
    totalAffectedSubscriptions: number;
  };
  impactedConsumers: ImpactedConsumerReport[];
  unmappedBreakingFindings: DiffFinding[];
}

// --- Automated Compatibility Testing ---

export type CompatibilityRunStatus = 'PENDING' | 'RUNNING' | 'PASSED' | 'FAILED' | 'ERROR';

export interface RequiredEndpointRule {
  httpMethod: HttpMethod;
  endpointPath: string;
  expectedStatusCodes?: number[];
}

export interface CompatibilityRules {
  failOnBreaking: boolean;
  failOnWarning: boolean;
  requiredEndpoints: RequiredEndpointRule[];
}

export interface CompatibilitySuite {
  id: string;
  apiServiceId: string;
  name: string;
  description: string | null;
  consumerServiceId: string | null;
  rulesJson: CompatibilityRules;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCompatibilitySuiteInput {
  name: string;
  description?: string;
  consumerServiceId?: string;
  rules?: Partial<CompatibilityRules>;
}

export interface CompatibilityCheckResultItem {
  ruleType: 'REQUIRED_ENDPOINT' | 'NO_BREAKING_CHANGES' | 'NO_WARNING_CHANGES';
  passed: boolean;
  message: string;
  endpointPath?: string;
  httpMethod?: string;
  details?: unknown;
}

export interface CompatibilityRunSummary {
  totalChecks: number;
  passedChecks: number;
  failedChecks: number;
  requiredEndpointCount: number;
  evaluatedFindingsCount: number;
  breakingFindingsCount: number;
  warningFindingsCount: number;
  consumerScoped: boolean;
  queued?: boolean;
  error?: string;
}

export interface CompatibilityRun {
  id: string;
  suiteId: string;
  apiServiceId: string;
  apiVersionId: string;
  comparisonId: string | null;
  status: CompatibilityRunStatus;
  summaryJson: CompatibilityRunSummary;
  resultsJson: { checks: CompatibilityCheckResultItem[] };
  executedAt: string;
}

// --- Live Endpoint Monitoring ---

export type MonitorCheckStatus = 'UP' | 'DOWN' | 'TIMEOUT' | 'ERROR';

export interface ApiMonitor {
  id: string;
  apiServiceId: string;
  name: string;
  environment: EnvironmentType;
  endpointPath: string;
  httpMethod: string;
  expectedStatusCode: number;
  timeoutMs: number;
  intervalSeconds: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMonitorInput {
  name: string;
  environment: EnvironmentType;
  endpointPath?: string;
  httpMethod?: HttpMethod;
  expectedStatusCode?: number;
  timeoutMs?: number;
  intervalSeconds?: number;
  isActive?: boolean;
}

export interface MonitorCheckResult {
  id: string;
  targetId: string;
  apiServiceId: string;
  status: MonitorCheckStatus;
  httpStatusCode: number | null;
  responseTimeMs: number;
  errorMessage: string | null;
  checkedAt: string;
}

// --- Webhook Notifications ---

export type NotificationEventType = 'BREAKING_CHANGE' | 'COMPATIBILITY_FAILED' | 'MONITOR_DOWN';
export type NotificationStatus = 'SENT' | 'FAILED';

export interface NotificationChannel {
  id: string;
  projectId: string;
  name: string;
  webhookUrl: string;
  eventTypes: NotificationEventType[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateNotificationChannelInput {
  name: string;
  webhookUrl: string;
  eventTypes: NotificationEventType[];
  isActive?: boolean;
}

export interface NotificationDelivery {
  id: string;
  channelId: string;
  projectId: string;
  eventType: string;
  payloadJson: Record<string, unknown>;
  status: NotificationStatus;
  httpStatusCode: number | null;
  errorMessage: string | null;
  sentAt: string;
}

// --- GitHub Actions CI/CD Integration ---

export type CiCheckDecision = 'PASS' | 'WARN' | 'FAIL';

export interface ProjectApiKey {
  id: string;
  projectId: string;
  name: string;
  keyPrefix: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreateProjectApiKeyInput {
  name: string;
  expiresInDays?: number;
}

export interface CreateProjectApiKeyResponse {
  apiKey: ProjectApiKey;
  rawKey: string;
}

export interface CiCheckRunSummary {
  totalChanges: number;
  breakingCount: number;
  warningCount: number;
  infoCount: number;
  impactedConsumersCount: number;
  suitesEvaluated: number;
  suitesFailed: number;
  repository?: string;
}

export interface CiCheckRun {
  id: string;
  projectId: string;
  apiServiceId: string;
  apiKeyId: string | null;
  baseVersionTag: string;
  decision: CiCheckDecision;
  branch: string | null;
  commitSha: string | null;
  pullRequestNumber: number | null;
  summaryJson: CiCheckRunSummary;
  createdAt: string;
}
