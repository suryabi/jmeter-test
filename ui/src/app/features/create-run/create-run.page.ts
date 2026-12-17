import { ChangeDetectionStrategy, Component, inject, OnInit, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { toApiError } from '../../core/http/error.interceptor';
import { RunSummary } from '../../core/runner/runner.models';
import { RunnerService } from '../../core/runner/runner.service';
import { LoadError } from '../../shared/load-error/load-error.component';
import { StartRunFormComponent, StartRunPayload } from './start-run-form.component';

/** "New run": plan + parameters, optionally copied from a previous run (?fromRun=<id>). */
@Component({
  selector: 'app-create-run-page',
  imports: [TranslatePipe, LoadError, StartRunFormComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid gap-6">
      <header>
        <h1 class="text-2xl font-semibold tracking-tight">{{ 'createRun.title' | translate }}</h1>
        <p class="text-muted-foreground text-sm">{{ 'createRun.subtitle' | translate }}</p>
      </header>
      @if (error()) {
        <app-load-error [title]="'createRun.failed' | translate" [message]="error()" [retryable]="false" />
      }
      <app-start-run-form [priorRuns]="priorRuns()" (start)="onStartRun($event)" />
    </div>
  `,
})
export class CreateRunPage implements OnInit {
  private readonly runner = inject(RunnerService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly translate = inject(TranslateService);
  private readonly startForm = viewChild(StartRunFormComponent);

  protected readonly error = signal('');
  protected readonly priorRuns = signal<RunSummary[]>([]);

  ngOnInit(): void {
    this.runner.listRuns().subscribe({
      next: ({ runs }) => {
        this.priorRuns.set(runs);
        this.applyFromRunParam(runs);
      },
      error: () => this.priorRuns.set([]),
    });
  }

  protected onStartRun(payload: StartRunPayload): void {
    this.error.set('');
    this.startForm()?.setSubmitting(true);
    this.runner.startRun(payload).subscribe({
      next: ({ run }) => {
        this.startForm()?.setSubmitting(false);
        void this.router.navigate(['/runs', run.id]);
      },
      error: (err: unknown) => {
        this.startForm()?.setSubmitting(false);
        this.error.set(toApiError(err).message);
      },
    });
  }

  private applyFromRunParam(runs: RunSummary[]): void {
    const fromRun = this.route.snapshot.queryParamMap.get('fromRun');
    if (!fromRun) return;
    const run = runs.find((entry) => entry.id === fromRun);
    if (!run) {
      this.error.set(this.translate.instant('createRun.fromRunMissing', { id: fromRun }) as string);
      return;
    }
    // The form queues this until its plans and parameters have loaded.
    queueMicrotask(() => this.startForm()?.applyPropsFromRun(run));
  }
}
