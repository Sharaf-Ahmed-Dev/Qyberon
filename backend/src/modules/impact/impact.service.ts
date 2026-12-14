import { getPrismaClient } from '../../db/prisma';
import { AppError } from '../../middleware/errorHandler';
import { ComparisonResult, ImpactFindingRecord } from '../changes/changes.service';
import { FindingSeverityName } from '../changes/oasdiff.runner';

export interface ApiSubscriptionRecord {
  dependencyId: string;
  consumerServiceId: string;
  consumerName: string;
  ownerTeam: string;
  contactEmail: string;
  httpMethod: string;
  endpointPath: string;
  notes: string | null;
}

export interface MatchedDependencyImpact {
  dependencyId: string;
  httpMethod: string;
  endpointPath: string;
  notes: string | null;
  hasBreakingChanges: boolean;
  findings: ImpactFindingRecord[];
}

export interface ImpactedConsumerReport {
  consumerId: string;
  name: string;
  ownerTeam: string;
  contactEmail: string;
  highestSeverity: FindingSeverityName;
  breakingCount: number;
  warningCount: number;
  infoCount: number;
  affectedDependencies: MatchedDependencyImpact[];
}

export interface ComparisonImpactReport {
  comparisonId: string;
  apiServiceId: string;
  summary: {
    totalFindings: number;
    breakingFindings: number;
    affectedConsumersCount: number;
    totalAffectedSubscriptions: number;
  };
  impactedConsumers: ImpactedConsumerReport[];
  unmappedBreakingFindings: ImpactFindingRecord[];
}

export interface ImpactRepository {
  projectBelongsToUser(projectId: string, userId: string): Promise<boolean>;
  apiBelongsToProject(apiId: string, projectId: string): Promise<boolean>;
  findComparisonWithFindings(
    comparisonId: string,
    apiServiceId: string
  ): Promise<ComparisonResult | null>;
  findApiSubscriptions(apiServiceId: string): Promise<ApiSubscriptionRecord[]>;
}

export interface ImpactService {
  analyzeComparisonImpact(
    userId: string,
    projectId: string,
    apiId: string,
    comparisonId: string
  ): Promise<ComparisonImpactReport>;
}

export interface ImpactServiceDependencies {
  impactRepository?: ImpactRepository;
}

function normalizePath(endpointPath: string): string {
  return endpointPath.trim().replace(/\/+$/, '') || '/';
}

function normalizeMethod(httpMethod: string): string {
  return httpMethod.trim().toUpperCase();
}

// Checks whether an API change matches a consumer's endpoint using its path and HTTP method.
export function doesFindingMatchSubscription(
  finding: Pick<ImpactFindingRecord, 'endpointPath' | 'httpMethod'>,
  subscription: Pick<ApiSubscriptionRecord, 'endpointPath' | 'httpMethod'>
): boolean {
  if (normalizePath(finding.endpointPath) !== normalizePath(subscription.endpointPath)) {
    return false;
  }

  const findingMethod = normalizeMethod(finding.httpMethod);
  const subscriptionMethod = normalizeMethod(subscription.httpMethod);

  return (
    findingMethod === 'ALL' ||
    subscriptionMethod === 'ALL' ||
    findingMethod === subscriptionMethod
  );
}

const SEVERITY_RANK: Record<FindingSeverityName, number> = {
  BREAKING: 3,
  WARNING: 2,
  INFO: 1,
};

function getHighestSeverity(severities: FindingSeverityName[]): FindingSeverityName {
  if (severities.includes('BREAKING')) {
    return 'BREAKING';
  }
  if (severities.includes('WARNING')) {
    return 'WARNING';
  }
  return 'INFO';
}

// Creates the database repository to get API changes and the consumers using each API.
function createPrismaImpactRepository(): ImpactRepository {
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

    async findComparisonWithFindings(
      comparisonId: string,
      apiServiceId: string
    ): Promise<ComparisonResult | null> {
      const found = await getPrismaClient().diffComparison.findFirst({
        where: { id: comparisonId, apiServiceId },
        include: {
          findings: {
            orderBy: { createdAt: 'asc' },
          },
        },
      });

      if (!found) {
        return null;
      }

      const { findings, ...comparison } = found;
      return { comparison, findings };
    },

    async findApiSubscriptions(apiServiceId: string): Promise<ApiSubscriptionRecord[]> {
      const rows = await getPrismaClient().endpointDependency.findMany({
        where: { apiServiceId },
        include: {
          consumerService: {
            select: {
              id: true,
              name: true,
              ownerTeam: true,
              contactEmail: true,
            },
          },
        },
        orderBy: [{ consumerService: { name: 'asc' } }, { endpointPath: 'asc' }],
      });

      return rows.map((row) => ({
        dependencyId: row.id,
        consumerServiceId: row.consumerService.id,
        consumerName: row.consumerService.name,
        ownerTeam: row.consumerService.ownerTeam,
        contactEmail: row.consumerService.contactEmail,
        httpMethod: row.httpMethod,
        endpointPath: row.endpointPath,
        notes: row.notes,
      }));
    },
  };
}

// Creates the service that checks how API changes affect registered consumers.
export function createImpactService(
  dependencies: ImpactServiceDependencies = {}
): ImpactService {
  const repository = dependencies.impactRepository ?? createPrismaImpactRepository();

  return {
    async analyzeComparisonImpact(
      userId: string,
      projectId: string,
      apiId: string,
      comparisonId: string
    ): Promise<ComparisonImpactReport> {
      const hasProjectAccess = await repository.projectBelongsToUser(projectId, userId);
      if (!hasProjectAccess) {
        throw new AppError('Project not found', 404, 'PROJECT_NOT_FOUND');
      }

      const apiExistsInProject = await repository.apiBelongsToProject(apiId, projectId);
      if (!apiExistsInProject) {
        throw new AppError('API service not found', 404, 'API_NOT_FOUND');
      }

      const comparisonResult = await repository.findComparisonWithFindings(comparisonId, apiId);
      if (!comparisonResult) {
        throw new AppError('Diff comparison not found', 404, 'COMPARISON_NOT_FOUND');
      }

      const subscriptions = await repository.findApiSubscriptions(apiId);
      const { findings } = comparisonResult;

      const matchedFindingIds = new Set<string>();
      const consumerMap = new Map<
        string,
        {
          consumerId: string;
          name: string;
          ownerTeam: string;
          contactEmail: string;
          uniqueFindings: Map<string, ImpactFindingRecord>;
          affectedDependencies: MatchedDependencyImpact[];
        }
      >();

      let totalAffectedSubscriptions = 0;

      for (const subscription of subscriptions) {
        const matchedFindings = findings.filter((finding) =>
          doesFindingMatchSubscription(finding, subscription)
        );

        if (matchedFindings.length === 0) {
          continue;
        }

        totalAffectedSubscriptions += 1;
        for (const finding of matchedFindings) {
          matchedFindingIds.add(finding.id);
        }

        let consumerEntry = consumerMap.get(subscription.consumerServiceId);
        if (!consumerEntry) {
          consumerEntry = {
            consumerId: subscription.consumerServiceId,
            name: subscription.consumerName,
            ownerTeam: subscription.ownerTeam,
            contactEmail: subscription.contactEmail,
            uniqueFindings: new Map(),
            affectedDependencies: [],
          };
          consumerMap.set(subscription.consumerServiceId, consumerEntry);
        }

        for (const finding of matchedFindings) {
          consumerEntry.uniqueFindings.set(finding.id, finding);
        }

        consumerEntry.affectedDependencies.push({
          dependencyId: subscription.dependencyId,
          httpMethod: subscription.httpMethod,
          endpointPath: subscription.endpointPath,
          notes: subscription.notes,
          hasBreakingChanges: matchedFindings.some((item) => item.severity === 'BREAKING'),
          findings: matchedFindings,
        });
      }

      const impactedConsumers: ImpactedConsumerReport[] = Array.from(consumerMap.values())
        .map((entry) => {
          const unique = Array.from(entry.uniqueFindings.values());
          const breakingCount = unique.filter((item) => item.severity === 'BREAKING').length;
          const warningCount = unique.filter((item) => item.severity === 'WARNING').length;
          const infoCount = unique.filter((item) => item.severity === 'INFO').length;

          return {
            consumerId: entry.consumerId,
            name: entry.name,
            ownerTeam: entry.ownerTeam,
            contactEmail: entry.contactEmail,
            highestSeverity: getHighestSeverity(unique.map((item) => item.severity)),
            breakingCount,
            warningCount,
            infoCount,
            affectedDependencies: entry.affectedDependencies,
          };
        })
        .sort((a, b) => {
          const rankDiff = SEVERITY_RANK[b.highestSeverity] - SEVERITY_RANK[a.highestSeverity];
          return rankDiff !== 0 ? rankDiff : a.name.localeCompare(b.name);
        });

      const breakingFindings = findings.filter((item) => item.severity === 'BREAKING');
      const unmappedBreakingFindings = breakingFindings.filter(
        (item) => !matchedFindingIds.has(item.id)
      );

      return {
        comparisonId,
        apiServiceId: apiId,
        summary: {
          totalFindings: findings.length,
          breakingFindings: breakingFindings.length,
          affectedConsumersCount: impactedConsumers.length,
          totalAffectedSubscriptions,
        },
        impactedConsumers,
        unmappedBreakingFindings,
      };
    },
  };
}
