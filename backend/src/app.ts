import cors from 'cors';
import express, { Express, Request, Response } from 'express';
import helmet from 'helmet';
import { checkDatabaseHealth } from './db/prisma';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { createApisRouter } from './modules/apis/apis.routes';
import { ApisService } from './modules/apis/apis.service';
import { createAuthRouter } from './modules/auth/auth.routes';
import { AuthService } from './modules/auth/auth.service';
import { createChangesRouter } from './modules/changes/changes.routes';
import { ChangesService } from './modules/changes/changes.service';
import { createCicdGateRouter, createCicdProjectRouter } from './modules/cicd/cicd.routes';
import { CicdService, createCicdService } from './modules/cicd/cicd.service';
import { createCompatibilityRouter } from './modules/compatibility/compatibility.routes';
import { CompatibilityService } from './modules/compatibility/compatibility.service';
import { createConsumersRouter } from './modules/consumers/consumers.routes';
import { ConsumersService } from './modules/consumers/consumers.service';
import { createImpactRouter } from './modules/impact/impact.routes';
import { ImpactService } from './modules/impact/impact.service';
import { createMonitoringRouter } from './modules/monitoring/monitoring.routes';
import { createMonitoringService, MonitoringService } from './modules/monitoring/monitoring.service';
import { createNotificationsRouter } from './modules/notifications/notifications.routes';
import {
  createNotificationsService,
  NotificationsService,
} from './modules/notifications/notifications.service';
import { createProjectsRouter } from './modules/projects/projects.routes';
import { ProjectsService } from './modules/projects/projects.service';
import { createSpecificationsRouter } from './modules/specifications/specifications.routes';
import { SpecificationsService } from './modules/specifications/specifications.service';
import { createVersionsRouter } from './modules/versions/versions.routes';
import { VersionsService } from './modules/versions/versions.service';

export interface HealthResponse {
  status: 'ok';
  service: 'qyberon-backend';
  timestamp: string;
}

export interface DatabaseHealthResponse {
  status: 'ok' | 'error';
  service: 'qyberon-backend';
  database: 'connected' | 'disconnected';
  timestamp: string;
}

export interface AppDependencies {
  checkDatabase?: () => Promise<boolean>;
  authService?: AuthService;
  projectsService?: ProjectsService;
  apisService?: ApisService;
  specificationsService?: SpecificationsService;
  versionsService?: VersionsService;
  changesService?: ChangesService;
  consumersService?: ConsumersService;
  impactService?: ImpactService;
  compatibilityService?: CompatibilityService;
  monitoringService?: MonitoringService;
  notificationsService?: NotificationsService;
  cicdService?: CicdService;
}

// Create the Express app. Allow a custom database check for testing.
export function createApp(dependencies: AppDependencies = {}): Express {
  const app = express();
  const checkDatabase = dependencies.checkDatabase ?? checkDatabaseHealth;

  app.use(helmet());
  app.use(cors());

  // Allow larger JSON files for API specs and CI checks so they can be validated properly.
  app.use(
    '/api/v1/projects/:projectId/apis/:apiId/specifications',
    express.json({ limit: '3mb' })
  );
  app.use('/api/v1/cicd/check', express.json({ limit: '3mb' }));
  app.use(express.json({ limit: '1mb' }));

  // Check if the backend server is running.
  app.get('/api/v1/health', (_req: Request, res: Response<HealthResponse>) => {
    res.status(200).json({
      status: 'ok',
      service: 'qyberon-backend',
      timestamp: new Date().toISOString(),
    });
  });

  // Check if the backend can connect to the PostgreSQL database.
  app.get('/api/v1/health/db', async (_req: Request, res: Response<DatabaseHealthResponse>) => {
    const isConnected = await checkDatabase();
    const statusCode = isConnected ? 200 : 503;

    res.status(statusCode).json({
      status: isConnected ? 'ok' : 'error',
      service: 'qyberon-backend',
      database: isConnected ? 'connected' : 'disconnected',
      timestamp: new Date().toISOString(),
    });
  });

  const notificationsService = dependencies.notificationsService ?? createNotificationsService();
  const monitoringService =
    dependencies.monitoringService ??
    createMonitoringService({
      onMonitorDown: async (projectId, payload) => {
        await notificationsService.dispatchProjectEvent(projectId, 'MONITOR_DOWN', payload);
      },
    });
  const cicdService =
    dependencies.cicdService ??
    createCicdService({
      onCiEvent: async (projectId, eventType, payload) => {
        await notificationsService.dispatchProjectEvent(projectId, eventType, payload);
      },
    });

  app.use('/api/v1/auth', createAuthRouter(dependencies.authService));
  app.use('/api/v1/projects', createProjectsRouter(dependencies.projectsService));
  app.use('/api/v1/projects/:projectId/apis', createApisRouter(dependencies.apisService));
  app.use(
    '/api/v1/projects/:projectId/apis/:apiId/specifications',
    createSpecificationsRouter(dependencies.specificationsService)
  );
  app.use(
    '/api/v1/projects/:projectId/apis/:apiId/versions',
    createVersionsRouter(dependencies.versionsService)
  );
  app.use(
    '/api/v1/projects/:projectId/apis/:apiId/changes/:comparisonId/impact',
    createImpactRouter(dependencies.impactService)
  );
  app.use(
    '/api/v1/projects/:projectId/apis/:apiId/changes',
    createChangesRouter(dependencies.changesService)
  );
  app.use(
    '/api/v1/projects/:projectId/consumers',
    createConsumersRouter(dependencies.consumersService)
  );
  app.use(
    '/api/v1/projects/:projectId/apis/:apiId/compatibility',
    createCompatibilityRouter(dependencies.compatibilityService)
  );
  app.use(
    '/api/v1/projects/:projectId/apis/:apiId/monitors',
    createMonitoringRouter(monitoringService)
  );
  app.use(
    '/api/v1/projects/:projectId/notifications',
    createNotificationsRouter(notificationsService)
  );
  app.use('/api/v1/projects/:projectId/cicd', createCicdProjectRouter(cicdService));
  app.use('/api/v1/cicd', createCicdGateRouter(cicdService));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const app = createApp();

export default app;