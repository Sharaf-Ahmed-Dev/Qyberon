// Common queue names and job data types for BullMQ background jobs.

export const QUEUE_NAMES = {
  DIFF_COMPARISONS: 'qyberon-diff-comparisons',
  COMPATIBILITY_RUNS: 'qyberon-compatibility-runs',
} as const;

export const DIFF_COMPARISON_JOB_NAME = 'run-diff-comparison';
export const COMPATIBILITY_RUN_JOB_NAME = 'run-compatibility-check';

export interface DiffComparisonJobData {
  comparisonId: string;
  apiServiceId: string;
  baseVersionId: string;
  targetVersionId: string;
  userId: string;
}

export interface CompatibilityRunJobData {
  runId: string;
  suiteId: string;
  apiServiceId: string;
  apiVersionId: string;
  comparisonId: string | null;
  userId: string;
}
