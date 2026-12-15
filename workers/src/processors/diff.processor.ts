import { ConnectionOptions, Job, Worker } from 'bullmq';
import { getPrismaClient } from '../db/prisma';
import {
  createWorkerOasdiffRunner,
  FindingSeverityName,
  RawOasdiffFinding,
  SpecFormatName,
  WorkerOasdiffRunner,
} from '../lib/oasdiff';
import { QUEUE_NAMES } from '../lib/redis';

export interface DiffComparisonJobData {
  comparisonId: string;
  apiServiceId: string;
  baseVersionId: string;
  targetVersionId: string;
  userId: string;
}

export interface DiffSummary {
  totalChanges: number;
  breakingCount: number;
  warningCount: number;
  infoCount: number;
  hasBreakingChanges: boolean;
}

export interface WorkerVersionRecord {
  id: string;
  specFormat: SpecFormatName;
  rawSpecContent: string;
}

export interface DiffJobRepository {
  markRunning(comparisonId: string): Promise<void>;
  findVersions(
    apiServiceId: string,
    baseVersionId: string,
    targetVersionId: string
  ): Promise<{ baseVersion: WorkerVersionRecord | null; targetVersion: WorkerVersionRecord | null }>;
  saveCompleted(
    comparisonId: string,
    summary: DiffSummary,
    findings: Array<{
      severity: FindingSeverityName;
      changeType: string;
      endpointPath: string;
      httpMethod: string;
      description: string;
    }>
  ): Promise<void>;
  markFailed(comparisonId: string, errorMessage: string): Promise<void>;
}

export interface DiffProcessorDependencies {
  repository?: DiffJobRepository;
  oasdiffRunner?: WorkerOasdiffRunner;
}

function buildDiffSummary(findings: RawOasdiffFinding[]): DiffSummary {
  let breakingCount = 0;
  let warningCount = 0;
  let infoCount = 0;

  for (const finding of findings) {
    if (finding.severity === 'BREAKING') {
      breakingCount += 1;
    } else if (finding.severity === 'WARNING') {
      warningCount += 1;
    } else {
      infoCount += 1;
    }
  }

  return {
    totalChanges: findings.length,
    breakingCount,
    warningCount,
    infoCount,
    hasBreakingChanges: breakingCount > 0,
  };
}

function createPrismaDiffJobRepository(): DiffJobRepository {
  return {
    async markRunning(comparisonId: string): Promise<void> {
      await getPrismaClient().diffComparison.update({
        where: { id: comparisonId },
        data: { status: 'RUNNING' },
      });
    },

    async findVersions(apiServiceId, baseVersionId, targetVersionId) {
      const prisma = getPrismaClient();
      const [baseVersion, targetVersion] = await Promise.all([
        prisma.apiVersion.findFirst({
          where: { id: baseVersionId, apiServiceId },
          select: { id: true, specFormat: true, rawSpecContent: true },
        }),
        prisma.apiVersion.findFirst({
          where: { id: targetVersionId, apiServiceId },
          select: { id: true, specFormat: true, rawSpecContent: true },
        }),
      ]);
      return { baseVersion, targetVersion };
    },

    async saveCompleted(comparisonId, summary, findings): Promise<void> {
      const prisma = getPrismaClient();
      await prisma.$transaction(async (tx) => {
        await tx.impactFinding.deleteMany({ where: { comparisonId } });
        if (findings.length > 0) {
          await tx.impactFinding.createMany({
            data: findings.map((item) => ({
              comparisonId,
              severity: item.severity,
              changeType: item.changeType,
              endpointPath: item.endpointPath,
              httpMethod: item.httpMethod,
              description: item.description,
            })),
          });
        }
        await tx.diffComparison.update({
          where: { id: comparisonId },
          data: {
            status: 'COMPLETED',
            summaryJson: {
              totalChanges: summary.totalChanges,
              breakingCount: summary.breakingCount,
              warningCount: summary.warningCount,
              infoCount: summary.infoCount,
              hasBreakingChanges: summary.hasBreakingChanges,
            },
          },
        });
      });
    },

    async markFailed(comparisonId: string, errorMessage: string): Promise<void> {
      await getPrismaClient().diffComparison.update({
        where: { id: comparisonId },
        data: {
          status: 'FAILED',
          summaryJson: { error: errorMessage },
        },
      });
    },
  };
}

// Process a queued diff comparison job: PENDING -> RUNNING -> COMPLETED (or FAILED).
export async function processDiffComparisonJob(
  data: DiffComparisonJobData,
  dependencies: DiffProcessorDependencies = {}
): Promise<DiffSummary> {
  const repository = dependencies.repository ?? createPrismaDiffJobRepository();
  const oasdiffRunner = dependencies.oasdiffRunner ?? createWorkerOasdiffRunner();

  await repository.markRunning(data.comparisonId);

  try {
    const { baseVersion, targetVersion } = await repository.findVersions(
      data.apiServiceId,
      data.baseVersionId,
      data.targetVersionId
    );

    if (!baseVersion || !targetVersion) {
      throw new Error('Base or target API version not found for comparison job');
    }

    const rawFindings = await oasdiffRunner.runDiff(
      baseVersion.rawSpecContent,
      targetVersion.rawSpecContent,
      {
        baseFormat: baseVersion.specFormat,
        targetFormat: targetVersion.specFormat,
      }
    );

    const summary = buildDiffSummary(rawFindings);
    await repository.saveCompleted(data.comparisonId, summary, rawFindings);

    console.info(
      JSON.stringify({
        level: 'info',
        message: 'Diff comparison job completed',
        comparisonId: data.comparisonId,
        totalChanges: summary.totalChanges,
        breakingCount: summary.breakingCount,
        timestamp: new Date().toISOString(),
      })
    );

    return summary;
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : 'Unknown diff worker error';
    await repository.markFailed(data.comparisonId, errorMessage);

    console.error(
      JSON.stringify({
        level: 'error',
        message: 'Diff comparison job failed',
        comparisonId: data.comparisonId,
        error: errorMessage,
        timestamp: new Date().toISOString(),
      })
    );

    throw err;
  }
}

// Create the BullMQ Worker listening on the diff comparisons queue.
export function createDiffWorker(
  connection: ConnectionOptions,
  concurrency: number
): Worker<DiffComparisonJobData> {
  return new Worker<DiffComparisonJobData>(
    QUEUE_NAMES.DIFF_COMPARISONS,
    async (job: Job<DiffComparisonJobData>) => {
      await processDiffComparisonJob(job.data);
    },
    { connection, concurrency }
  );
}
