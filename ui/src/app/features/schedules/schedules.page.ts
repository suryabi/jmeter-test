import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideClock, lucidePause, lucidePencil, lucidePlay, lucidePlus, lucideSparkles, lucideTrash2, lucideZap } from '@ng-icons/lucide';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';
import { HlmTooltipImports } from '@spartan-ng/helm/tooltip';
import { toast } from '@spartan-ng/helm/sonner';
import { catchError, filter, interval, of, startWith, switchMap } from 'rxjs';
import { toApiError } from '../../core/http/error.interceptor';
import { runStatusColor } from '../../core/runner/run-status';
import { Schedule } from '../../core/runner/runner.models';
import { RunnerService } from '../../core/runner/runner.service';
import { describeRecurrence } from '../../core/runner/utils/describe-recurrence';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { LoadError } from '../../shared/load-error/load-error.component';
import { StateBadge } from '../../shared/state-color/state-badge';

/**
 * Saved schedules. Each row has several inline actions, so this is a card list rather than <app-data-grid>
 * (whose row menu fits single-action tables).
 */
@Component({
  selector: 'app-schedules-page',
  imports: [
    DatePipe,
    RouterLink,
    NgIcon,
    TranslatePipe,
    HlmButtonImports,
    HlmSpinnerImports,
    HlmTooltipImports,
    LoadError,
    StateBadge,
  ],
  providers: [
    provideIcons({ lucideClock, lucidePause, lucidePencil, lucidePlay, lucidePlus, lucideSparkles, lucideTrash2, lucideZap }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid gap-6">
      <header class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight">{{ 'schedules.title' | translate }}</h1>
          <p class="text-muted-foreground max-w-3xl text-sm">{{ 'schedules.subtitle' | translate }}</p>
        </div>
        <a hlmBtn routerLink="/schedules/new"><ng-icon name="lucidePlus" /> {{ 'schedules.new' | translate }}</a>
      </header>

      @if (error()) {
        <app-load-error [message]="error()" [retryable]="false" />
      }

      <section class="grid gap-3">
        <p class="text-muted-foreground text-xs">
          {{ 'schedules.polling' | translate: { count: schedules().length } }}
        </p>
        @if (loading()) {
          <div class="text-muted-foreground flex items-center gap-2 py-8 text-sm">
            <hlm-spinner class="size-5" /> {{ 'schedules.loading' | translate }}
          </div>
        } @else {
          @for (s of schedules(); track s.id) {
            <article
              class="bg-card grid gap-3 rounded-lg border p-4 md:grid-cols-[1fr_auto] md:items-center"
              [class.opacity-60]="!s.enabled"
            >
              <div class="grid gap-2">
                <div class="flex flex-wrap items-center gap-2">
                  <ng-icon name="lucideClock" class="text-muted-foreground" />
                  <span class="font-medium">{{ s.label || ('schedules.unnamed' | translate) }}</span>
                  <span class="bg-muted rounded px-1.5 py-0.5 font-mono text-xs">{{ s.planFile.replace('.jmx', '') }}</span>
                  @if (!s.enabled) {
                    <app-state-badge color="gray">{{ 'schedules.paused' | translate }}</app-state-badge>
                  }
                </div>
                <dl class="text-muted-foreground grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
                  <div>
                    <dt class="text-xs">{{ 'schedules.recurrence' | translate }}</dt>
                    <dd class="text-foreground">{{ recurrence(s) }}</dd>
                    @if (s.rules.length) {
                      <dd class="flex items-center gap-1 text-xs">
                        <ng-icon name="lucideSparkles" size="12" />
                        {{ 'schedules.computedFields' | translate: { count: s.rules.length } }}
                      </dd>
                    }
                  </div>
                  <div>
                    <dt class="text-xs">{{ 'schedules.nextRun' | translate }}</dt>
                    <dd class="text-foreground">{{ s.nextRunAt ? (s.nextRunAt | date: 'MMM d, h:mm a') : '—' }}</dd>
                  </div>
                  <div>
                    <dt class="text-xs">{{ 'schedules.lastRun' | translate }}</dt>
                    <dd class="text-foreground flex flex-wrap items-center gap-2">
                      @if (s.lastRunAt) {
                        @if (s.lastRunId) {
                          <a class="underline decoration-dotted" [routerLink]="['/runs', s.lastRunId]">
                            {{ s.lastRunAt | date: 'MMM d, h:mm a' }}
                          </a>
                        } @else {
                          {{ s.lastRunAt | date: 'MMM d, h:mm a' }}
                        }
                        @if (s.lastRunStatus) {
                          <app-state-badge [color]="statusColor(s.lastRunStatus)" dot>{{ s.lastRunStatus }}</app-state-badge>
                        }
                      } @else {
                        —
                      }
                    </dd>
                  </div>
                </dl>
              </div>
              <div class="flex gap-2 md:justify-end">
                <a
                  hlmBtn
                  variant="outline"
                  size="icon-sm"
                  [routerLink]="['/schedules', s.id, 'edit']"
                  [hlmTooltip]="'schedules.edit' | translate"
                  [attr.aria-label]="'schedules.edit' | translate"
                >
                  <ng-icon name="lucidePencil" />
                </a>
                <button
                  hlmBtn
                  variant="outline"
                  size="icon-sm"
                  (click)="toggleEnabled(s)"
                  [hlmTooltip]="(s.enabled ? 'schedules.pause' : 'schedules.resume') | translate"
                  [attr.aria-label]="(s.enabled ? 'schedules.pause' : 'schedules.resume') | translate"
                >
                  <ng-icon [name]="s.enabled ? 'lucidePause' : 'lucidePlay'" />
                </button>
                <button
                  hlmBtn
                  variant="outline"
                  size="icon-sm"
                  [disabled]="runningNowId() === s.id"
                  (click)="runNow(s)"
                  [hlmTooltip]="'schedules.runNow' | translate"
                  [attr.aria-label]="'schedules.runNow' | translate"
                >
                  @if (runningNowId() === s.id) {
                    <hlm-spinner class="size-4" />
                  } @else {
                    <ng-icon name="lucideZap" />
                  }
                </button>
                <button
                  hlmBtn
                  variant="destructive"
                  size="icon-sm"
                  (click)="deleteSchedule(s)"
                  [hlmTooltip]="'schedules.delete' | translate"
                  [attr.aria-label]="'schedules.delete' | translate"
                >
                  <ng-icon name="lucideTrash2" />
                </button>
              </div>
            </article>
          } @empty {
            <div class="text-muted-foreground rounded-lg border border-dashed p-10 text-center">
              <ng-icon name="lucideClock" size="32" />
              <p class="mt-2 text-sm">{{ 'schedules.empty' | translate }}</p>
              <p class="text-xs">{{ 'schedules.emptyHint' | translate }}</p>
            </div>
          }
        }
      </section>
    </div>
  `,
})
export class SchedulesPage implements OnInit {
  private readonly runner = inject(RunnerService);
  private readonly confirm = inject(ConfirmService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly schedules = signal<Schedule[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly runningNowId = signal<string | null>(null);
  protected readonly statusColor = runStatusColor;

  ngOnInit(): void {
    interval(10000)
      .pipe(
        startWith(0),
        switchMap(() => this.runner.listSchedules(true).pipe(catchError(() => of(null)))),
        filter((res): res is { schedules: Schedule[] } => res !== null),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ schedules }) => {
        this.schedules.set(schedules);
        this.loading.set(false);
      });
  }

  protected recurrence(s: Schedule): string {
    return describeRecurrence(s.recurrence, (key, params) => this.translate.instant(key, params) as string);
  }

  protected toggleEnabled(schedule: Schedule): void {
    this.error.set('');
    this.runner.updateSchedule(schedule.id, { enabled: !schedule.enabled }).subscribe({
      next: ({ schedule: updated }) => this.schedules.update((list) => list.map((s) => (s.id === updated.id ? updated : s))),
      error: (err: unknown) => this.error.set(toApiError(err).message),
    });
  }

  protected runNow(schedule: Schedule): void {
    this.error.set('');
    this.runningNowId.set(schedule.id);
    this.runner.runScheduleNow(schedule.id).subscribe({
      next: () => {
        this.runningNowId.set(null);
        toast.success(this.translate.instant('schedules.started', { name: this.name(schedule) }) as string);
      },
      error: (err: unknown) => {
        this.runningNowId.set(null);
        this.error.set(toApiError(err).message);
      },
    });
  }

  protected deleteSchedule(schedule: Schedule): void {
    const name = this.name(schedule);
    this.confirm
      .ask({
        title: 'schedules.deleteTitle',
        message: 'schedules.deleteMessage',
        params: { name },
        confirmLabel: 'common.delete',
        destructive: true,
      })
      .pipe(filter(Boolean))
      .subscribe(() => {
        this.error.set('');
        this.runner.deleteSchedule(schedule.id).subscribe({
          next: () => {
            this.schedules.update((list) => list.filter((s) => s.id !== schedule.id));
            toast.success(this.translate.instant('schedules.deleted', { name }) as string);
          },
          error: (err: unknown) => this.error.set(toApiError(err).message),
        });
      });
  }

  private name(schedule: Schedule): string {
    return schedule.label || schedule.id.substring(0, 8);
  }
}
