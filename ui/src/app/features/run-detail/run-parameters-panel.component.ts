import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { toApiError } from '../../core/http/error.interceptor';
import { FieldOption, ParameterDef, ParameterGroup, RunProps } from '../../core/runner/runner.models';
import { RunnerService } from '../../core/runner/runner.service';
import { formatFieldLabel, parameterFieldLabel } from '../../core/runner/utils/format-field-label';
import { formatRunParameterDisplayValue } from '../../core/runner/utils/format-run-parameter-value';
import { GROUP_ICONS, groupIcon } from '../../core/runner/utils/group-icon';
import { parameterFieldColumnClass } from '../../core/runner/utils/parameter-grid-column';
import {
  apiDependenciesReady,
  isApiOptionsField,
  resolveApiFieldDisplayValue,
} from '../../core/runner/utils/resolve-field-option-display';

interface RunParameterRow {
  name: string;
  label: string;
  displayValue: string;
  description: string;
  isEmpty: boolean;
  columnClass: string;
}

interface RunParameterGroupView {
  id: string;
  title: string;
  icon: string;
  rows: RunParameterRow[];
}

/** Read-only view of the values a run was started with, grouped like the start form, API ids shown as labels. */
@Component({
  selector: 'app-run-parameters-panel',
  imports: [NgIcon, TranslatePipe, HlmSpinnerImports],
  providers: [provideIcons(GROUP_ICONS)],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="bg-card grid gap-4 rounded-lg border p-4" [attr.aria-label]="'params.title' | translate">
      <header>
        <h2 class="font-semibold">{{ 'params.title' | translate }}</h2>
        @if (!loading() && groups().length) {
          <p class="text-muted-foreground text-xs">
            {{ 'params.count' | translate: { count: total() } }}
            @if (optionsLoading()) {
              · {{ 'params.resolving' | translate }}
            }
          </p>
        }
      </header>

      @if (loading()) {
        <div class="text-muted-foreground flex items-center gap-2 text-sm">
          <hlm-spinner class="size-4" /> {{ 'params.loading' | translate }}
        </div>
      } @else if (!groups().length) {
        <p class="text-muted-foreground text-sm">{{ 'params.empty' | translate }}</p>
      } @else {
        @if (error()) {
          <p class="border-state-yellow-border bg-state-yellow-surface text-state-yellow-badge-fg rounded-md border p-2 text-sm">
            {{ error() }}
          </p>
        }
        <div class="grid grid-cols-1 gap-4 lg:grid-cols-[14rem_1fr]">
          <nav class="grid content-start gap-1 rounded-lg border p-2" [attr.aria-label]="'params.groups' | translate">
            @for (group of groups(); track group.id) {
              <button
                type="button"
                class="hover:bg-accent flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm"
                [class.bg-accent]="activeGroup()?.id === group.id"
                (click)="activeGroupId.set(group.id)"
              >
                <ng-icon [name]="group.icon" size="16" class="text-muted-foreground" />
                <span class="min-w-0 flex-1 truncate">{{ group.title }}</span>
                <span class="bg-muted text-muted-foreground rounded px-1.5 text-xs">{{ group.rows.length }}</span>
              </button>
            }
          </nav>
          @if (activeGroup(); as group) {
            <div class="rounded-lg border p-4" role="region" [attr.aria-label]="group.title">
              <div class="mb-3 flex items-center gap-2">
                <ng-icon [name]="group.icon" size="16" class="text-muted-foreground" />
                <span class="font-medium">{{ group.title }}</span>
                <span class="text-muted-foreground text-xs">{{ 'startRun.paramCount' | translate: { count: group.rows.length } }}</span>
              </div>
              <dl class="grid grid-cols-12 gap-x-4 gap-y-3">
                @for (row of group.rows; track row.name) {
                  <div class="min-w-0" [class]="row.columnClass">
                    <dt class="text-muted-foreground truncate text-xs" [title]="row.name">{{ row.label }}</dt>
                    <dd
                      class="text-sm break-words"
                      [class.text-muted-foreground]="row.isEmpty"
                      [class.font-mono]="!row.isEmpty && isTechnical(row.displayValue)"
                      [title]="row.description || row.name"
                    >
                      {{ row.displayValue }}
                    </dd>
                  </div>
                }
              </dl>
            </div>
          }
        </div>
      }
    </section>
  `,
})
export class RunParametersPanelComponent {
  private readonly runner = inject(RunnerService);
  private readonly translate = inject(TranslateService);

  readonly planFile = input<string | null>(null);
  readonly props = input<RunProps>({});

  protected readonly loading = signal(false);
  protected readonly optionsLoading = signal(false);
  protected readonly error = signal('');
  private readonly schemaGroups = signal<ParameterGroup[]>([]);
  private readonly fieldOptions = signal<Record<string, FieldOption[]>>({});
  protected readonly activeGroupId = signal('');

  protected readonly groups = computed(() => this.buildGroupViews(this.schemaGroups(), this.props(), this.fieldOptions()));
  protected readonly activeGroup = computed(
    () => this.groups().find((g) => g.id === this.activeGroupId()) ?? this.groups()[0],
  );
  protected readonly total = computed(() => this.groups().reduce((sum, g) => sum + g.rows.length, 0));

  private schemaLoadedForPlan: string | null = null;
  private optionsLoadedKey = '';

  constructor() {
    effect(() => {
      const planFile = this.planFile();
      untracked(() => this.loadSchema(planFile));
    });
    effect(() => {
      const planFile = this.planFile();
      const groups = this.schemaGroups();
      const props = this.props();
      untracked(() => {
        if (planFile && groups.length) this.resolveApiFieldOptions(groups, props, planFile);
      });
    });
  }

  protected isTechnical(value: string): boolean {
    const v = value.trim();
    if (!v || v === '—') return false;
    return (
      /^Bearer\s+/i.test(v) ||
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ||
      /^CATEGORY_TYPE_/i.test(v)
    );
  }

  private loadSchema(planFile: string | null): void {
    if (!planFile) {
      this.schemaLoadedForPlan = null;
      this.optionsLoadedKey = '';
      this.schemaGroups.set([]);
      this.fieldOptions.set({});
      this.error.set('');
      this.loading.set(false);
      this.optionsLoading.set(false);
      return;
    }
    if (planFile === this.schemaLoadedForPlan) return;
    this.schemaLoadedForPlan = planFile;
    this.optionsLoadedKey = '';
    this.fieldOptions.set({});
    this.loading.set(true);
    this.error.set('');
    this.runner.getParameters(planFile).subscribe({
      next: (schema) => {
        this.schemaGroups.set(schema.groups);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.schemaGroups.set([]);
        this.error.set(toApiError(err).message || (this.translate.instant('params.labelsFailed') as string));
        this.loading.set(false);
      },
    });
  }

  /** Loads API dropdown options in dependency "waves" so ids can be shown as labels. */
  private resolveApiFieldOptions(groups: ParameterGroup[], props: RunProps, planFile: string): void {
    const apiParams = groups.flatMap((g) => g.parameters).filter((p) => isApiOptionsField(p));
    if (!apiParams.length) {
      this.fieldOptions.set({});
      this.optionsLoading.set(false);
      return;
    }
    const cacheKey = `${planFile}:${JSON.stringify(props)}`;
    if (cacheKey === this.optionsLoadedKey) return;
    this.optionsLoadedKey = cacheKey;

    this.optionsLoading.set(true);
    const optionsMap: Record<string, FieldOption[]> = {};
    const pending = new Map(apiParams.map((p) => [p.name, p]));

    const runWave = (): void => {
      const ready = [...pending.values()].filter((p) => apiDependenciesReady(p, props));
      if (!ready.length) {
        this.fieldOptions.set({ ...optionsMap });
        this.optionsLoading.set(false);
        return;
      }
      forkJoin(
        ready.map((p) =>
          this.runner.getFieldOptions({ planFile, field: p.name, props }).pipe(
            map((res) => ({ name: p.name, options: res.options })),
            catchError(() => of({ name: p.name, options: [] as FieldOption[] })),
          ),
        ),
      ).subscribe((results) => {
        for (const r of results) {
          optionsMap[r.name] = r.options;
          pending.delete(r.name);
        }
        runWave();
      });
    };
    runWave();
  }

  private buildGroupViews(
    schemaGroups: ParameterGroup[],
    props: RunProps,
    optionsByField: Record<string, FieldOption[]>,
  ): RunParameterGroupView[] {
    if (!schemaGroups.length) {
      const rows = Object.keys(props)
        .sort((a, b) => a.localeCompare(b))
        .map((name) => this.toRow(undefined, props[name], undefined, name));
      return rows.length
        ? [{ id: 'run-props', title: this.translate.instant('params.runConfig') as string, icon: 'lucideSlidersHorizontal', rows }]
        : [];
    }

    const seen = new Set<string>();
    const views: RunParameterGroupView[] = schemaGroups.map((group) => ({
      id: group.id,
      title: group.title,
      icon: groupIcon(group),
      rows: group.parameters.map((param) => {
        seen.add(param.name);
        return this.toRow(param, props[param.name], optionsByField[param.name]);
      }),
    }));

    const extra = Object.keys(props)
      .filter((name) => !seen.has(name))
      .sort((a, b) => a.localeCompare(b))
      .map((name) => this.toRow(undefined, props[name], undefined, name));
    if (extra.length) {
      views.push({ id: 'other', title: this.translate.instant('params.other') as string, icon: 'lucideEllipsis', rows: extra });
    }
    return views.filter((g) => g.rows.length > 0);
  }

  private toRow(
    param: ParameterDef | undefined,
    raw: string | undefined,
    options: FieldOption[] | undefined,
    name = param?.name ?? '',
  ): RunParameterRow {
    const value = String(raw ?? '').trim();
    return {
      name,
      label: param ? parameterFieldLabel(param) : formatFieldLabel(name),
      displayValue: param
        ? resolveApiFieldDisplayValue(param, value, options)
        : formatRunParameterDisplayValue(undefined, value),
      description: param?.description ?? '',
      isEmpty: !value,
      columnClass: parameterFieldColumnClass(param ?? {}),
    };
  }
}
