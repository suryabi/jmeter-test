import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRouteSnapshot, NavigationEnd, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { HlmBreadcrumbImports } from '@spartan-ng/helm/breadcrumb';
import { filter, map, startWith } from 'rxjs';

export interface Crumb {
  label: string;
  url: string;
}

/** Builds crumbs from `data.breadcrumb` (translation keys) on the active route chain. */
export function buildCrumbs(root: ActivatedRouteSnapshot | null): Crumb[] {
  const crumbs: Crumb[] = [];
  let route: ActivatedRouteSnapshot | null = root;
  let url = '';
  while (route) {
    const segs = (route.url ?? []).map((s) => s.path).join('/');
    if (segs) url += `/${segs}`;
    const label = route.data?.['breadcrumb'] as string | undefined;
    if (label && crumbs.at(-1)?.label !== label) crumbs.push({ label, url: url || '/' });
    route = route.firstChild;
  }
  return crumbs;
}

@Component({
  selector: 'app-breadcrumbs',
  imports: [HlmBreadcrumbImports, RouterLink, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav hlmBreadcrumb>
      <ol hlmBreadcrumbList>
        <li hlmBreadcrumbItem>
          <a hlmBreadcrumbLink routerLink="/">{{ 'app.title' | translate }}</a>
        </li>
        @for (c of crumbs(); track c.url; let last = $last) {
          <li hlmBreadcrumbSeparator></li>
          <li hlmBreadcrumbItem>
            @if (last) {
              <span hlmBreadcrumbPage>{{ c.label | translate }}</span>
            } @else {
              <a hlmBreadcrumbLink [routerLink]="c.url">{{ c.label | translate }}</a>
            }
          </li>
        }
      </ol>
    </nav>
  `,
})
export class Breadcrumbs {
  private readonly router = inject(Router);
  protected readonly crumbs = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      startWith(null),
      map(() => buildCrumbs(this.router.routerState.snapshot.root)),
    ),
    { initialValue: [] as Crumb[] },
  );
}
