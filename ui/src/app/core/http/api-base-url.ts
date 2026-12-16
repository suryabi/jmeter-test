import { InjectionToken } from '@angular/core';

/**
 * Base URL for backend calls. Relative on purpose: it resolves against <base href>, which app-host rewrites to
 * /<context>/ at runtime, and `ng serve` proxies api/* to the local backend (proxy.conf.json).
 */
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => 'api',
});

/** Joins the base URL and a path without doubling slashes: apiUrl('api', 'items/1') → 'api/items/1'. */
export function apiUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}
