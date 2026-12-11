import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

// Custom error class so we can throw errors with a specific HTTP status and code
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(message: string, statusCode = 500, code = 'INTERNAL_ERROR', details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

interface ErrorResponseBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

// Check if the user sent broken JSON in the request body
function isMalformedJsonError(err: unknown): err is SyntaxError & { status: number } {
  return (
    err instanceof SyntaxError &&
    'status' in err &&
    typeof (err as { status?: unknown }).status === 'number' &&
    (err as { status: number }).status === 400 &&
    'body' in err
  );
}

// Catch any URL that does not match our routes and send a 404 error
export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404, 'NOT_FOUND'));
}

// Central error handler: formats all errors into one clean JSON response
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    const body: ErrorResponseBody = {
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    };
    res.status(err.statusCode).json(body);
    return;
  }

  if (err instanceof ZodError) {
    const body: ErrorResponseBody = {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      },
    };
    res.status(400).json(body);
    return;
  }

  if (isMalformedJsonError(err)) {
    const body: ErrorResponseBody = {
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body',
      },
    };
    res.status(400).json(body);
    return;
  }

  const message = err instanceof Error ? err.message : 'Unknown internal error';
  console.error(
    JSON.stringify({
      level: 'error',
      message: 'Unhandled server error',
      method: req.method,
      path: req.originalUrl,
      error: message,
      timestamp: new Date().toISOString(),
    })
  );

  const body: ErrorResponseBody = {
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred',
    },
  };
  res.status(500).json(body);
}
