import crypto from 'node:crypto';
import { parse as parseYaml } from 'yaml';
import { AppError } from '../../middleware/errorHandler';

export const MAX_SPEC_BYTES = 2 * 1024 * 1024;

export type SpecFormatName = 'YAML' | 'JSON';

const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const;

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

export interface ParsedOpenApiResult {
  specHash: string;
  metadata: OpenApiMetadata;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Sort all object keys so specs with the same content always generate the same hash.
function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }

  if (isPlainObject(value)) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonicalizeValue(value[key]);
    }
    return sorted;
  }

  return value;
}

function parseRawContent(rawSpecContent: string, specFormat: SpecFormatName): Record<string, unknown> {
  if (rawSpecContent.trim().length === 0) {
    throw new AppError('Specification content cannot be empty', 400, 'EMPTY_SPEC_CONTENT');
  }

  if (Buffer.byteLength(rawSpecContent, 'utf8') > MAX_SPEC_BYTES) {
    throw new AppError(
      'Specification content exceeds the maximum allowed size of 2 MB',
      400,
      'SPEC_TOO_LARGE'
    );
  }

  let parsed: unknown;
  try {
    if (specFormat === 'JSON') {
      parsed = JSON.parse(rawSpecContent);
    } else {
      // limit YAML aliases to prevent large or harmful YAML input from using too much memory.
      parsed = parseYaml(rawSpecContent, { maxAliasCount: 50 });
    }
  } catch {
    throw new AppError(`Invalid ${specFormat} syntax in OpenAPI specification`, 400, 'INVALID_SPEC_SYNTAX');
  }

  if (!isPlainObject(parsed)) {
    throw new AppError(
      'OpenAPI specification root must be a valid object',
      400,
      'INVALID_OPENAPI_SPEC'
    );
  }

  return parsed;
}

function validateOpenApiStructure(doc: Record<string, unknown>): {
  openapiVersion: string;
  title: string;
  apiSpecVersion: string;
  paths: Record<string, unknown>;
} {
  if (typeof doc.swagger === 'string') {
    throw new AppError(
      `Swagger ${doc.swagger} is not supported; please upload an OpenAPI 3.0 or 3.1 specification`,
      400,
      'UNSUPPORTED_OPENAPI_VERSION'
    );
  }

  if (
    typeof doc.openapi !== 'string' ||
    (!doc.openapi.startsWith('3.0.') && !doc.openapi.startsWith('3.1.')) ||
    !/^3\.(0|1)\.\d+/.test(doc.openapi)
  ) {
    throw new AppError(
      'Missing or unsupported OpenAPI version; expected an OpenAPI 3.0.x or 3.1.x specification',
      400,
      'INVALID_OPENAPI_VERSION'
    );
  }

  if (!isPlainObject(doc.info)) {
    throw new AppError('OpenAPI specification must include an info object', 400, 'INVALID_OPENAPI_SPEC');
  }

  const title = typeof doc.info.title === 'string' ? doc.info.title.trim() : '';
  const apiSpecVersion = typeof doc.info.version === 'string' ? doc.info.version.trim() : '';

  if (!title || !apiSpecVersion) {
    throw new AppError(
      'OpenAPI info object must include non-empty title and version strings',
      400,
      'INVALID_OPENAPI_SPEC'
    );
  }

  if (!isPlainObject(doc.paths)) {
    throw new AppError(
      'OpenAPI specification must include a paths object',
      400,
      'INVALID_OPENAPI_SPEC'
    );
  }

  return {
    openapiVersion: doc.openapi,
    title,
    apiSpecVersion,
    paths: doc.paths,
  };
}

function extractOperations(paths: Record<string, unknown>): OpenApiOperationMetadata[] {
  const operations: OpenApiOperationMetadata[] = [];

  for (const [path, pathItem] of Object.entries(paths)) {
    if (!isPlainObject(pathItem)) {
      continue;
    }

    for (const method of HTTP_METHODS) {
      const operation = pathItem[method];
      if (!isPlainObject(operation)) {
        continue;
      }

      const operationId =
        typeof operation.operationId === 'string' && operation.operationId.trim().length > 0
          ? operation.operationId.trim()
          : null;
      const summary =
        typeof operation.summary === 'string' && operation.summary.trim().length > 0
          ? operation.summary.trim()
          : null;

      operations.push({
        method: method.toUpperCase(),
        path,
        operationId,
        summary,
      });
    }
  }

  return operations;
}

function countSchemas(doc: Record<string, unknown>): number {
  if (!isPlainObject(doc.components) || !isPlainObject(doc.components.schemas)) {
    return 0;
  }

  return Object.keys(doc.components.schemas).length;
}

// Parse the YAML or JSON spec, check that it is valid, create its hash, and extract its summary details.
export function parseAndValidateOpenApiSpec(
  rawSpecContent: string,
  specFormat: SpecFormatName
): ParsedOpenApiResult {
  const doc = parseRawContent(rawSpecContent, specFormat);
  const { openapiVersion, title, apiSpecVersion, paths } = validateOpenApiStructure(doc);

  const normalizedJson = JSON.stringify(canonicalizeValue(doc));
  const specHash = crypto.createHash('sha256').update(normalizedJson, 'utf8').digest('hex');

  const operations = extractOperations(paths);
  const schemaCount = countSchemas(doc);

  return {
    specHash,
    metadata: {
      openapiVersion,
      title,
      apiSpecVersion,
      endpointCount: operations.length,
      schemaCount,
      operations,
    },
  };
}
