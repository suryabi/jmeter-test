import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { catchError, throwError } from 'rxjs';

/** An error with a human-readable message taken from the backend's `{ error }` body. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof HttpErrorResponse) {
    const body = err.error as { error?: string; details?: unknown } | string | null;
    const msg =
      (typeof body === 'object' && body?.error) ||
      (typeof body === 'string' && body) ||
      (err.status === 0 ? 'Cannot reach the server' : `${err.status} ${err.statusText}`);
    return new ApiError(msg, err.status, typeof body === 'object' ? body?.details : undefined);
  }
  return new ApiError(err instanceof Error ? err.message : String(err), 0);
}

/** Normalises every HTTP failure into an ApiError so components can show `error.message`. */
export const errorInterceptor: HttpInterceptorFn = (req, next) =>
  next(req).pipe(catchError((e: unknown) => throwError(() => toApiError(e))));
