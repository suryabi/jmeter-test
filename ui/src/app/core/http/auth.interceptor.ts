import { HttpInterceptorFn } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';

/** Holds the bearer token for API calls (in memory only; never persisted or logged). */
@Injectable({ providedIn: 'root' })
export class AuthTokenStore {
  readonly token = signal<string | null>(null);
}

/** Adds `Authorization: Bearer …` to relative (same-origin) requests when a token is set. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(AuthTokenStore).token();
  const sameOrigin = !/^[a-z][a-z0-9+.-]*:\/\//i.test(req.url);
  if (!token || !sameOrigin || req.headers.has('Authorization')) return next(req);
  return next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
};
