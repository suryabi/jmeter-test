import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideArrowDown,
  lucideArrowLeft,
  lucideArrowUp,
  lucideBookOpen,
  lucideChartColumn,
  lucideCopy,
  lucideFileText,
  lucideInbox,
  lucideInfo,
  lucideList,
  lucidePlus,
  lucideSave,
  lucideTrash2,
} from '@ng-icons/lucide';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmLabelImports } from '@spartan-ng/helm/label';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';
import { toast } from '@spartan-ng/helm/sonner';
import { toApiError } from '../../core/http/error.interceptor';
import { InsightFieldConfig } from '../../core/runner/runner.models';
import { RunnerService } from '../../core/runner/runner.service';
import { AppDialogService } from '../../shared/dialogs/app-dialog.service';
import { LoadError } from '../../shared/load-error/load-error.component';
import { StateBadge } from '../../shared/state-color/state-badge';
import { StateColor } from '../../shared/state-color/state-color';
import { InsightGuideContext, InsightGuideTemplate, PlanInsightsGuideComponent } from './plan-insights-guide.component';

interface EditableInsightField extends InsightFieldConfig {
  /** Client-only identity, stable while the id is being edited. */
  key: string;
}

const TEMPLATES: InsightGuideTemplate[] = [
  {
    id: 'scope-open',
    label: 'insights.templates.scopeOpen',
    description:
      'kind=scope_open entity=request match=`Request (\\d+)/(\\d+) Creation Started` index=$1 total=$2 status=started stepLabel=`Request $1/$2 started` stepStatus=info',
  },
  {
    id: 'capture-field',
    label: 'insights.templates.captureField',
    description: 'kind=field entity=request match=`Customer Name:\\s*(.+)` set=customerName group=1 onlyIfEmpty=true',
  },
  {
    id: 'workflow-step',
    label: 'insights.templates.workflowStep',
    description:
      'kind=step scope=request match=`Create Request Status PostProcessor: Status:\\s*SUCCESS` label=`Request $index/$total created` status=success',
  },
  {
    id: 'run-field',
    label: 'insights.templates.runField',
    description:
      'kind=run_field match=`Date Range:\\s*(\\d{4}-\\d{2}-\\d{2})\\s+to\\s+(\\d{4}-\\d{2}-\\d{2})` set=dateRange template=`$1 to $2`',
  },
  {
    id: 'summary',
    label: 'insights.templates.summary',
    description: 'kind=summary entity=request field=status counts=created,failed,skipped,started',
  },
  {
    id: 'ui-list',
    label: 'insights.templates.uiList',
    description: 'kind=ui entity=request list=true title=`Request $index/$total`',
  },
];

const KIND_COLOR: Record<string, StateColor> = {
  scope_open: 'blue',
  step: 'green',
  field: 'orange',
  run_field: 'orange',
  summary: 'purple',
  ui: 'gray',
};

const tagValue = (description: string, tag: string): string | null => {
  const match = String(description || '').match(new RegExp(`\\b${tag}=([a-z_]+)`, 'i'));
  return match ? match[1].toLowerCase() : null;
};

/** Edits the plan's "Insight Fields" rules (stored in the JMX) as an ordered master/detail list. */
@Component({
  selector: 'app-plan-insights-editor',
  imports: [
    NgIcon,
    TranslatePipe,
    HlmButtonImports,
    HlmInputImports,
    HlmLabelImports,
    HlmSpinnerImports,
    LoadError,
    StateBadge,
  ],
  providers: [
    provideIcons({
      lucideArrowDown,
      lucideArrowLeft,
      lucideArrowUp,
      lucideBookOpen,
      lucideChartColumn,
      lucideCopy,
      lucideFileText,
      lucideInbox,
      lucideInfo,
      lucideList,
      lucidePlus,
      lucideSave,
      lucideTrash2,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="bg-card grid gap-4 rounded-xl border p-4 md:p-6">
      <header class="flex flex-wrap items-start justify-between gap-4">
        <div class="flex items-start gap-3">
          <div class="bg-primary/10 text-primary grid size-10 shrink-0 place-items-center rounded-lg">
            <ng-icon name="lucideChartColumn" size="20" />
          </div>
          <div>
            <h2 class="text-base font-semibold">{{ 'insights.title' | translate }}</h2>
            <p class="text-muted-foreground max-w-2xl text-sm">{{ 'insights.subtitle' | translate }}</p>
          </div>
        </div>
        <button hlmBtn variant="outline" size="sm" (click)="openGuide()">
          <ng-icon name="lucideBookOpen" /> {{ 'insights.guide.title' | translate }}
        </button>
      </header>

      @if (planFile(); as file) {
        <div class="flex flex-wrap gap-2 text-xs">
          <span class="bg-muted flex items-center gap-1 rounded px-2 py-1 font-mono">
            <ng-icon name="lucideFileText" size="12" /> {{ file }}
          </span>
          <span class="bg-muted flex items-center gap-1 rounded px-2 py-1">
            <ng-icon name="lucideList" size="12" /> {{ 'insights.ruleCount' | translate: { count: fields().length } }}
          </span>
          @if (!hasInsightBlock()) {
            <app-state-badge color="yellow">{{ 'insights.blockOnSave' | translate }}</app-state-badge>
          }
        </div>
      }

      @if (error()) {
        <app-load-error [message]="error()" [retryable]="false" />
      }

      @if (loading()) {
        <div class="text-muted-foreground flex items-center gap-2 py-6 text-sm">
          <hlm-spinner class="size-5" /> {{ 'insights.loading' | translate }}
        </div>
      } @else {
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex gap-2">
            <button hlmBtn size="sm" (click)="addField()"><ng-icon name="lucidePlus" /> {{ 'insights.add' | translate }}</button>
            <button hlmBtn size="sm" variant="outline" [disabled]="saving()" (click)="save()">
              @if (saving()) {
                <hlm-spinner class="size-4" />
              } @else {
                <ng-icon name="lucideSave" />
              }
              {{ 'insights.save' | translate }}
            </button>
          </div>
          <p class="text-muted-foreground text-xs">{{ 'insights.orderNote' | translate }}</p>
        </div>

        @if (fields().length === 0) {
          <div class="text-muted-foreground grid justify-items-center gap-2 rounded-lg border border-dashed p-10 text-center">
            <ng-icon name="lucideInbox" size="32" />
            <h4 class="text-foreground font-medium">{{ 'insights.emptyTitle' | translate }}</h4>
            <p class="max-w-md text-sm">{{ 'insights.emptyHint' | translate }}</p>
            <div class="flex gap-2">
              <button hlmBtn size="sm" (click)="addField()"><ng-icon name="lucidePlus" /> {{ 'insights.addFirst' | translate }}</button>
              <button hlmBtn size="sm" variant="outline" (click)="openGuide()">
                <ng-icon name="lucideBookOpen" /> {{ 'insights.guide.title' | translate }}
              </button>
            </div>
          </div>
        } @else {
          <div class="grid grid-cols-1 gap-4 lg:grid-cols-[20rem_1fr]">
            <div class="rounded-lg border">
              <header class="flex items-center justify-between border-b px-3 py-2 text-sm font-medium">
                {{ 'insights.rules' | translate }}
                <span class="bg-muted text-muted-foreground rounded px-1.5 text-xs">{{ fields().length }}</span>
              </header>
              <ul class="max-h-[32rem] overflow-y-auto p-1" role="listbox" [attr.aria-label]="'insights.rules' | translate">
                @for (field of fields(); track field.key; let index = $index) {
                  <li>
                    <button
                      type="button"
                      role="option"
                      class="hover:bg-accent grid w-full gap-1 rounded-md px-2 py-2 text-start"
                      [class.bg-accent]="selectedRuleKey() === field.key"
                      [attr.aria-selected]="selectedRuleKey() === field.key"
                      (click)="selectedRuleKey.set(field.key)"
                    >
                      <span class="flex flex-wrap items-center gap-1.5">
                        <span class="text-muted-foreground text-xs">#{{ index + 1 }}</span>
                        <app-state-badge [color]="kindColor(field.description)">{{ kindLabel(field.description) }}</app-state-badge>
                        @if (ruleEntity(field.description); as entity) {
                          <app-state-badge color="slate">{{ entity }}</app-state-badge>
                        }
                        <span class="truncate font-mono text-xs">{{ field.id }}</span>
                      </span>
                      <span class="text-muted-foreground truncate font-mono text-xs">{{ rulePreview(field.description) }}</span>
                    </button>
                  </li>
                }
              </ul>
            </div>

            <div class="rounded-lg border p-4">
              @if (selectedField(); as field) {
                <header class="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <div class="grid gap-1.5">
                    <span class="text-sm font-medium">
                      {{ 'insights.editing' | translate: { index: selectedRuleIndex() + 1 } }}
                    </span>
                    <div class="flex flex-wrap gap-1.5">
                      <app-state-badge [color]="kindColor(field.description)">{{ kindLabel(field.description) }}</app-state-badge>
                      @if (ruleEntity(field.description); as entity) {
                        <app-state-badge color="slate">{{ entity }}</app-state-badge>
                      }
                      @if (ruleScope(field.description); as scope) {
                        <app-state-badge color="slate">{{ 'insights.scope' | translate: { scope } }}</app-state-badge>
                      }
                    </div>
                  </div>
                  <div class="flex gap-1">
                    <button hlmBtn variant="ghost" size="icon-sm" [attr.aria-label]="'insights.duplicate' | translate" (click)="duplicateField()">
                      <ng-icon name="lucideCopy" />
                    </button>
                    <button
                      hlmBtn
                      variant="ghost"
                      size="icon-sm"
                      [disabled]="selectedRuleIndex() <= 0"
                      [attr.aria-label]="'insights.moveUp' | translate"
                      (click)="moveSelectedField(-1)"
                    >
                      <ng-icon name="lucideArrowUp" />
                    </button>
                    <button
                      hlmBtn
                      variant="ghost"
                      size="icon-sm"
                      [disabled]="selectedRuleIndex() >= fields().length - 1"
                      [attr.aria-label]="'insights.moveDown' | translate"
                      (click)="moveSelectedField(1)"
                    >
                      <ng-icon name="lucideArrowDown" />
                    </button>
                    <button
                      hlmBtn
                      variant="ghost"
                      size="icon-sm"
                      class="text-destructive"
                      [attr.aria-label]="'insights.remove' | translate"
                      (click)="removeSelectedField()"
                    >
                      <ng-icon name="lucideTrash2" />
                    </button>
                  </div>
                </header>
                <div class="grid gap-4">
                  <div class="grid gap-1.5">
                    <label hlmLabel [for]="'insight-id-' + field.key">{{ 'insights.ruleId' | translate }}</label>
                    <input
                      hlmInput
                      class="font-mono"
                      [id]="'insight-id-' + field.key"
                      [value]="field.id"
                      (input)="updateSelected({ id: $any($event.target).value.trim() })"
                      spellcheck="false"
                      autocomplete="off"
                      placeholder="requestOpen"
                    />
                    <small class="text-muted-foreground text-xs">{{ 'insights.ruleIdHint' | translate }}</small>
                  </div>
                  <div class="grid gap-1.5">
                    <label hlmLabel [for]="'insight-desc-' + field.key">{{ 'insights.ruleDescription' | translate }}</label>
                    <textarea
                      hlmInput
                      rows="12"
                      class="h-auto min-h-48 font-mono text-xs"
                      [id]="'insight-desc-' + field.key"
                      [value]="field.description"
                      (input)="updateSelected({ description: $any($event.target).value })"
                      spellcheck="false"
                      placeholder="kind=step scope=run match=\`…\` label=\`…\` status=info"
                    ></textarea>
                    <small class="text-muted-foreground text-xs">{{ 'insights.ruleDescriptionHint' | translate }}</small>
                  </div>
                </div>
              } @else {
                <div class="text-muted-foreground flex items-center justify-center gap-2 py-10 text-sm">
                  <ng-icon name="lucideArrowLeft" /> {{ 'insights.selectRule' | translate }}
                </div>
              }
            </div>
          </div>
        }
      }
    </section>
  `,
})
export class PlanInsightsEditorComponent {
  private readonly runner = inject(RunnerService);
  private readonly dialogs = inject(AppDialogService);
  private readonly translate = inject(TranslateService);

  readonly planFile = input<string | null>(null);

  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly fields = signal<EditableInsightField[]>([]);
  protected readonly hasInsightBlock = signal(false);
  protected readonly selectedRuleKey = signal<string | null>(null);

  protected readonly selectedRuleIndex = computed(() => {
    const key = this.selectedRuleKey();
    return key ? this.fields().findIndex((field) => field.key === key) : -1;
  });
  protected readonly selectedField = computed(() => this.fields()[this.selectedRuleIndex()] ?? null);

  private loadedForPlan: string | null = null;

  constructor() {
    effect(() => {
      const planFile = this.planFile();
      untracked(() => this.loadForPlan(planFile));
    });
  }

  protected openGuide(): void {
    this.dialogs
      .open<InsightGuideTemplate, InsightGuideContext>(PlanInsightsGuideComponent, { templates: TEMPLATES })
      .subscribe((template) => {
        if (template) this.addField(template.description);
      });
  }

  protected addField(description?: string): void {
    const id = `insightRule${this.fields().length + 1}`;
    const key = crypto.randomUUID();
    this.fields.update((fields) => [
      ...fields,
      {
        key,
        id,
        name: id,
        description: description ?? 'kind=step scope=run match=`example log line` label=`Example workflow step` status=info',
      },
    ]);
    this.selectedRuleKey.set(key);
    this.error.set('');
  }

  protected duplicateField(): void {
    const source = this.selectedField();
    if (!source) return;
    const id = `${source.id}Copy${this.fields().length + 1}`;
    const key = crypto.randomUUID();
    this.fields.update((fields) => [...fields, { key, id, name: id, description: source.description }]);
    this.selectedRuleKey.set(key);
  }

  protected removeSelectedField(): void {
    const index = this.selectedRuleIndex();
    if (index < 0) return;
    const next = this.fields().filter((_, i) => i !== index);
    this.fields.set(next);
    this.selectedRuleKey.set(next[index]?.key ?? next[index - 1]?.key ?? null);
  }

  protected moveSelectedField(direction: -1 | 1): void {
    const index = this.selectedRuleIndex();
    const target = index + direction;
    if (index < 0 || target < 0 || target >= this.fields().length) return;
    this.fields.update((fields) => {
      const next = [...fields];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  }

  protected updateSelected(patch: Partial<Pick<InsightFieldConfig, 'id' | 'description'>>): void {
    const key = this.selectedRuleKey();
    this.fields.update((fields) =>
      fields.map((field) =>
        field.key !== key ? field : { ...field, ...patch, ...(patch.id !== undefined ? { name: patch.id } : {}) },
      ),
    );
  }

  protected kindColor(description: string): StateColor {
    const kind = tagValue(description, 'kind');
    return kind ? (KIND_COLOR[kind] ?? 'gray') : 'red';
  }

  protected kindLabel(description: string): string {
    const kind = tagValue(description, 'kind');
    return kind ? kind.replace(/_/g, ' ') : '?';
  }

  protected ruleEntity(description: string): string | null {
    return tagValue(description, 'entity');
  }

  protected ruleScope(description: string): string | null {
    return tagValue(description, 'scope');
  }

  protected rulePreview(description: string): string {
    const text = String(description || '').trim();
    const match = text.match(/match=`([^`]*)`/)?.[1] ?? text.match(/label=`([^`]*)`/)?.[1];
    const preview = (match ?? text.replace(/\bkind=[a-z_]+\s*/i, '')).trim();
    return preview.length <= 88 ? preview : `${preview.slice(0, 88)}…`;
  }

  protected save(): void {
    const planFile = this.planFile();
    if (!planFile) return;
    this.saving.set(true);
    this.error.set('');
    const selectedId = this.selectedField()?.id ?? null;
    const payload: InsightFieldConfig[] = this.fields().map((field) => ({
      id: field.id.trim(),
      name: field.id.trim(),
      description: field.description.trim(),
    }));

    this.runner.savePlanInsights(planFile, payload).subscribe({
      next: (response) => {
        this.saving.set(false);
        this.applyResponse(response.fields, response.hasInsightBlock, selectedId);
        this.loadedForPlan = planFile;
        toast.success(this.translate.instant('insights.saved') as string);
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.error.set(toApiError(err).message);
      },
    });
  }

  private loadForPlan(planFile: string | null): void {
    if (!planFile) {
      this.loadedForPlan = null;
      this.applyResponse([], false, null);
      this.loading.set(false);
      return;
    }
    if (planFile === this.loadedForPlan) return;
    this.loading.set(true);
    this.error.set('');
    this.runner.getPlanInsights(planFile).subscribe({
      next: (response) => {
        this.loadedForPlan = planFile;
        this.applyResponse(response.fields, response.hasInsightBlock, null);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.loadedForPlan = null;
        this.applyResponse([], false, null);
        this.loading.set(false);
        this.error.set(toApiError(err).message);
      },
    });
  }

  private applyResponse(fields: InsightFieldConfig[], hasBlock: boolean, preferredId: string | null): void {
    const editable = fields.map((field) => ({ ...field, key: crypto.randomUUID() }));
    this.hasInsightBlock.set(hasBlock);
    this.fields.set(editable);
    this.selectedRuleKey.set((editable.find((f) => f.id === preferredId) ?? editable[0])?.key ?? null);
  }
}
