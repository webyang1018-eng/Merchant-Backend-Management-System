export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INSUFFICIENT_STOCK'
  | 'INVALID_TRANSITION'
  | 'PROMO_INVALID'
  | 'INSUFFICIENT_FUNDS'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'INTERNAL_ERROR';

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details?: unknown;

  constructor(status: number, code: ApiErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static notFound(resource: string, id: string): ApiError {
    return new ApiError(404, 'NOT_FOUND', `${resource} "${id}" was not found.`);
  }

  static validation(message: string, details?: unknown): ApiError {
    return new ApiError(422, 'VALIDATION_ERROR', message, details);
  }

  static conflict(message: string): ApiError {
    return new ApiError(409, 'CONFLICT', message);
  }

  static insufficientStock(message: string, details?: unknown): ApiError {
    return new ApiError(409, 'INSUFFICIENT_STOCK', message, details);
  }

  static invalidTransition(message: string, details?: unknown): ApiError {
    return new ApiError(409, 'INVALID_TRANSITION', message, details);
  }

  static promoInvalid(message: string, details?: unknown): ApiError {
    return new ApiError(422, 'PROMO_INVALID', message, details);
  }

  static insufficientFunds(message: string, details?: unknown): ApiError {
    return new ApiError(422, 'INSUFFICIENT_FUNDS', message, details);
  }
}
