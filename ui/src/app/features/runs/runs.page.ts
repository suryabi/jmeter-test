import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideArrowRight,
  lucideCircleCheck,
  lucideCircleX,
  lucideFilterX,
  lucideLoader,
  lucideSearch,
  lucideZap,
} from '@ng-icons/lucide';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { toast } from '@spartan-ng/helm/sonner';
import { catchError, filter, interval, of, startWith, switchMap } from 'rxjs';
import { toApiError } from '../../core/http/error.interceptor';
import { runDurationMs, runStatusColor, shortId } from '../../core/runner/run-status';
import { RunSummary } from '../../core/runner/runner.models';
import { RunnerService } from '../../core/runner/runner.service';
import { displayRunSource } from '../../core/runner/utils/display-run-source';
import { formatDurationMs } from '../../core/runner/utils/format-duration';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { DataGrid, GridColumn, GridRowAction } from '../../shared/data-grid/data-grid.component';
import { LoadError } from '../../shared/load-error/load-error.component';
import { StateBadge } from '../../shared/state-color/state-badge';

type StatusFilter = 'all' | 'succeeded' | 'failed' | 'running';

const planName = (file: string | null) => (file ? file.replace(/\.jmx$/i, '') : '—');

/** Dashboard: run counters, runs in progress, and the run history (polled every 3 s). */
@Component({
  selector: 'app-runs-page',
  imports: [
    DatePipe,
    RouterLink,
    NgIcon,
    TranslatePipe,
    HlmButtonImports,
    HlmInputImports,
    HlmSelectImports,
    DataGrid,
    LoadError,
    StateBadge,
  ],
  providers: [
    provideIcons({ lucideArrowRight, lucideCircleCheck, lucideCircleX, lucideFilterX, lucideLoader, lucideSearch, lucideZap }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid gap-6">
      <header class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight">{{ 'runs.title' | translate }}</h1>
          <p class="text-muted-foreground text-sm">{{ 'runs.subtitle' | translate }}</p>
        </div>
        <a hlmBtn routerLink="/create"><ng-icon name="lucideZap" /> {{ 'runs.new' | translate }}</a>
      </header>

      @if (error()) {
        <app-load-error [message]="error()" [retryable]="false" />
      }

      <!-- Counters -->
      <section class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        @for (tile of tiles(); track tile.key) {
          <div class="bg-card flex items-center gap-3 rounded-lg border p-4">
            <div class="grid size-10 place-items-center rounded-lg" [class]="tile.iconClass">
              <ng-icon [name]="tile.icon" size="20" [class.animate-spin]="tile.spin" />
            </div>
            <div class="grid">
              <span class="text-muted-foreground text-xs">{{ 'runs.kpi.' + tile.key | translate }}</span>
              <span class="text-2xl font-semibold tabular-nums">{{ tile.value }}</span>
              @if (tile.meta) {
                <span class="text-muted-foreground truncate text-xs">{{ tile.meta }}</span>
              }
            </div>
          </div>
        }
      </section>

      <!-- Running now -->
      @for (run of runningRuns(); track run.id) {
        <section class="border-state-blue-border bg-state-blue-surface flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
          <div class="flex min-w-0 items-center gap-3">
            <ng-icon name="lucideLoader" size="22" class="text-state-blue-badge-fg animate-spin" />
            <div class="min-w-0">
              <div class="text-state-blue-badge-fg text-xs font-medium tracking-wide uppercase">{{ 'runs.runningNow' | translate }}</div>
              <div class="truncate font-medium">{{ run.label || ('runs.unnamed' | translate) }}</div>
              <div class="text-muted-foreground flex flex-wrap gap-x-2 text-xs">
                <span class="font-mono">{{ plan(run.planFile) }}</span>
                <span>{{ source(run.source) }}</span>
                <span>{{ 'runs.startedAt' | translate: { time: (run.startedAt | date: 'shortTime') } }}</span>
                <span>{{ duration(run) }}</span>
              </div>
            </div>
          </div>
          <a hlmBtn size="sm" [routerLink]="['/runs', run.id]">
            {{ 'runs.watch' | translate }} <ng-icon name="lucideArrowRight" />
          </a>
        </section>
      }

      <!-- History -->
      <section class="grid gap-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-base font-semibold">{{ 'runs.history' | translate }}</h2>
            <p class="text-muted-foreground text-xs">
              {{ 'runs.historyMeta' | translate: { shown: filteredRuns().length, total: runs().length } }}
            </p>
          </div>
          <app-state-badge color="blue" dot>{{ 'runs.polling' | translate }}</app-state-badge>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <div class="relative min-w-60 flex-1">
            <ng-icon name="lucideSearch" class="text-muted-foreground absolute top-1/2 left-2.5 -translate-y-1/2" />
            <input
              hlmInput
              class="ps-8"
              [placeholder]="'runs.search' | translate"
              [value]="searchTerm()"
              (input)="searchTerm.set($any($event.target).value)"
            />
          </div>
          <hlm-select class="w-44" [value]="statusFilter()" (valueChange)="setStatus($event)">
            <hlm-select-trigger class="w-full"><hlm-select-value /></hlm-select-trigger>
            <hlm-select-content *hlmSelectPortal>
              @for (s of statusOptions; track s) {
                <hlm-select-item [value]="s">{{ 'runs.status.' + s | translate }}</hlm-select-item>
              }
            </hlm-select-content>
          </hlm-select>
          <hlm-select class="w-52" [value]="planFilter()" (valueChange)="setPlan($event)">
            <hlm-select-trigger class="w-full"><hlm-select-value /></hlm-select-trigger>
            <hlm-select-content *hlmSelectPortal>
              <hlm-select-item value="">{{ 'runs.allPlans' | translate }}</hlm-select-item>
              @for (file of planFiles(); track file) {
                <hlm-select-item [value]="file">{{ plan(file) }}</hlm-select-item>
              }
            </hlm-select-content>
          </hlm-select>
          @if (hasActiveFilters()) {
            <button hlmBtn variant="outline" size="sm" (click)="clearFilters()">
              <ng-icon name="lucideFilterX" /> {{ 'runs.clearFilters' | translate }}
            </button>
          }
        </div>

        <app-data-grid
          [columns]="columns"
          [rows]="filteredRuns()"
          [loading]="loading()"
          [actions]="actions"
          [emptyText]="runs().length ? 'runs.noMatch' : 'runs.empty'"
          (rowAction)="onRowAction($event.action, $event.row)"
        />
      </section>
    </div>
  `,
})
export class RunsPage implements OnInit {
  private readonly runner = inject(RunnerService);
  private readonly router = inject(Router);
  private readonly confirm = inject(ConfirmService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly runs = signal<RunSummary[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly searchTerm = signal('');
  protected readonly statusFilter = signal<StatusFilter>('all');
  protected readonly planFilter = signal('');
  protected readonly statusOptions: StatusFilter[] = ['all', 'succeeded', 'failed', 'running'];

  protected readonly planFiles = computed(() =>
    [...new Set(this.runs().map((run) => run.planFile).filter((f): f is string => !!f))].sort(),
  );

  protected readonly filteredRuns = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const status = this.statusFilter();
    const plan = this.planFilter();
    return this.runs().filter((run) => {
      if (status === 'failed' && run.status !== 'failed' && run.status !== 'cancelled') return false;
      if (status !== 'all' && status !== 'failed' && run.status !== status) return false;
      if (plan && run.planFile !== plan) return false;
      return !term || `${run.label ?? ''} ${run.id}`.toLowerCase().includes(term);
    });
  });

  protected readonly hasActiveFilters = computed(
    () => !!this.searchTerm().trim() || this.statusFilter() !== 'all' || !!this.planFilter(),
  );
  protected readonly runningRuns = computed(() => this.runs().filter((r) => r.status === 'running'));

  protected readonly tiles = computed(() => {
    const runs = this.runs();
    const total = runs.length;
    const succeeded = runs.filter((r) => r.status === 'succeeded').length;
    const failed = runs.filter((r) => r.status === 'failed' || r.status === 'cancelled').length;
    const running = this.runningRuns().length;
    const latest = runs[0];
    const rate = total ? Math.round((succeeded / total) * 100) : 0;
    return [
      { key: 'total', value: total, icon: 'lucideZap', iconClass: 'bg-primary/10 text-primary', spin: false, meta: '' },
      {
        key: 'succeeded',
        value: succeeded,
        icon: 'lucideCircleCheck',
        iconClass: 'bg-state-green-surface text-state-green-badge-fg',
        spin: false,
        meta: this.t('runs.kpi.rate', { rate }),
      },
      {
        key: 'failed',
        value: failed,
        icon: 'lucideCircleX',
        iconClass: 'bg-state-red-surface text-state-red-badge-fg',
        spin: false,
        meta: '',
      },
      {
        key: 'running',
        value: running,
        icon: 'lucideLoader',
        iconClass: 'bg-state-blue-surface text-state-blue-badge-fg',
        spin: running > 0,
        meta: latest ? this.t('runs.kpi.last', { label: latest.label || '—' }) : '',
      },
    ];
  });

  protected readonly columns: GridColumn<RunSummary>[] = [
    {
      id: 'label',
      header: 'runs.columns.run',
      cell: (r) => `${r.label || this.t('runs.unnamed')} · ${shortId(r.id)}`,
      sortable: true,
    },
    { id: 'plan', header: 'runs.columns.plan', cell: (r) => planName(r.planFile), sortable: true },
    { id: 'source', header: 'runs.columns.source', cell: (r) => displayRunSource(r.source) },
    { id: 'status', header: 'runs.columns.status', cell: (r) => r.status, stateColor: (r) => runStatusColor(r.status) },
    {
      id: 'started',
      header: 'runs.columns.started',
      cell: (r) => new Date(r.startedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
      sortable: true,
      sortValue: (r) => r.startedAt,
    },
    { id: 'duration', header: 'runs.columns.duration', cell: (r) => this.duration(r), width: '8rem' },
  ];

  protected readonly actions: GridRowAction[] = [
    { action: 'open', label: 'runs.open' },
    { action: 'reuse', label: 'runs.reuse' },
    { action: 'delete', label: 'common.delete', destructive: true },
  ];

  ngOnInit(): void {
    interval(3000)
      .pipe(
        startWith(0),
        switchMap(() =>
          this.runner.listRuns(true).pipe(
            catchError((err: unknown) => {
              this.error.set(toApiError(err).message);
              this.loading.set(false);
              return of(null);
            }),
          ),
        ),
        filter((res): res is { runs: RunSummary[] } => res !== null),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ runs }) => {
        this.error.set('');
        this.runs.set(runs);
        this.loading.set(false);
      });
  }

  protected plan = planName;
  protected source = displayRunSource;

  protected duration(run: RunSummary): string {
    const ms = runDurationMs(run);
    if (ms == null) return '—';
    const label = formatDurationMs(ms);
    return run.status === 'running' ? `${label}…` : label;
  }

  protected setStatus(value: unknown): void {
    if (typeof value === 'string') this.statusFilter.set(value as StatusFilter);
  }

  protected setPlan(value: unknown): void {
    this.planFilter.set(typeof value === 'string' ? value : '');
  }

  protected clearFilters(): void {
    this.searchTerm.set('');
    this.statusFilter.set('all');
    this.planFilter.set('');
  }

  protected onRowAction(action: string, run: RunSummary): void {
    if (action === 'open') void this.router.navigate(['/runs', run.id]);
    else if (action === 'reuse') void this.router.navigate(['/create'], { queryParams: { fromRun: run.id } });
    else if (action === 'delete') this.deleteRun(run);
  }

  private deleteRun(run: RunSummary): void {
    if (run.status === 'running') {
      toast.error(this.t('runs.stopFirst'));
      return;
    }
    const name = run.label || shortId(run.id);
    this.confirm
      .ask({
        title: 'runs.deleteTitle',
        message: 'runs.deleteMessage',
        params: { name },
        confirmLabel: 'common.delete',
        destructive: true,
      })
      .pipe(filter(Boolean))
      .subscribe(() => {
        this.runner.deleteRun(run.id).subscribe({
          next: () => {
            this.runs.update((list) => list.filter((r) => r.id !== run.id));
            toast.success(this.t('runs.deleted', { name }));
          },
          error: (err: unknown) => this.error.set(toApiError(err).message),
        });
      });
  }

  private t(key: string, params?: Record<string, unknown>): string {
    return this.translate.instant(key, params) as string;
  }
}
