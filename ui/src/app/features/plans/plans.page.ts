import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideUpload } from '@ng-icons/lucide';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';
import { toast } from '@spartan-ng/helm/sonner';
import { filter } from 'rxjs';
import { toApiError } from '../../core/http/error.interceptor';
import { PlanInfo } from '../../core/runner/runner.models';
import { RunnerService } from '../../core/runner/runner.service';
import { formatFileSize } from '../../core/runner/utils/format-file-size';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { DataGrid, GridColumn, GridRowAction } from '../../shared/data-grid/data-grid.component';
import { LoadError } from '../../shared/load-error/load-error.component';

/** The .jmx plans in PLANS_DIR: upload, download, delete, and edit insight rules. */
@Component({
  selector: 'app-plans-page',
  imports: [NgIcon, TranslatePipe, HlmButtonImports, HlmSpinnerImports, DataGrid, LoadError],
  providers: [provideIcons({ lucideUpload })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid gap-6">
      <header class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight">{{ 'plans.title' | translate }}</h1>
          <p class="text-muted-foreground max-w-3xl text-sm">{{ 'plans.subtitle' | translate }}</p>
        </div>
        <input
          #planFileInput
          type="file"
          accept=".jmx,application/xml,text/xml"
          class="sr-only"
          (change)="onFileSelected($event)"
        />
        <button hlmBtn [disabled]="uploading()" (click)="planFileInput.click()">
          @if (uploading()) {
            <hlm-spinner class="size-4" />
          } @else {
            <ng-icon name="lucideUpload" />
          }
          {{ 'plans.upload' | translate }}
        </button>
      </header>

      @if (error()) {
        <app-load-error [message]="error()" (retry)="load()" />
      }

      <app-data-grid
        [columns]="columns"
        [rows]="plans()"
        [loading]="loading()"
        [actions]="actions"
        emptyText="plans.empty"
        (rowAction)="onRowAction($event.action, $event.row)"
      />
    </div>
  `,
})
export class PlansPage implements OnInit {
  private readonly runner = inject(RunnerService);
  private readonly confirm = inject(ConfirmService);
  private readonly router = inject(Router);
  private readonly translate = inject(TranslateService);

  protected readonly plans = signal<PlanInfo[]>([]);
  protected readonly loading = signal(true);
  protected readonly uploading = signal(false);
  protected readonly error = signal('');

  protected readonly columns: GridColumn<PlanInfo>[] = [
    { id: 'name', header: 'plans.columns.plan', sortable: true },
    { id: 'file', header: 'plans.columns.file', sortable: true },
    {
      id: 'size',
      header: 'plans.columns.size',
      width: '7rem',
      cell: (p) => formatFileSize(p.sizeBytes),
      sortable: true,
      sortValue: (p) => String(p.sizeBytes ?? 0).padStart(12, '0'),
    },
    {
      id: 'updated',
      header: 'plans.columns.updated',
      width: '12rem',
      cell: (p) => (p.updatedAt ? new Date(p.updatedAt).toLocaleString() : '—'),
      sortable: true,
      sortValue: (p) => p.updatedAt ?? '',
    },
  ];

  protected readonly actions: GridRowAction[] = [
    { action: 'insights', label: 'plans.insights' },
    { action: 'download', label: 'plans.download' },
    { action: 'delete', label: 'common.delete', destructive: true },
  ];

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    this.runner.getPlans().subscribe({
      next: ({ plans }) => {
        this.plans.set(plans);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        this.error.set(toApiError(err).message);
      },
    });
  }

  protected onRowAction(action: string, plan: PlanInfo): void {
    if (action === 'insights') void this.router.navigate(['/plans', plan.file, 'insights']);
    else if (action === 'download') this.download(plan);
    else if (action === 'delete') this.delete(plan);
  }

  protected onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.jmx')) {
      this.error.set(this.t('plans.onlyJmx'));
      return;
    }
    this.error.set('');
    this.uploading.set(true);
    this.runner.uploadPlan(file).subscribe({
      next: ({ plan, replaced }) => {
        this.uploading.set(false);
        toast.success(this.t(replaced ? 'plans.replaced' : 'plans.uploaded', { name: plan.file }));
        this.load();
      },
      error: (err: unknown) => {
        this.uploading.set(false);
        this.error.set(toApiError(err).message);
      },
    });
  }

  private download(plan: PlanInfo): void {
    const link = document.createElement('a');
    link.href = this.runner.planDownloadUrl(plan.file);
    link.download = plan.file;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  private delete(plan: PlanInfo): void {
    this.confirm
      .ask({
        title: 'plans.deleteTitle',
        message: 'plans.deleteMessage',
        params: { name: plan.file },
        confirmLabel: 'common.delete',
        destructive: true,
      })
      .pipe(filter(Boolean))
      .subscribe(() => {
        this.error.set('');
        this.runner.deletePlan(plan.file).subscribe({
          next: () => {
            toast.success(this.t('plans.deleted', { name: plan.file }));
            this.load();
          },
          error: (err: unknown) => this.error.set(toApiError(err).message),
        });
      });
  }

  private t(key: string, params?: Record<string, unknown>): string {
    return this.translate.instant(key, params) as string;
  }
}
