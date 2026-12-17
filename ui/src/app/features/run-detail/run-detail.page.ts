import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideArrowLeft,
  lucideArrowRight,
  lucideChartBar,
  lucideChartLine,
  lucideCircleStop,
  lucideCircleX,
  lucideClock,
  lucideCode,
  lucideCompass,
  lucideCopy,
  lucideDownload,
  lucideExternalLink,
  lucideList,
  lucideListChecks,
  lucideLoader,
  lucideRefreshCw,
  lucideSlidersHorizontal,
  lucideTrash2,
  lucideZap,
} from '@ng-icons/lucide';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmTabsImports } from '@spartan-ng/helm/tabs';
import { toast } from '@spartan-ng/helm/sonner';
import { catchError, filter, interval, of, Subscription, switchMap } from 'rxjs';
import { toApiError } from '../../core/http/error.interceptor';
import { insightStatusColor, runDurationMs, runStatusColor, shortId } from '../../core/runner/run-status';
import {
  InsightEntity,
  InsightSummary,
  RunDetail,
  RunInsights,
  RunRequestInsight,
  RunSampleRow,
  RunStep,
  SseCompleteEvent,
  SseLogEvent,
} from '../../core/runner/runner.models';
import { RunnerService } from '../../core/runner/runner.service';
import { displayRunSource } from '../../core/runner/utils/display-run-source';
import { formatDurationMs } from '../../core/runner/utils/format-duration';
import { ConfirmService } from '../../shared/confirm-dialog/confirm-dialog';
import { DataGrid, GridColumn, GridRowAction } from '../../shared/data-grid/data-grid.component';
import { AppDialogService } from '../../shared/dialogs/app-dialog.service';
import { LoadError } from '../../shared/load-error/load-error.component';
import { StateBadge } from '../../shared/state-color/state-badge';
import { STATE_DOT_CLASS } from '../../shared/state-color/state-color';
import { LogConsoleComponent } from './log-console.component';
import { RunParametersPanelComponent } from './run-parameters-panel.component';
import { SamplePayloadContext, SamplePayloadDialog } from './sample-payload-dialog.component';

type SampleStatus = 'passed' | 'failed';
type DetailTab = 'overview' | 'log' | 'samples' | 'report' | 'params';

/** Sentinel id for the "All <entities>" insight dropdown option. */
const ALL_ENTITIES = '__all__';

/** One run: status, insights, workflow steps, live log (SSE), JTL samples, HTML report and parameters. */
@Component({
  selector: 'app-run-detail-page',
  imports: [
    DatePipe,
    RouterLink,
    NgIcon,
    TranslatePipe,
    HlmButtonImports,
    HlmSelectImports,
    HlmTabsImports,
    DataGrid,
    LoadError,
    StateBadge,
    LogConsoleComponent,
    RunParametersPanelComponent,
  ],
  providers: [
    provideIcons({
      lucideArrowLeft,
      lucideArrowRight,
      lucideChartBar,
      lucideChartLine,
      lucideCircleStop,
      lucideCircleX,
      lucideClock,
      lucideCode,
      lucideCompass,
      lucideCopy,
      lucideDownload,
      lucideExternalLink,
      lucideList,
      lucideListChecks,
      lucideLoader,
      lucideRefreshCw,
      lucideSlidersHorizontal,
      lucideTrash2,
      lucideZap,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './run-detail.page.html',
})
export class RunDetailPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly confirm = inject(ConfirmService);
  private readonly dialogs = inject(AppDialogService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly runner = inject(RunnerService);

  protected readonly runId = this.route.snapshot.paramMap.get('id') ?? '';
  protected readonly run = signal<RunDetail | null>(null);
  protected readonly logLines = signal<string[]>([]);
  protected readonly error = signal('');
  protected readonly deleting = signal(false);
  protected readonly streaming = signal(false);
  protected readonly detailTab = signal<DetailTab>('overview');
  protected readonly reportEmbedUrl = signal<SafeResourceUrl | null>(null);
  protected readonly activeSampleStatus = signal<SampleStatus | null>(null);
  protected readonly sampleRows = signal<RunSampleRow[]>([]);
  protected readonly sampleRowsTotal = signal(0);
  protected readonly sampleRowsLoading = signal(false);
  protected readonly activeInsightRequestIndex = signal(1);
  protected readonly activeInsightEntityId = signal(ALL_ENTITIES);
  protected readonly allEntitiesId = ALL_ENTITIES;

  protected readonly source = displayRunSource;
  protected readonly statusColor = runStatusColor;
  protected readonly insightColor = insightStatusColor;
  protected readonly stepDotClass = (status: string) => STATE_DOT_CLASS[insightStatusColor(status)];
  protected readonly shortId = shortId;

  private pollSub?: Subscription;
  private eventSource?: EventSource;
  private lastSampleSummaryKey = '';

  /* ---------- derived ---------- */

  protected readonly hasHtmlReport = computed(() => !!this.run()?.artifacts?.htmlReportUrl);

  protected readonly insightRequestOptions = computed(() =>
    (this.run()?.insights.requests ?? []).map((r) => ({ index: r.index, label: this.requestOptionLabel(r) })),
  );

  protected readonly selectedInsightRequest = computed(
    () => this.run()?.insights.requests.find((r) => r.index === this.activeInsightRequestIndex()) ?? null,
  );

  protected readonly primaryListKind = computed(() => {
    const run = this.run();
    if (!run) return null;
    if (run.insights.requests.length > 0) return 'request';
    const uiList = (run.insights.ui ?? []).find((rule) => rule.list);
    if (uiList?.entity && uiList.entity !== 'request') return uiList.entity;
    const kinds = [...new Set((run.insights.entities ?? []).map((e) => e.kind))];
    return kinds.find((k) => k !== 'topic') ?? kinds[0] ?? null;
  });

  protected readonly usesEntityInsights = computed(() => {
    const run = this.run();
    const kind = this.primaryListKind();
    return !!run && run.insights.requests.length === 0 && !!kind && kind !== 'request';
  });

  protected readonly listEntities = computed(() => {
    const run = this.run();
    const kind = this.primaryListKind();
    if (!run || !kind || kind === 'request') return [];
    return (run.insights.entities ?? []).filter((e) => e.kind === kind).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  });

  protected readonly entityOptions = computed(() => {
    const entities = this.listEntities();
    if (!entities.length) return [];
    const kind = this.primaryListKind() ?? '';
    return [
      { id: ALL_ENTITIES, label: this.t('runDetail.allEntities', { kind: this.fieldLabel(kind).toLowerCase() }) },
      ...entities.map((e) => ({ id: e.id, label: `${this.entityTitle(e)} · ${this.entityStatusLabel(e.status)}` })),
    ];
  });

  protected readonly selectedEntity = computed(() => {
    const id = this.activeInsightEntityId();
    if (id === ALL_ENTITIES) return null;
    return this.listEntities().find((e) => e.id === id) ?? null;
  });

  protected readonly entitySummary = computed<InsightSummary | null>(() => {
    const kind = this.primaryListKind();
    if (!kind || kind === 'request') return null;
    return this.run()?.insights.summaries?.[kind] ?? null;
  });

  protected readonly entityScopeLabel = computed(() => {
    if (this.activeInsightEntityId() === ALL_ENTITIES) {
      const kind = this.primaryListKind();
      return kind ? this.t('runDetail.allEntities', { kind: this.fieldLabel(kind).toLowerCase() }) : '';
    }
    const entity = this.selectedEntity();
    return entity ? this.entityTitle(entity) : '';
  });

  protected readonly entityDetailFields = computed(() => {
    const entity = this.selectedEntity();
    const run = this.run();
    if (!entity || !run) return [];
    const fields: { label: string; value: string }[] = [
      { label: this.fieldLabel(entity.kind), value: `${entity.index ?? '?'}/${this.entityPlannedTotal(entity) ?? '?'}` },
    ];
    const uiFields = (run.insights.ui ?? []).filter((rule) => rule.entity === entity.kind && rule.field);
    for (const rule of uiFields) {
      const value = this.fieldValue(entity.fields?.[rule.field ?? '']);
      if (value !== '—') fields.push({ label: rule.label || rule.field || 'Field', value });
    }
    if (!uiFields.length) {
      for (const [key, raw] of Object.entries(entity.fields ?? {})) {
        const value = this.fieldValue(raw);
        if (key !== 'status' && value !== '—') fields.push({ label: this.fieldLabel(key), value });
      }
    }
    return fields;
  });

  protected readonly runFields = computed(() => {
    const insights = this.run()?.insights;
    if (!insights) return [];
    return (insights.ui ?? [])
      .filter((rule) => rule.entity === 'run' && rule.field)
      .map((rule) => ({
        label: rule.label || rule.field || 'Field',
        value: this.fieldValue(this.readRunField(insights, rule.field ?? '')),
      }));
  });

  protected readonly workflowSteps = computed<RunStep[]>(() => {
    const run = this.run();
    if (!run) return [];
    const steps = run.insights.steps;
    if (!this.usesEntityInsights() || this.activeInsightEntityId() === ALL_ENTITIES) return steps;
    const entity = this.selectedEntity();
    if (!entity?.index) return steps;
    const prefix = `Presenter ${entity.index}/`;
    const filtered = steps.filter((s) => s.label.startsWith(prefix) || /^Loaded \d+ topic/.test(s.label));
    return filtered.length ? filtered : steps;
  });

  protected readonly sampleColumns: GridColumn<RunSampleRow>[] = [
    {
      id: 'time',
      header: 'samples.columns.time',
      width: '7rem',
      cell: (r) => (r.timeStamp ? new Date(r.timeStamp).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '—'),
    },
    { id: 'label', header: 'samples.columns.label', cell: (r) => r.label || '—' },
    { id: 'apiUrl', header: 'samples.columns.api', cell: (r) => r.apiUrl || '—' },
    { id: 'elapsed', header: 'samples.columns.elapsed', width: '6rem', cell: (r) => `${r.elapsed ?? '—'} ms` },
    { id: 'responseCode', header: 'samples.columns.code', width: '5rem', cell: (r) => r.responseCode || '—' },
    { id: 'message', header: 'samples.columns.message', cell: (r) => r.failureMessage || r.responseMessage || '—' },
  ];
  protected readonly sampleActions: GridRowAction[] = [{ action: 'payload', label: 'samples.viewPayload' }];

  /* ---------- lifecycle ---------- */

  ngOnInit(): void {
    if (!this.runId) return;
    this.destroyRef.onDestroy(() => {
      this.stopPolling();
      this.closeStream();
    });
    this.loadRun(() => {
      if (this.run()?.status === 'running') this.connectLogStream();
    });
    this.pollSub = interval(2500)
      .pipe(
        switchMap(() => this.runner.getRun(this.runId, 30, true).pipe(catchError(() => of(null)))),
        filter((res): res is { run: RunDetail } => res !== null),
      )
      .subscribe(({ run }) => {
        this.applyRunUpdate(run);
        if (run.status !== 'running') {
          this.closeStream();
          this.stopPolling();
        }
      });
  }

  /* ---------- actions ---------- */

  protected loadRun(afterLoad?: () => void): void {
    this.runner.getRun(this.runId, 200).subscribe({
      next: ({ run }) => {
        this.applyRunUpdate(run);
        if (run.logTail?.length && (run.status !== 'running' || this.logLines().length === 0)) {
          this.logLines.set([...run.logTail]);
        }
        afterLoad?.();
      },
      error: (err: unknown) => this.error.set(toApiError(err).message || this.t('runDetail.notFound')),
    });
  }

  protected connectLogStream(): void {
    this.closeStream();
    this.streaming.set(true);
    const es = new EventSource(this.runner.logStreamUrl(this.runId));
    this.eventSource = es;

    es.addEventListener('log', (event: MessageEvent<string>) => {
      try {
        const data = JSON.parse(event.data) as SseLogEvent;
        if (data.line) {
          const prefix = data.source === 'launcher' ? '[launcher] ' : '';
          this.logLines.update((lines) => [...lines, `${prefix}${data.line}`]);
        }
      } catch {
        /* ignore malformed events */
      }
    });

    es.addEventListener('complete', (event: MessageEvent<string>) => {
      try {
        const data = JSON.parse(event.data) as SseCompleteEvent;
        this.run.update((run) =>
          run
            ? { ...run, status: data.status, exitCode: data.exitCode, summary: data.summary, insights: data.insights }
            : run,
        );
        this.syncInsightSelection();
      } catch {
        /* ignore */
      }
      this.streaming.set(false);
      this.closeStream();
      this.loadRun();
    });

    es.onerror = () => {
      this.streaming.set(false);
      this.closeStream();
    };
  }

  protected stopRun(): void {
    this.runner.stopRun(this.runId).subscribe({
      next: () => this.loadRun(),
      error: (err: unknown) => this.error.set(toApiError(err).message),
    });
  }

  protected reuseParameters(): void {
    void this.router.navigate(['/create'], { queryParams: { fromRun: this.runId } });
  }

  protected deleteRun(): void {
    const run = this.run();
    if (!run || this.deleting()) return;
    if (run.status === 'running') {
      toast.error(this.t('runs.stopFirst'));
      return;
    }
    const name = run.label || shortId(run.id);
    this.confirm
      .ask({ title: 'runs.deleteTitle', message: 'runs.deleteMessage', params: { name }, confirmLabel: 'common.delete', destructive: true })
      .pipe(filter(Boolean))
      .subscribe(() => {
        this.deleting.set(true);
        this.closeStream();
        this.runner.deleteRun(this.runId).subscribe({
          next: () => {
            toast.success(this.t('runs.deleted', { name }));
            void this.router.navigate(['/']);
          },
          error: (err: unknown) => {
            this.deleting.set(false);
            this.error.set(toApiError(err).message);
          },
        });
      });
  }

  protected openReportInNewTab(): void {
    if (this.hasHtmlReport()) window.open(this.runner.htmlReportUrl(this.runId), '_blank', 'noopener,noreferrer');
  }

  protected onTabChange(tab: string): void {
    this.detailTab.set(tab as DetailTab);
    if (tab === 'samples' && !this.activeSampleStatus()) {
      this.setSampleStatus((this.run()?.summary?.failed ?? 0) > 0 ? 'failed' : 'passed');
    }
  }

  /** From the metric tiles: jump to the Samples tab filtered to a status. */
  protected openSamples(status: SampleStatus): void {
    this.detailTab.set('samples');
    this.setSampleStatus(status);
  }

  protected setSampleStatus(status: SampleStatus): void {
    if (this.activeSampleStatus() === status && this.sampleRows().length) return;
    this.activeSampleStatus.set(status);
    this.lastSampleSummaryKey = '';
    this.loadSampleRows(status);
  }

  protected openPayload(row: RunSampleRow): void {
    if (!row.hasPayload) {
      toast.info(this.t('samples.noPayload'));
      return;
    }
    this.dialogs.open<void, SamplePayloadContext>(SamplePayloadDialog, { runId: this.runId, row }).subscribe();
  }

  protected setInsightRequest(value: unknown): void {
    const index = Number(value);
    if (Number.isFinite(index)) this.activeInsightRequestIndex.set(index);
  }

  protected setInsightEntity(value: unknown): void {
    if (typeof value === 'string') this.activeInsightEntityId.set(value);
  }

  /* ---------- formatting ---------- */

  protected executionDuration(run: RunDetail): string {
    const ms = runDurationMs(run);
    if (ms == null) return '—';
    const label = formatDurationMs(ms);
    return run.status === 'running' && !run.endedAt ? this.t('runDetail.ongoing', { duration: label }) : label;
  }

  /** Elapsed time until the next step, run end, or now (for the last step while running). */
  protected stepDuration(steps: RunStep[], index: number): string {
    const step = steps[index];
    const run = this.run();
    const startMs = step?.at ? Date.parse(step.at) : NaN;
    if (!Number.isFinite(startMs)) return '—';
    let endMs: number | null = null;
    const next = steps[index + 1];
    if (next?.at) endMs = Date.parse(next.at);
    else if (run?.endedAt) endMs = Date.parse(run.endedAt);
    else if (run?.status === 'running') endMs = Date.now();
    if (endMs == null || !Number.isFinite(endMs) || endMs <= startMs) return '—';
    const label = formatDurationMs(endMs - startMs);
    const ongoing = index === steps.length - 1 && run?.status === 'running' && !run.endedAt;
    return ongoing ? this.t('runDetail.ongoing', { duration: label }) : label;
  }

  protected requestDuration(days: number | null, minutes: number | null): string {
    const parts: string[] = [];
    if (days != null) parts.push(this.t('runDetail.days', { count: days }));
    if (minutes != null) parts.push(this.t('runDetail.minutes', { count: minutes }));
    return parts.length ? parts.join(' · ') : '—';
  }

  protected insightsDuration(insights: RunInsights): string {
    return this.requestDuration(insights.durationDays, insights.durationMinutes);
  }

  protected requestTime(request: RunRequestInsight): string {
    return request.startTime ? `${request.startTime} – ${request.endTime || '?'}` : '—';
  }

  protected entityStatusLabel(status: string): string {
    const known = ['created', 'failed', 'skipped'];
    return this.t(`runDetail.entityStatus.${known.includes(status) ? status : 'started'}`);
  }

  protected fieldLabel(key: string): string {
    return key
      .replace(/([A-Z])/g, ' $1')
      .replace(/^./, (c) => c.toUpperCase())
      .trim();
  }

  protected fieldValue(value: unknown): string {
    if (value == null || value === '') return '—';
    if (Array.isArray(value)) return value.length ? value.join(', ') : '—';
    return String(value);
  }

  private entityPlannedTotal(entity: InsightEntity): number | null {
    return entity.total ?? this.entitySummary()?.planned ?? null;
  }

  private entityTitle(entity: InsightEntity): string {
    const uiList = (this.run()?.insights.ui ?? []).find((rule) => rule.entity === entity.kind && rule.list);
    const index = entity.index ?? '?';
    const total = this.entityPlannedTotal(entity) ?? '?';
    if (!uiList?.title) return `${this.fieldLabel(entity.kind)} ${index}/${total}`;
    return String(uiList.title)
      .replace(/\$index/g, String(entity.index ?? ''))
      .replace(/\$total/g, String(total))
      .replace(/\$([a-zA-Z_]\w*)/g, (_, key: string) =>
        key === 'index' || key === 'total' ? '' : this.fieldValue(entity.fields?.[key]),
      );
  }

  private requestOptionLabel(request: RunRequestInsight): string {
    const parts = [this.t('runDetail.requestN', { index: request.index, total: request.total })];
    const name = request.customerName?.trim();
    if (name) parts.push(name);
    parts.push(this.entityStatusLabel(request.status));
    return parts.join(' · ');
  }

  private readRunField(insights: RunInsights, field: string): unknown {
    switch (field) {
      case 'customerName':
        return insights.customerName;
      case 'requestId':
        return insights.requestId;
      case 'dateRange':
        return insights.dateRange;
      default:
        return null;
    }
  }

  /* ---------- internals ---------- */

  private applyRunUpdate(run: RunDetail): void {
    this.run.set(run);
    this.syncInsightSelection();

    if (run.artifacts?.htmlReportUrl) {
      if (!this.reportEmbedUrl()) {
        this.reportEmbedUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(this.runner.htmlReportUrl(this.runId)));
      }
    } else {
      this.reportEmbedUrl.set(null);
      if (this.detailTab() === 'report') this.detailTab.set('overview');
    }

    const status = this.activeSampleStatus();
    if (status) {
      const key = this.sampleSummaryKey(run);
      if (key !== this.lastSampleSummaryKey) {
        this.lastSampleSummaryKey = key;
        this.loadSampleRows(status, true);
      }
    }
  }

  private syncInsightSelection(): void {
    const requests = this.run()?.insights.requests ?? [];
    if (!requests.length) {
      this.activeInsightRequestIndex.set(1);
    } else if (!requests.some((r) => r.index === this.activeInsightRequestIndex())) {
      const preferred =
        requests.find((r) => r.status === 'created') ?? requests.find((r) => r.status === 'failed') ?? requests[0];
      this.activeInsightRequestIndex.set(preferred.index);
    }

    const entities = this.listEntities();
    const id = this.activeInsightEntityId();
    if (!entities.length || (id !== ALL_ENTITIES && !entities.some((e) => e.id === id))) {
      this.activeInsightEntityId.set(ALL_ENTITIES);
    }
  }

  private sampleSummaryKey(run: RunDetail): string {
    const s = run.summary;
    return `${run.status}:${s?.samples ?? 0}:${s?.success ?? 0}:${s?.failed ?? 0}`;
  }

  private loadSampleRows(status: SampleStatus, silent = false): void {
    if (!this.run()) return;
    if (!silent) this.sampleRowsLoading.set(true);
    this.runner.getRunSamples(this.runId, status, 0, 300, silent).subscribe({
      next: (res) => {
        if (!silent) this.sampleRowsLoading.set(false);
        if (this.activeSampleStatus() !== status) return;
        this.sampleRows.set(res.rows);
        this.sampleRowsTotal.set(res.total);
        const run = this.run();
        if (run) this.lastSampleSummaryKey = this.sampleSummaryKey(run);
      },
      error: () => {
        if (silent) return;
        this.sampleRowsLoading.set(false);
        this.sampleRows.set([]);
        this.sampleRowsTotal.set(0);
      },
    });
  }

  private closeStream(): void {
    this.eventSource?.close();
    this.eventSource = undefined;
  }

  private stopPolling(): void {
    this.pollSub?.unsubscribe();
    this.pollSub = undefined;
  }

  private t(key: string, params?: Record<string, unknown>): string {
    return this.translate.instant(key, params) as string;
  }
}
