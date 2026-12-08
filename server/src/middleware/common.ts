import type { NextFunction, Request, Response } from 'express';
import { ZodError, type ZodType } from 'zod';
import type { ServerConfig } from '../config.ts';
import { ApiError } from '../errors.ts';

/** Small request logger so `npm run dev:api` is readable during development. */
export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - started) / 1_000_000;
    console.log(
      `${req.method.padEnd(6)} ${res.statusCode} ${req.originalUrl} ${ms.toFixed(1)}ms`
    );
  });
  next();
}

export function requireApiKey(config: ServerConfig) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!config.apiKey) {
      next();
      return;
    }
    const provided = req.header('x-api-key');
    if (provided !== config.apiKey) {
      next(new ApiError(401, 'UNAUTHORIZED', 'A valid x-api-key header is required.'));
      return;
    }
    next();
  };
}

/** Parses and replaces `req.body` so handlers only see validated data. */
export function validateBody<T>(schema: ZodType<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      next(toApiError(result.error));
      return;
    }
    req.body = result.data;
    next();
  };
}

export function parseWith<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value ?? {});
  if (!result.success) throw toApiError(result.error);
  return result.data;
}

function toApiError(error: ZodError): ApiError {
  const details = error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
  return new ApiError(422, 'VALIDATION_ERROR', details[0]?.message ?? 'Invalid request.', details);
}

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new ApiError(404, 'NOT_FOUND', `No API route matches ${req.method} ${req.originalUrl}.`));
}

export function errorHandler(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (error instanceof ApiError) {
    res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
        details: error.details ?? null,
      },
    });
    return;
  }
  if (error instanceof ZodError) {
    const apiError = toApiError(error);
    res.status(apiError.status).json({
      error: { code: apiError.code, message: apiError.message, details: apiError.details },
    });
    return;
  }
  console.error('[api] unhandled error:', error);
  res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on the server.', details: null },
  });
}

/** Express 5 forwards rejected promises automatically; this keeps handlers terse. */
export type Handler = (req: Request, res: Response, next: NextFunction) => unknown | Promise<unknown>;
