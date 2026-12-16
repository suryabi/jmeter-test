import { ActivatedRouteSnapshot } from '@angular/router';
import { buildCrumbs } from './breadcrumbs.component';

function snap(path: string, breadcrumb: string | undefined, child: ActivatedRouteSnapshot | null) {
  return {
    url: path ? [{ path }] : [],
    data: breadcrumb ? { breadcrumb } : {},
    firstChild: child,
  } as unknown as ActivatedRouteSnapshot;
}

describe('buildCrumbs', () => {
  it('collects translation keys along the active route chain', () => {
    const root = snap('', undefined, snap('', undefined, snap('plans', 'nav.plans', null)));
    expect(buildCrumbs(root)).toEqual([{ label: 'nav.plans', url: '/plans' }]);
  });

  it('skips duplicate labels from parent/child routes', () => {
    const root = snap('', undefined, snap('plans', 'nav.plans', snap('abc', 'nav.plans', null)));
    expect(buildCrumbs(root)).toEqual([{ label: 'nav.plans', url: '/plans' }]);
  });
});
