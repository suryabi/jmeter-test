import { ChangeDetectionStrategy, Component, inject, OnInit, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArrowLeft } from '@ng-icons/lucide';
import { TranslatePipe } from '@ngx-translate/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';
import { toApiError } from '../../core/http/error.interceptor';
import { Schedule } from '../../core/runner/runner.models';
import { RunnerService } from '../../core/runner/runner.service';
import { LoadError } from '../../shared/load-error/load-error.component';
import { ScheduleSavePayload, StartRunFormComponent } from '../create-run/start-run-form.component';

/** New schedule (`schedules/new`) and edit schedule (`schedules/:id/edit`). */
@Component({
  selector: 'app-schedule-edit-page',
  imports: [RouterLink, NgIcon, TranslatePipe, HlmButtonImports, HlmSpinnerImports, LoadError, StartRunFormComponent],
  providers: [provideIcons({ lucideArrowLeft })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid gap-6">
      <div>
        <a hlmBtn variant="ghost" size="sm" routerLink="/schedules">
          <ng-icon name="lucideArrowLeft" /> {{ 'schedules.back' | translate }}
        </a>
      </div>
      <header>
        <h1 class="text-2xl font-semibold tracking-tight">
          {{ (scheduleId ? 'scheduleEdit.editTitle' : 'scheduleEdit.newTitle') | translate }}
        </h1>
        <p class="text-muted-foreground max-w-3xl text-sm">
          {{ (scheduleId ? 'scheduleEdit.editSubtitle' : 'scheduleEdit.newSubtitle') | translate }}
        </p>
      </header>
      @if (error()) {
        <app-load-error [message]="error()" [retryable]="false" />
      }
      @if (loading()) {
        <div class="text-muted-foreground flex items-center gap-2 text-sm">
          <hlm-spinner class="size-5" /> {{ 'scheduleEdit.loading' | translate }}
        </div>
      } @else if (!scheduleId || schedule()) {
        <app-start-run-form mode="schedule" [initialSchedule]="schedule()" (scheduleSave)="onSave($event)" />
      }
    </div>
  `,
})
export class ScheduleEditPage implements OnInit {
  private readonly runner = inject(RunnerService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly form = viewChild(StartRunFormComponent);

  protected readonly scheduleId = this.route.snapshot.paramMap.get('id');
  protected readonly schedule = signal<Schedule | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal('');

  ngOnInit(): void {
    if (!this.scheduleId) return;
    this.loading.set(true);
    this.runner.getSchedule(this.scheduleId).subscribe({
      next: ({ schedule }) => {
        this.schedule.set(schedule);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(toApiError(err).message);
        this.loading.set(false);
      },
    });
  }

  protected onSave(payload: ScheduleSavePayload): void {
    this.error.set('');
    this.form()?.setSubmitting(true);
    const save$ = this.scheduleId
      ? this.runner.updateSchedule(this.scheduleId, payload)
      : this.runner.createSchedule(payload);
    save$.subscribe({
      next: () => void this.router.navigate(['/schedules']),
      error: (err: unknown) => {
        this.form()?.setSubmitting(false);
        this.error.set(toApiError(err).message);
      },
    });
  }
}
