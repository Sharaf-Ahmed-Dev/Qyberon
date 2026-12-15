import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { getWorkerEnv } from '../config/env';

const MAX_OASDIFF_BUFFER_BYTES = 10 * 1024 * 1024;

export type SpecFormatName = 'YAML' | 'JSON';
export type FindingSeverityName = 'BREAKING' | 'WARNING' | 'INFO';

export interface RawOasdiffFinding {
  changeType: string;
  severity: FindingSeverityName;
  endpointPath: string;
  httpMethod: string;
  description: string;
}

export interface WorkerOasdiffRunner {
  runDiff(
    baseSpec: string,
    targetSpec: string,
    options?: { baseFormat?: SpecFormatName; targetFormat?: SpecFormatName }
  ): Promise<RawOasdiffFinding[]>;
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

function mapLevelToSeverity(level: number): FindingSeverityName {
  if (level === 3) {
    return 'BREAKING';
  }
  if (level === 2) {
    return 'WARNING';
  }
  return 'INFO';
}

function parseOasdiffOutput(stdout: string): RawOasdiffFinding[] {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) {
    return [];
  }

  const parsedJson: unknown = JSON.parse(trimmed);
  const validated = oasdiffOutputSchema.parse(parsedJson);

  return validated.map((item) => ({
    changeType: item.id,
    severity: mapLevelToSeverity(item.level),
    endpointPath: item.path && item.path.trim().length > 0 ? item.path.trim() : '/',
    httpMethod:
      item.operation && item.operation.trim().length > 0
        ? item.operation.trim().toUpperCase()
        : 'ALL',
    description: item.text,
  }));
}

function execFileAsync(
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

// Execute oasdiff safely via execFile (no shell) using isolated UUID temp files.
export function createWorkerOasdiffRunner(): WorkerOasdiffRunner {
  return {
    async runDiff(baseSpec, targetSpec, options = {}): Promise<RawOasdiffFinding[]> {
      const env = getWorkerEnv();
      const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'qyberon-worker-oasdiff-'));
      const baseExt = options.baseFormat === 'JSON' ? 'json' : 'yaml';
      const targetExt = options.targetFormat === 'JSON' ? 'json' : 'yaml';
      const baseFilePath = path.join(tempDir, `${crypto.randomUUID()}.${baseExt}`);
      const targetFilePath = path.join(tempDir, `${crypto.randomUUID()}.${targetExt}`);

      try {
        await Promise.all([
          fs.writeFile(baseFilePath, baseSpec, { encoding: 'utf8', mode: 0o600 }),
          fs.writeFile(targetFilePath, targetSpec, { encoding: 'utf8', mode: 0o600 }),
        ]);

        const { stdout } = await execFileAsync(
          env.OASDIFF_PATH,
          ['changelog', baseFilePath, targetFilePath, '--format', 'json'],
          {
            timeout: env.OASDIFF_TIMEOUT_MS,
            maxBuffer: MAX_OASDIFF_BUFFER_BYTES,
            shell: false,
            windowsHide: true,
          }
        );

        return parseOasdiffOutput(stdout);
      } finally {
        await fs.rm(tempDir, { recursive: true, force: true });
      }
    },
  };
}
