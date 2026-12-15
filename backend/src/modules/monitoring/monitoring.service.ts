import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../db/prisma';
import { AppError } from '../../middleware/errorHandler';
import { SsrfValidationOptions, validateSafeOutboundUrl } from '../../utils/ssrf';
import { EnvironmentName } from '../apis/apis.schema';
import { CreateMonitorTargetInput } from './monitoring.schema';

export type MonitorCheckStatusName = 'UP' | 'DOWN' | 'TIMEOUT' | 'ERROR';

export interface MonitorTargetRecord {
  id: string;
  apiServiceId: string;
  name: string;
  environment: EnvironmentName;
  endpointPath: string;
  httpMethod: string;
  expectedStatusCode: number;
  timeoutMs: number;
  intervalSeconds: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface MonitorCheckResultRecord {
  id: string;
  targetId: string;
  apiServiceId: string;
  status: MonitorCheckStatusName;
  httpStatusCode: number | null;
  responseTimeMs: number;
  errorMessage: string | null;
  checkedAt: Date;
}

export interface HttpProbeOutput {
  statusCode: number;
  responseTimeMs: number;
}

export type HttpProbeFn = (
  url: string,
  method: string,
  timeoutMs: number
) => Promise<HttpProbeOutput>;

export type MonitorDownNotifier = (
  projectId: string,
  payload: Record<string, unknown>
) => Promise<void>;

export interface MonitoringRepository {
  projectBelongsToUser(projectId: string, userId: string): Promise<boolean>;
  apiBelongsToProject(apiId: string, projectId: string): Promise<boolean>;
  findEnvironmentBaseUrl(apiServiceId: string, environment: EnvironmentName): Promise<string | null>;
  findMonitorByNameAndApi(
    apiServiceId: string,
    name: string
  ): Promise<MonitorTargetRecord | null>;
  createMonitor(data: {
    apiServiceId: string;
    name: string;
    environment: EnvironmentName;
    endpointPath: string;
    httpMethod: string;
    expectedStatusCode: number;
    timeoutMs: number;
    intervalSeconds: number;
    isActive: boolean;
  }): Promise<MonitorTargetRecord>;
  findAllMonitorsByApi(apiServiceId: string): Promise<MonitorTargetRecord[]>;
  findMonitorByIdAndApi(
    monitorId: string,
    apiServiceId: string
  ): Promise<MonitorTargetRecord | null>;
  deleteMonitor(monitorId: string): Promise<void>;
  createCheckResult(data: {
    targetId: string;
    apiServiceId: string;
    status: MonitorCheckStatusName;
    httpStatusCode: number | null;
    responseTimeMs: number;
    errorMessage: string | null;
  }): Promise<MonitorCheckResultRecord>;
  findCheckResultsByMonitor(
    targetId: string,
    apiServiceId: string
  ): Promise<MonitorCheckResultRecord[]>;
}

export interface MonitoringService {
  createMonitor(
    userId: string,
    projectId: string,
    apiId: string,
    input: CreateMonitorTargetInput
  ): Promise<MonitorTargetRecord>;
  listMonitors(userId: string, projectId: string, apiId: string): Promise<MonitorTargetRecord[]>;
  deleteMonitor(
    userId: string,
    projectId: string,
    apiId: string,
    monitorId: string
  ): Promise<void>;
  runMonitorCheck(
    userId: string,
    projectId: string,
    apiId: string,
    monitorId: string
  ): Promise<MonitorCheckResultRecord>;
  listCheckResults(
    userId: string,
    projectId: string,
    apiId: string,
    monitorId: string
  ): Promise<MonitorCheckResultRecord[]>;
}

export interface MonitoringServiceDependencies {
  monitoringRepository?: MonitoringRepository;
  httpProbe?: HttpProbeFn;
  ssrfOptions?: SsrfValidationOptions;
  onMonitorDown?: MonitorDownNotifier;
}

// Join the environment base URL and endpoint path without removing existing URL paths.
export function buildMonitorTargetUrl(baseUrl: string, endpointPath: string): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const cleanPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
  return `${cleanBase}${cleanPath}`;
}

async function defaultHttpProbe(
  url: string,
  method: string,
  timeoutMs: number
): Promise<HttpProbeOutput> {
  const startTime = performance.now();
  const response = await fetch(url, {
    method,
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });
  const responseTimeMs = Math.max(0, Math.round(performance.now() - startTime));

  return {
    statusCode: response.status,
    responseTimeMs,
  };
}

function isTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  const errWithCode = err as Error & { code?: string };
  return (
    err.name === 'TimeoutError' ||
    err.name === 'AbortError' ||
    errWithCode.code === 'ABORT_ERR'
  );
}

// Create a repository to save and get monitor details and check results using Prisma.
function createPrismaMonitoringRepository(): MonitoringRepository {
  return {
    async projectBelongsToUser(projectId: string, userId: string): Promise<boolean> {
      const project = await getPrismaClient().project.findFirst({
        where: { id: projectId, ownerId: userId },
        select: { id: true },
      });
      return project !== null;
    },

    async apiBelongsToProject(apiId: string, projectId: string): Promise<boolean> {
      const api = await getPrismaClient().apiService.findFirst({
        where: { id: apiId, projectId },
        select: { id: true },
      });
      return api !== null;
    },

    async findEnvironmentBaseUrl(
      apiServiceId: string,
      environment: EnvironmentName
    ): Promise<string | null> {
      const record = await getPrismaClient().apiEnvironment.findUnique({
        where: {
          apiServiceId_name: {
            apiServiceId,
            name: environment,
          },
        },
        select: { baseUrl: true },
      });
      return record ? record.baseUrl : null;
    },

    async findMonitorByNameAndApi(
      apiServiceId: string,
      name: string
    ): Promise<MonitorTargetRecord | null> {
      return getPrismaClient().monitorTarget.findFirst({
        where: { apiServiceId, name },
      });
    },

    async createMonitor(data): Promise<MonitorTargetRecord> {
      return getPrismaClient().monitorTarget.create({ data });
    },

    async findAllMonitorsByApi(apiServiceId: string): Promise<MonitorTargetRecord[]> {
      return getPrismaClient().monitorTarget.findMany({
        where: { apiServiceId },
        orderBy: { createdAt: 'desc' },
      });
    },

    async findMonitorByIdAndApi(
      monitorId: string,
      apiServiceId: string
    ): Promise<MonitorTargetRecord | null> {
      return getPrismaClient().monitorTarget.findFirst({
        where: { id: monitorId, apiServiceId },
      });
    },

    async deleteMonitor(monitorId: string): Promise<void> {
      await getPrismaClient().monitorTarget.delete({
        where: { id: monitorId },
      });
    },

    async createCheckResult(data): Promise<MonitorCheckResultRecord> {
      return getPrismaClient().monitorCheckResult.create({ data });
    },

    async findCheckResultsByMonitor(
      targetId: string,
      apiServiceId: string
    ): Promise<MonitorCheckResultRecord[]> {
      return getPrismaClient().monitorCheckResult.findMany({
        where: { targetId, apiServiceId },
        orderBy: { checkedAt: 'desc' },
      });
    },
  };
}

// Create the monitoring service.
// Check URLs for safety and send MONITOR_DOWN alerts when a monitor is not working.
export function createMonitoringService(
  dependencies: MonitoringServiceDependencies = {}
): MonitoringService {
  const repository = dependencies.monitoringRepository ?? createPrismaMonitoringRepository();
  const httpProbe = dependencies.httpProbe ?? defaultHttpProbe;
  const ssrfOptions = dependencies.ssrfOptions ?? {};
  const onMonitorDown = dependencies.onMonitorDown;

  async function ensureApiAccess(userId: string, projectId: string, apiId: string): Promise<void> {
    const hasProjectAccess = await repository.projectBelongsToUser(projectId, userId);
    if (!hasProjectAccess) {
      throw new AppError('Project not found', 404, 'PROJECT_NOT_FOUND');
    }

    const apiExistsInProject = await repository.apiBelongsToProject(apiId, projectId);
    if (!apiExistsInProject) {
      throw new AppError('API service not found', 404, 'API_NOT_FOUND');
    }
  }

  async function ensureMonitorAccess(
    userId: string,
    projectId: string,
    apiId: string,
    monitorId: string
  ): Promise<MonitorTargetRecord> {
    await ensureApiAccess(userId, projectId, apiId);

    const monitor = await repository.findMonitorByIdAndApi(monitorId, apiId);
    if (!monitor) {
      throw new AppError('Monitor target not found', 404, 'MONITOR_NOT_FOUND');
    }

    return monitor;
  }

  return {
    async createMonitor(
      userId: string,
      projectId: string,
      apiId: string,
      input: CreateMonitorTargetInput
    ): Promise<MonitorTargetRecord> {
      await ensureApiAccess(userId, projectId, apiId);

      const duplicate = await repository.findMonitorByNameAndApi(apiId, input.name);
      if (duplicate) {
        throw new AppError(
          'A monitor target with this name already exists for this API',
          409,
          'MONITOR_NAME_CONFLICT'
        );
      }

      try {
        return await repository.createMonitor({
          apiServiceId: apiId,
          name: input.name,
          environment: input.environment,
          endpointPath: input.endpointPath,
          httpMethod: input.httpMethod,
          expectedStatusCode: input.expectedStatusCode,
          timeoutMs: input.timeoutMs,
          intervalSeconds: input.intervalSeconds,
          isActive: input.isActive,
        });
      } catch (err: unknown) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new AppError(
            'A monitor target with this name already exists for this API',
            409,
            'MONITOR_NAME_CONFLICT'
          );
        }
        throw err;
      }
    },

    async listMonitors(
      userId: string,
      projectId: string,
      apiId: string
    ): Promise<MonitorTargetRecord[]> {
      await ensureApiAccess(userId, projectId, apiId);

      const monitors = await repository.findAllMonitorsByApi(apiId);
      return [...monitors].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    },

    async deleteMonitor(
      userId: string,
      projectId: string,
      apiId: string,
      monitorId: string
    ): Promise<void> {
      await ensureMonitorAccess(userId, projectId, apiId, monitorId);
      await repository.deleteMonitor(monitorId);
    },

    async runMonitorCheck(
      userId: string,
      projectId: string,
      apiId: string,
      monitorId: string
    ): Promise<MonitorCheckResultRecord> {
      const monitor = await ensureMonitorAccess(userId, projectId, apiId, monitorId);

      const baseUrl = await repository.findEnvironmentBaseUrl(apiId, monitor.environment);
      if (!baseUrl) {
        throw new AppError(
          `No ${monitor.environment} environment baseUrl is configured for this API`,
          400,
          'ENVIRONMENT_NOT_CONFIGURED'
        );
      }

      const targetUrl = buildMonitorTargetUrl(baseUrl, monitor.endpointPath);
      await validateSafeOutboundUrl(targetUrl, ssrfOptions);

      let status: MonitorCheckStatusName;
      let httpStatusCode: number | null = null;
      let responseTimeMs = 0;
      let errorMessage: string | null = null;

      const startTime = performance.now();
      try {
        const probeResult = await httpProbe(targetUrl, monitor.httpMethod, monitor.timeoutMs);
        httpStatusCode = probeResult.statusCode;
        responseTimeMs = probeResult.responseTimeMs;

        if (httpStatusCode === monitor.expectedStatusCode) {
          status = 'UP';
        } else {
          status = 'DOWN';
          errorMessage = `Expected HTTP ${monitor.expectedStatusCode}, received ${httpStatusCode}`;
        }
      } catch (err: unknown) {
        responseTimeMs = Math.max(0, Math.round(performance.now() - startTime));
        if (isTimeoutError(err)) {
          status = 'TIMEOUT';
          errorMessage = `Endpoint check timed out after ${monitor.timeoutMs}ms`;
        } else {
          status = 'ERROR';
          errorMessage = err instanceof Error ? err.message : 'Outbound HTTP probe failed';
        }
      }

      const savedResult = await repository.createCheckResult({
        targetId: monitor.id,
        apiServiceId: apiId,
        status,
        httpStatusCode,
        responseTimeMs,
        errorMessage,
      });

      if (status !== 'UP' && onMonitorDown) {
        await onMonitorDown(projectId, {
          monitorId: monitor.id,
          monitorName: monitor.name,
          apiServiceId: apiId,
          environment: monitor.environment,
          targetUrl,
          status,
          httpStatusCode,
          responseTimeMs,
          errorMessage,
          checkedAt: savedResult.checkedAt.toISOString(),
        }).catch((notifyErr: unknown) => {
          const message =
            notifyErr instanceof Error ? notifyErr.message : 'Notification dispatch failed';
          console.warn(
            JSON.stringify({
              level: 'warn',
              message: 'Failed to dispatch MONITOR_DOWN notification',
              monitorId: monitor.id,
              error: message,
              timestamp: new Date().toISOString(),
            })
          );
        });
      }

      return savedResult;
    },

    async listCheckResults(
      userId: string,
      projectId: string,
      apiId: string,
      monitorId: string
    ): Promise<MonitorCheckResultRecord[]> {
      await ensureMonitorAccess(userId, projectId, apiId, monitorId);

      const results = await repository.findCheckResultsByMonitor(monitorId, apiId);
      return [...results].sort((a, b) => b.checkedAt.getTime() - a.checkedAt.getTime());
    },
  };
}
