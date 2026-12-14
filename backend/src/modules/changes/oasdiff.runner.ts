import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { getEnv } from '../../config/env';
import { AppError } from '../../middleware/errorHandler';
import { SpecFormatName } from '../specifications/specifications.parser';

const MAX_OASDIFF_BUFFER_BYTES = 10 * 1024 * 1024;

export type FindingSeverityName = 'BREAKING' | 'WARNING' | 'INFO';

export interface RawOasdiffFinding {
  changeType: string;
  severity: FindingSeverityName;
  endpointPath: string;
  httpMethod: string;
  description: string;
  level: number;
}

export interface RunDiffOptions {
  baseFormat?: SpecFormatName;
  targetFormat?: SpecFormatName;
}

export interface OasdiffRunner {
  runDiff(
    baseSpec: string,
    targetSpec: string,
    options?: RunDiffOptions
  ): Promise<RawOasdiffFinding[]>;
}

export type ExecFileRunner = (
  file: string,
  args: string[],
  options: { timeout: number; maxBuffer: number; shell: false; windowsHide: boolean }
) => Promise<{ stdout: string; stderr: string }>;

export interface CliOasdiffRunnerOptions {
  binaryPath?: string;
  timeoutMs?: number;
  execFileFn?: ExecFileRunner;
}

const oasdiffItemSchema = z.object({
  id: z.string().trim().min(1).default('unknown-change'),
  text: z.string().trim().min(1).default('API specification change detected'),
  level: z.number().int().default(1),
  operation: z.string().optional(),
  path: z.string().optional(),
});

const oasdiffOutputSchema = z.union([
  z.null().transform(() => [] as z.infer<typeof oasdiffItemSchema>[]),
  z.array(oasdiffItemSchema),
]);

// Convert oasdiff severity levels (3=error, 2=warning, 1=info) into QYBERON severity types.
export function mapOasdiffLevelToSeverity(level: number): FindingSeverityName {
  if (level === 3) {
    return 'BREAKING';
  }
  if (level === 2) {
    return 'WARNING';
  }
  return 'INFO';
}

// Read and check the JSON output returned by `oasdiff changelog --format json`.
export function parseOasdiffJsonOutput(stdout: string): RawOasdiffFinding[] {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) {
    return [];
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(trimmed);
  } catch {
    throw new AppError('Failed to parse oasdiff comparison output', 502, 'OASDIFF_OUTPUT_INVALID');
  }

  const validated = oasdiffOutputSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new AppError(
      'Unexpected data format returned by oasdiff comparison',
      502,
      'OASDIFF_OUTPUT_INVALID'
    );
  }

  return validated.data.map((item) => ({
    changeType: item.id,
    severity: mapOasdiffLevelToSeverity(item.level),
    endpointPath: item.path && item.path.trim().length > 0 ? item.path.trim() : '/',
    httpMethod:
      item.operation && item.operation.trim().length > 0
        ? item.operation.trim().toUpperCase()
        : 'ALL',
    description: item.text,
    level: item.level,
  }));
}

function defaultExecFileRunner(
  file: string,
  args: string[],
  options: { timeout: number; maxBuffer: number; shell: false; windowsHide: boolean }
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(file, args, options, (error, stdout, stderr) => {
      if (error) {
        reject(error);
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

function getFileExtension(format: SpecFormatName | undefined): string {
  return format === 'JSON' ? 'json' : 'yaml';
}

function toAppErrorFromExecFailure(err: unknown): AppError {
  if (err instanceof AppError) {
    return err;
  }

  const execErr = err as NodeJS.ErrnoException & { killed?: boolean; signal?: string };

  if (execErr.code === 'ENOENT') {
    return new AppError('oasdiff CLI binary was not found on the server', 502, 'OASDIFF_NOT_FOUND');
  }

  if (execErr.killed === true || execErr.code === 'ETIMEDOUT' || execErr.signal === 'SIGTERM') {
    return new AppError('oasdiff comparison timed out', 504, 'OASDIFF_TIMEOUT');
  }

  const message = err instanceof Error ? err.message : 'Unknown CLI execution error';
  console.warn(
    JSON.stringify({
      level: 'warn',
      message: 'oasdiff execution failed',
      error: message,
      timestamp: new Date().toISOString(),
    })
  );

  return new AppError('oasdiff comparison failed', 502, 'OASDIFF_EXECUTION_FAILED');
}

// Create the default runner to execute oasdiff without a shell and use temporary files with unique names.
export function createCliOasdiffRunner(options: CliOasdiffRunnerOptions = {}): OasdiffRunner {
  const execFileFn = options.execFileFn ?? defaultExecFileRunner;

  return {
    async runDiff(
      baseSpec: string,
      targetSpec: string,
      runOptions: RunDiffOptions = {}
    ): Promise<RawOasdiffFinding[]> {
      const binaryPath = options.binaryPath ?? getEnv().OASDIFF_PATH;
      const timeoutMs = options.timeoutMs ?? getEnv().OASDIFF_TIMEOUT_MS;

      const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'qyberon-oasdiff-'));
      const baseFilePath = path.join(
        tempDir,
        `${crypto.randomUUID()}.${getFileExtension(runOptions.baseFormat)}`
      );
      const targetFilePath = path.join(
        tempDir,
        `${crypto.randomUUID()}.${getFileExtension(runOptions.targetFormat)}`
      );

      try {
        await Promise.all([
          fs.writeFile(baseFilePath, baseSpec, { encoding: 'utf8', mode: 0o600 }),
          fs.writeFile(targetFilePath, targetSpec, { encoding: 'utf8', mode: 0o600 }),
        ]);

        const args = ['changelog', baseFilePath, targetFilePath, '--format', 'json'];
        const { stdout } = await execFileFn(binaryPath, args, {
          timeout: timeoutMs,
          maxBuffer: MAX_OASDIFF_BUFFER_BYTES,
          shell: false,
          windowsHide: true,
        });

        return parseOasdiffJsonOutput(stdout);
      } catch (err: unknown) {
        throw toAppErrorFromExecFailure(err);
      } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
      }
    },
  };
}
