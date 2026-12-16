import { Route } from '@angular/router';

/** Route data used by the shell: `breadcrumb` is a translation key read by <app-breadcrumbs>. */
export interface AppRouteData {
  breadcrumb?: string;
}

/** `page('plans', 'nav.plans', () => import(...))` → lazy route whose title and breadcrumb use the same i18n key. */
export function page(path: string, key: string, loadComponent: NonNullable<Route['loadComponent']>): Route {
  const data: AppRouteData = { breadcrumb: key };
  return { path, title: key, data, loadComponent };
}
