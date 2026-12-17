import { Routes } from '@angular/router';
import { page } from './core/routing/route-data';
import { ShellComponent } from './layout/shell/shell.component';

/**
 * The shell is the parent route; every child is lazy (loadComponent). Titles and breadcrumbs are i18n keys.
 * Paths match the previous UI, so old links such as `#/runs/<id>` keep working.
 */
export const routes: Routes = [
  {
    path: '',
    component: ShellComponent,
    children: [
      {
        ...page('', 'nav.dashboard', () => import('./features/runs/runs.page').then((m) => m.RunsPage)),
        pathMatch: 'full',
      },
      page('create', 'nav.newRun', () => import('./features/create-run/create-run.page').then((m) => m.CreateRunPage)),
      page('plans', 'nav.plans', () => import('./features/plans/plans.page').then((m) => m.PlansPage)),
      page('plans/:planFile/insights', 'insights.pageTitle', () =>
        import('./features/plans/plan-insights.page').then((m) => m.PlanInsightsPage),
      ),
      page('schedules', 'nav.schedules', () => import('./features/schedules/schedules.page').then((m) => m.SchedulesPage)),
      page('schedules/new', 'scheduleEdit.newTitle', () =>
        import('./features/schedules/schedule-edit.page').then((m) => m.ScheduleEditPage),
      ),
      page('schedules/:id/edit', 'scheduleEdit.editTitle', () =>
        import('./features/schedules/schedule-edit.page').then((m) => m.ScheduleEditPage),
      ),
      page('runs/:id', 'runDetail.title', () => import('./features/run-detail/run-detail.page').then((m) => m.RunDetailPage)),
      { path: 'dashboard', pathMatch: 'full', redirectTo: '' },
      page('**', 'notFound.title', () => import('./shared/not-found/not-found.page').then((m) => m.NotFoundPage)),
    ],
  },
];
