import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  OnInit,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideCalendarClock,
  lucideCircleCheck,
  lucideClock,
  lucideFileText,
  lucideHistory,
  lucideInfo,
  lucidePlay,
  lucideTag,
  lucideUndo2,
} from '@ng-icons/lucide';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmInputImports } from '@spartan-ng/helm/input';
import { HlmLabelImports } from '@spartan-ng/helm/label';
import { HlmSelectImports } from '@spartan-ng/helm/select';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';
import { of, Subject } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, map, switchMap } from 'rxjs/operators';
import { toApiError } from '../../core/http/error.interceptor';
import { RunnerService } from '../../core/runner/runner.service';
import {
  FieldOption,
  ParameterDef,
  ParameterGroup,
  PlanInfo,
  RunProps,
  RunSummary,
  Schedule,
  ScheduleRecurrence,
  ScheduleRule,
} from '../../core/runner/runner.models';
import {
  instantToLocalInputValue,
  instantToUtcInputValue,
  localInputValueToInstant,
  localTimeToUtcTimeValue,
  utcInputValueToInstant,
  utcTimeToLocalTimeValue,
} from '../../core/runner/utils/describe-recurrence';
import { formatFieldLabel, parameterFieldLabel } from '../../core/runner/utils/format-field-label';
import { GROUP_ICONS, groupIcon } from '../../core/runner/utils/group-icon';
import { parameterFieldColumnClass } from '../../core/runner/utils/parameter-grid-column';
import { LoadError } from '../../shared/load-error/load-error.component';
import { OptionPicker } from '../../shared/option-picker/option-picker.component';

type ControlValue = string | boolean | string[] | null;
type RecurrenceType = 'once' | 'daily' | 'cron';

export interface StartRunPayload {
  label: string;
  planFile: string;
  props: RunProps;
}

export interface ScheduleSavePayload {
  label: string;
  planFile: string;
  baseProps: RunProps;
  rules: ScheduleRule[];
  recurrence: ScheduleRecurrence;
}

/**
 * Plan picker + parameter form generated from the plan's JMX arguments (see jmx-parameters.js).
 * Used by "New run" (mode run) and "New / edit schedule" (mode schedule: adds recurrence and date rules).
 */
@Component({
  selector: 'app-start-run-form',
  imports: [
    ReactiveFormsModule,
    DatePipe,
    NgIcon,
    TranslatePipe,
    HlmButtonImports,
    HlmInputImports,
    HlmLabelImports,
    HlmSelectImports,
    HlmSpinnerImports,
    LoadError,
    OptionPicker,
  ],
  providers: [
    provideIcons({
      ...GROUP_ICONS,
      lucideCalendarClock,
      lucideCircleCheck,
      lucideClock,
      lucideFileText,
      lucideHistory,
      lucideInfo,
      lucidePlay,
      lucideTag,
      lucideUndo2,
    }),
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './start-run-form.component.html',
})
export class StartRunFormComponent implements OnInit {
  private readonly runner = inject(RunnerService);
  private readonly translate = inject(TranslateService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly priorRuns = input<RunSummary[]>([]);
  readonly mode = input<'run' | 'schedule'>('run');
  /** Schedule mode only: an existing schedule to pre-fill for editing. */
  readonly initialSchedule = input<Schedule | null>(null);
  readonly start = output<StartRunPayload>();
  readonly scheduleSave = output<ScheduleSavePayload>();

  protected readonly groupIcon = groupIcon;

  /* ---------- form state ---------- */
  protected readonly form = signal<FormGroup>(this.newForm({}));
  protected readonly plans = signal<PlanInfo[]>([]);
  protected readonly selectedPlan = signal<PlanInfo | null>(null);
  protected readonly parameterGroups = signal<ParameterGroup[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadError = signal('');
  protected readonly submitting = signal(false);
  protected readonly activeGroupId = signal('global');
  protected readonly showHiddenFields = signal(false);
  protected readonly fieldOptions = signal<Record<string, FieldOption[]>>({});
  protected readonly fieldOptionsLoading = signal<Record<string, boolean>>({});
  protected readonly fieldOptionsError = signal<Record<string, string>>({});
  protected readonly selectedPriorRunId = signal<string | null>(null);
  protected readonly propsLoadNotice = signal('');
  /** Bumped on every form value change so computed() below re-evaluates. */
  private readonly formVersion = signal(0);

  /* ---------- schedule state ---------- */
  /** Schedule mode only: date-type param name -> "today + N days" offset. */
  protected readonly dateRules = signal<Record<string, number>>({});
  protected readonly recurrenceType = signal<RecurrenceType>('daily');
  /** UTC "HH:MM" — the value sent to the server. */
  protected readonly recurrenceTime = signal('00:00');
  /** The "once" instant (a real Date; inputs show it as UTC and as local time). */
  protected readonly recurrenceOnceAt = signal<Date | null>(null);
  protected readonly recurrenceCronExpression = signal('');
  protected readonly recurrenceCronTouched = signal(false);
  protected readonly cronPreview = signal<string | null>(null);
  protected readonly cronPreviewLoading = signal(false);
  protected readonly cronPreviewError = signal('');
  private readonly cronExpressionChanges = new Subject<string>();

  protected readonly recurrenceTimeLocal = computed(() => utcTimeToLocalTimeValue(this.recurrenceTime()));
  protected readonly recurrenceOnceUtcValue = computed(() => instantToUtcInputValue(this.recurrenceOnceAt()));
  protected readonly recurrenceOnceLocalValue = computed(() => instantToLocalInputValue(this.recurrenceOnceAt()));
  protected readonly recurrenceOnceInPast = computed(() => {
    if (this.recurrenceType() !== 'once') return false;
    const at = this.recurrenceOnceAt();
    return !at || at <= new Date();
  });
  protected readonly recurrenceCronMissing = computed(
    () => this.recurrenceType() === 'cron' && !this.recurrenceCronExpression().trim(),
  );

  protected readonly visibleParameterGroups = computed(() => {
    const showHidden = this.showHiddenFields();
    return this.parameterGroups().filter((group) => group.parameters.some((p) => showHidden || !this.isUiHiddenParam(p)));
  });
  protected readonly activeGroup = computed(() => {
    const visible = this.visibleParameterGroups();
    return visible.find((group) => group.id === this.activeGroupId()) ?? visible[0];
  });
  protected readonly hasHiddenParameters = computed(() =>
    this.parameterGroups().some((group) => group.parameters.some((param) => this.isUiHiddenParam(param))),
  );
  protected readonly priorRunOptions = computed(() =>
    this.priorRuns().map((run) => ({ value: run.id, label: this.formatPriorRunLabel(run) })),
  );
  protected readonly formInvalid = computed(() => {
    this.formVersion();
    return this.form().invalid;
  });

  /** Set when applyPropsFromRun is called before plans/parameters finished loading. */
  private pendingApplyRun: RunSummary | null = null;
  private pendingPropsFromRun: RunProps | null = null;
  private pendingPropsSourceLabel = '';
  private appliedInitialSchedule = false;

  ngOnInit(): void {
    this.runner.getPlans().subscribe({
      next: ({ plans }) => {
        const schedule = this.initialSchedule();
        this.plans.set(plans);
        const plan = schedule ? (plans.find((p) => p.file === schedule.planFile) ?? plans[0]) : plans[0];
        this.selectedPlan.set(plan ?? null);
        this.fetchParameters(plan?.file ?? null);
      },
      error: (err: unknown) => {
        this.loadError.set(toApiError(err).message);
        this.loading.set(false);
      },
    });

    this.cronExpressionChanges
      .pipe(
        debounceTime(500),
        distinctUntilChanged(),
        switchMap((expression) => {
          if (!expression.trim()) return of({ nextRunAt: null, error: '' });
          this.cronPreviewLoading.set(true);
          return this.runner.previewRecurrence({ type: 'cron', expression }).pipe(
            map((res) => ({ nextRunAt: res.nextRunAt, error: '' })),
            catchError((err: unknown) =>
              of({ nextRunAt: null, error: toApiError(err).message || this.t('startRun.cronInvalid') }),
            ),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ nextRunAt, error }) => {
        this.cronPreviewLoading.set(false);
        this.cronPreview.set(nextRunAt);
        this.cronPreviewError.set(error);
      });
  }

  /* ---------- public API used by the pages ---------- */

  setSubmitting(value: boolean): void {
    this.submitting.set(value);
  }

  /** Pre-fill the form from a previous run ("Copy parameters from", Reuse buttons, or ?fromRun=). */
  applyPropsFromRun(run: RunSummary): void {
    if (this.loading()) {
      this.pendingApplyRun = run;
      return;
    }
    this.selectedPriorRunId.set(run.id);
    this.propsLoadNotice.set('');
    this.pendingPropsFromRun = null;
    this.pendingPropsSourceLabel = '';

    const props = run.props ?? {};
    const sourceLabel = run.label?.trim() || run.id.substring(0, 8);
    this.form().get('label')?.setValue(this.suggestRerunLabel(sourceLabel), { emitEvent: false });

    const planFile = run.planFile?.trim();
    if (planFile && this.selectedPlan()?.file !== planFile) {
      const plan = this.plans().find((entry) => entry.file === planFile);
      if (plan) {
        this.pendingPropsFromRun = props;
        this.pendingPropsSourceLabel = sourceLabel;
        this.switchPlan(plan);
        return;
      }
      this.propsLoadNotice.set(
        this.t('startRun.loadedFromMissingPlan', {
          source: sourceLabel,
          plan: planFile,
          current: this.selectedPlan()?.file ?? '',
        }),
      );
    }

    this.applyPropsToForm(props);
    this.loadDropdownOptions();
    if (!this.propsLoadNotice()) this.propsLoadNotice.set(this.t('startRun.loadedFrom', { source: sourceLabel }));
    this.syncEnableIfStates();
    this.touch();
  }

  /* ---------- template handlers ---------- */

  protected onPlanFileChange(file: unknown): void {
    const plan = this.plans().find((p) => p.file === file) ?? null;
    if (!this.pendingPropsFromRun) {
      this.selectedPriorRunId.set(null);
      this.propsLoadNotice.set('');
    }
    this.switchPlan(plan);
  }

  protected onPriorRunSelected(runId: unknown): void {
    const id = typeof runId === 'string' && runId ? runId : null;
    if (!id) {
      this.selectedPriorRunId.set(null);
      this.propsLoadNotice.set('');
      return;
    }
    const run = this.priorRuns().find((entry) => entry.id === id);
    if (run) this.applyPropsFromRun(run);
  }

  protected resetToDefaults(): void {
    this.selectedPriorRunId.set(null);
    this.propsLoadNotice.set('');
    this.pendingPropsFromRun = null;
    this.pendingPropsSourceLabel = '';
    for (const param of this.allParams()) {
      this.form().get(param.name)?.setValue(this.defaultControlValue(param), { emitEvent: false });
    }
    this.loadDropdownOptions();
    this.syncEnableIfStates();
    this.touch();
  }

  protected onShowHiddenFieldsChange(enabled: boolean): void {
    this.showHiddenFields.set(enabled);
    if (enabled) this.loadDropdownOptions();
  }

  protected onDropdownChange(fieldName: string): void {
    queueMicrotask(() => {
      if (this.fieldHasDependents(fieldName)) this.onDependencyChanged(fieldName);
    });
  }

  protected onFormSubmit(): void {
    if (this.mode() === 'schedule') this.submitSchedule();
    else this.submitRun();
  }

  protected onRecurrenceTypeChange(type: RecurrenceType): void {
    this.recurrenceType.set(type);
    if (type === 'once' && this.recurrenceOnceInPast()) {
      const next = new Date();
      next.setUTCHours(next.getUTCHours() + 1, 0, 0, 0);
      this.recurrenceOnceAt.set(next);
    }
    if (type === 'cron') {
      this.recurrenceCronTouched.set(false);
      this.cronExpressionChanges.next(this.recurrenceCronExpression());
    }
  }

  protected onRecurrenceTimeUtcChange(value: string): void {
    this.recurrenceTime.set(value || '00:00');
  }

  protected onRecurrenceTimeLocalChange(value: string): void {
    this.recurrenceTime.set(localTimeToUtcTimeValue(value || '00:00'));
  }

  protected onRecurrenceOnceUtcChange(value: string): void {
    this.recurrenceOnceAt.set(utcInputValueToInstant(value));
  }

  protected onRecurrenceOnceLocalChange(value: string): void {
    this.recurrenceOnceAt.set(localInputValueToInstant(value));
  }

  protected onCronExpressionChange(value: string): void {
    this.recurrenceCronExpression.set(value);
    this.cronExpressionChanges.next(value);
  }

  protected isDateRuleEnabled(param: ParameterDef): boolean {
    return this.dateRules()[param.name] != null;
  }

  protected toggleDateRule(param: ParameterDef, enabled: boolean): void {
    const control = this.form().get(param.name);
    if (enabled) {
      this.dateRules.update((rules) => ({ ...rules, [param.name]: rules[param.name] ?? 15 }));
      control?.disable({ emitEvent: false });
    } else {
      this.dateRules.update((rules) => {
        const next = { ...rules };
        delete next[param.name];
        return next;
      });
      control?.enable({ emitEvent: false });
    }
  }

  protected setDateRuleDays(param: ParameterDef, value: string): void {
    const days = Number(value);
    this.dateRules.update((rules) => ({ ...rules, [param.name]: Number.isFinite(days) ? days : 0 }));
  }

  /* ---------- template helpers ---------- */

  protected fieldLabel(param: ParameterDef): string {
    return parameterFieldLabel(param);
  }

  protected fieldColumnClass(param: ParameterDef): string {
    return parameterFieldColumnClass(param);
  }

  protected isUiHiddenParam(param: ParameterDef): boolean {
    return !!param.hidden || param.kind === 'header';
  }

  protected visibleParameters(group: ParameterGroup): ParameterDef[] {
    const showHidden = this.showHiddenFields();
    return group.parameters.filter((param) => showHidden || !this.isUiHiddenParam(param));
  }

  protected boolValue(name: string): boolean {
    this.formVersion();
    return !!this.form().get(name)?.value;
  }

  /** True when ENABLE_IF / DISABLE_IF conditions allow editing this field. */
  protected isParamEnabled(param: ParameterDef): boolean {
    const form = this.form();
    const enable = param.enableIf;
    if (enable?.field) {
      const current = this.normalizeEnableIfValue(form.get(enable.field)?.value);
      if (current !== this.normalizeEnableIfValue(enable.value)) return false;
    }
    const disable = param.disableIf;
    if (disable?.field) {
      const nonempty = this.isFieldNonEmpty(form.get(disable.field)?.value);
      if (disable.value === 'nonempty' && nonempty) return false;
      if (disable.value === 'empty' && !nonempty) return false;
    }
    return true;
  }

  protected dependenciesReady(param: ParameterDef): boolean {
    const deps = param.apiConfig?.depends ?? [];
    if (!deps.length) return true;
    const raw = this.form().getRawValue() as Record<string, ControlValue>;
    return deps.every((dep) => String(raw[dep] ?? '').trim());
  }

  protected dropdownOptions(param: ParameterDef): FieldOption[] {
    if (!this.dependenciesReady(param)) return [];
    const options = this.fieldOptions()[param.name] || [];
    if (param.type === 'dropdown' && !param.required) {
      return [{ label: this.t('startRun.selectOption'), value: null }, ...options];
    }
    return options;
  }

  protected dropdownPlaceholder(param: ParameterDef): string {
    if (this.fieldOptionsLoading()[param.name]) return this.t('startRun.loadingOptions');
    if (this.dependenciesReady(param)) {
      if (param.type === 'multiselect' && !this.dropdownOptions(param).length) return this.t('startRun.noOptions');
      return this.t('startRun.selectOption');
    }
    const labels = (param.apiConfig?.depends ?? []).map((dep) => {
      const parent = this.findParam(dep);
      return parent ? this.fieldLabel(parent) : formatFieldLabel(dep);
    });
    return this.t('startRun.selectFirst', { fields: labels.join(this.t('startRun.and')) });
  }

  /* ---------- loading ---------- */

  private switchPlan(plan: PlanInfo | null): void {
    this.selectedPlan.set(plan);
    this.parameterGroups.set([]);
    this.showHiddenFields.set(false);
    this.loadError.set('');
    this.loading.set(true);
    this.fetchParameters(plan?.file ?? null);
  }

  private fetchParameters(planFile: string | null): void {
    this.runner.getParameters(planFile).subscribe({
      next: (schema) => {
        this.parameterGroups.set(schema.groups);
        this.fieldOptions.set({});
        this.fieldOptionsLoading.set({});
        this.fieldOptionsError.set({});
        this.dateRules.set({});
        this.buildForm(schema.groups);
        this.loadDropdownOptions();
        if (schema.groups.length > 0) this.activeGroupId.set(schema.groups[0].id);
        this.loading.set(false);
        this.finishPendingPropsLoad();
        if (this.pendingApplyRun) {
          const run = this.pendingApplyRun;
          this.pendingApplyRun = null;
          this.applyPropsFromRun(run);
        }
        const schedule = this.initialSchedule();
        if (schedule && !this.appliedInitialSchedule) {
          this.appliedInitialSchedule = true;
          this.applyScheduleToForm(schedule);
        }
        this.touch();
      },
      error: (err: unknown) => {
        this.loadError.set(toApiError(err).message);
        this.loading.set(false);
        this.pendingPropsFromRun = null;
        this.pendingPropsSourceLabel = '';
      },
    });
  }

  private newForm(controls: Record<string, FormControl<ControlValue>>): FormGroup {
    return new FormGroup({ label: new FormControl<ControlValue>('sample-run', { nonNullable: true }), ...controls });
  }

  private buildForm(groups: ParameterGroup[]): void {
    const controls: Record<string, FormControl<ControlValue>> = {};
    for (const group of groups) {
      for (const param of group.parameters) controls[param.name] = this.createControl(param);
    }
    const label = this.form().get('label')?.value ?? 'sample-run';
    const form = this.newForm(controls);
    form.get('label')?.setValue(label, { emitEvent: false });
    this.form.set(form);
    this.syncEnableIfStates();
    form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      if (this.form() !== form) return;
      this.syncEnableIfStates();
      this.formVersion.update((v) => v + 1);
    });
  }

  private createControl(param: ParameterDef): FormControl<ControlValue> {
    const validators = param.required && !param.hidden ? [Validators.required] : [];
    const nonNullable = !(param.type === 'dropdown' && !param.required && !param.hidden);
    return new FormControl<ControlValue>(this.defaultControlValue(param), { validators, nonNullable });
  }

  private syncEnableIfStates(): void {
    for (const param of this.allParams()) {
      if (!param.enableIf && !param.disableIf) continue;
      const control = this.form().get(param.name);
      if (!control) continue;
      const enabled = this.isParamEnabled(param);
      if (enabled && control.disabled) {
        control.enable({ emitEvent: false });
      } else if (!enabled && control.enabled) {
        control.disable({ emitEvent: false });
        control.setValue(this.emptyControlValue(param), { emitEvent: false });
      }
    }
  }

  private finishPendingPropsLoad(): void {
    if (!this.pendingPropsFromRun) return;
    const sourceLabel = this.pendingPropsSourceLabel || this.t('startRun.previousRun');
    const props = this.pendingPropsFromRun;
    this.pendingPropsFromRun = null;
    this.pendingPropsSourceLabel = '';
    this.applyPropsToForm(props);
    this.loadDropdownOptions();
    this.propsLoadNotice.set(this.t('startRun.loadedFrom', { source: sourceLabel }));
    this.syncEnableIfStates();
  }

  private applyPropsToForm(props: RunProps): void {
    let applied = 0;
    for (const param of this.allParams()) {
      const control = this.form().get(param.name);
      const raw = props[param.name];
      if (!control || raw === undefined) continue;
      control.setValue(this.controlValueFromProp(param, raw), { emitEvent: false });
      applied += 1;
    }
    if (applied === 0 && Object.keys(props).length > 0) this.propsLoadNotice.set(this.t('startRun.noMatchingParams'));
  }

  private applyScheduleToForm(schedule: Schedule): void {
    this.form().get('label')?.setValue(schedule.label, { emitEvent: false });
    this.applyPropsToForm(schedule.baseProps);

    const rules: Record<string, number> = {};
    for (const rule of schedule.rules) {
      if (rule.type === 'dateOffset') {
        rules[rule.field] = rule.days;
        this.form().get(rule.field)?.disable({ emitEvent: false });
      }
    }
    this.dateRules.set(rules);

    const recurrence = schedule.recurrence;
    if (recurrence.type === 'once') {
      this.recurrenceType.set('once');
      this.recurrenceOnceAt.set(new Date(recurrence.at));
    } else if (recurrence.type === 'cron') {
      this.recurrenceType.set('cron');
      this.recurrenceCronExpression.set(recurrence.expression);
      this.recurrenceCronTouched.set(true);
      this.cronExpressionChanges.next(recurrence.expression);
    } else {
      this.recurrenceType.set('daily');
      this.recurrenceTime.set(recurrence.time);
    }

    this.loadDropdownOptions();
    this.syncEnableIfStates();
  }

  /* ---------- submit ---------- */

  private collectProps(): RunProps {
    const raw = this.form().getRawValue() as Record<string, ControlValue | undefined>;
    const props: RunProps = {};
    for (const param of this.allParams()) props[param.name] = this.serializeValue(param, this.valueForProp(param, raw));
    return props;
  }

  private submitRun(): void {
    if (this.form().invalid || this.submitting() || this.loading()) return;
    const label = String(this.form().get('label')?.value ?? 'sample-run');
    this.start.emit({ label, planFile: this.selectedPlan()?.file ?? '', props: this.collectProps() });
  }

  private submitSchedule(): void {
    if (
      this.form().invalid ||
      this.submitting() ||
      this.loading() ||
      this.recurrenceOnceInPast() ||
      this.recurrenceCronMissing()
    ) {
      return;
    }
    const label = String(this.form().get('label')?.value ?? 'sample-run');
    const rules: ScheduleRule[] = Object.entries(this.dateRules())
      .filter(([, days]) => days != null && Number.isFinite(days))
      .map(([field, days]) => ({ field, type: 'dateOffset' as const, days: Number(days) }));

    let recurrence: ScheduleRecurrence;
    if (this.recurrenceType() === 'once') {
      recurrence = { type: 'once', at: (this.recurrenceOnceAt() ?? new Date()).toISOString() };
    } else if (this.recurrenceType() === 'cron') {
      recurrence = { type: 'cron', expression: this.recurrenceCronExpression().trim() };
    } else {
      recurrence = { type: 'daily', time: this.recurrenceTime() };
    }

    this.scheduleSave.emit({
      label,
      planFile: this.selectedPlan()?.file ?? '',
      baseProps: this.collectProps(),
      rules,
      recurrence,
    });
  }

  /* ---------- value conversion ---------- */

  private emptyControlValue(param: ParameterDef): ControlValue {
    if (param.type === 'boolean') return false;
    if (param.type === 'multiselect') return [];
    if (param.type === 'dropdown' && !param.required) return null;
    return '';
  }

  private defaultControlValue(param: ParameterDef): ControlValue {
    return this.controlValueFromProp(param, param.defaultValue);
  }

  private controlValueFromProp(param: ParameterDef, raw: string): ControlValue {
    if (param.type === 'boolean') return raw === 'true';
    if (param.type === 'multiselect') {
      return raw
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
    }
    if (param.type === 'dropdown' && !param.required) return raw.trim() || null;
    return raw;
  }

  private serializeValue(param: ParameterDef, value: ControlValue | undefined): string {
    if (param.type === 'boolean') return value ? 'true' : 'false';
    if (param.type === 'multiselect') {
      const values = Array.isArray(value)
        ? value
        : String(value ?? '')
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean);
      return values.join(',');
    }
    return String(value ?? '');
  }

  private valueForProp(param: ParameterDef, raw: Record<string, ControlValue | undefined>): ControlValue {
    if (!this.isParamEnabled(param)) return this.emptyControlValue(param);
    const value = raw[param.name];
    return value === undefined ? this.emptyControlValue(param) : value;
  }

  private isFieldNonEmpty(value: unknown): boolean {
    if (value == null) return false;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === 'boolean') return value;
    const text = String(value).trim();
    if (!text) return false;
    if (text.startsWith('[')) {
      try {
        const parsed = JSON.parse(text) as unknown;
        if (Array.isArray(parsed)) return parsed.length > 0;
      } catch {
        /* treat as non-empty string */
      }
    }
    return true;
  }

  private normalizeEnableIfValue(value: unknown): string {
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    return String(value ?? '')
      .trim()
      .toLowerCase();
  }

  private formatPriorRunLabel(run: RunSummary): string {
    const name = run.label?.trim() || this.t('runs.unnamed');
    const started = run.startedAt
      ? new Date(run.startedAt).toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })
      : '—';
    const plan = run.planFile ? run.planFile.replace(/\.jmx$/i, '') : 'plan';
    return `${name} · ${plan} · ${started} · ${run.status}`;
  }

  private suggestRerunLabel(sourceLabel: string): string {
    const base = sourceLabel.trim() || 'run';
    const suffix = '-rerun';
    if (base.endsWith(suffix) || /-rerun-\d+$/.test(base)) {
      const match = base.match(/-rerun(?:-(\d+))?$/);
      const next = match?.[1] ? Number(match[1]) + 1 : 2;
      return base.replace(/-rerun(?:-\d+)?$/, `${suffix}-${next}`);
    }
    return `${base}${suffix}`;
  }

  /* ---------- API dropdowns ---------- */

  private allParams(): ParameterDef[] {
    return this.parameterGroups().flatMap((group) => group.parameters);
  }

  private findParam(name: string): ParameterDef | undefined {
    return this.allParams().find((param) => param.name === name);
  }

  private isApiOptionsField(param: ParameterDef): boolean {
    return (param.type === 'dropdown' || param.type === 'multiselect') && !!param.apiConfig;
  }

  private allApiDropdownParams(): ParameterDef[] {
    return this.allParams().filter((param) => this.isApiOptionsField(param));
  }

  private fieldHasDependents(fieldName: string): boolean {
    return this.allApiDropdownParams().some((param) => param.apiConfig?.depends?.includes(fieldName));
  }

  private collectDependents(fieldName: string): string[] {
    const dependents: string[] = [];
    const queue = [fieldName];
    const seen = new Set<string>();
    while (queue.length) {
      const current = queue.shift();
      if (!current) continue;
      for (const param of this.allApiDropdownParams()) {
        if (!param.apiConfig?.depends?.includes(current) || seen.has(param.name)) continue;
        seen.add(param.name);
        dependents.push(param.name);
        queue.push(param.name);
      }
    }
    return dependents;
  }

  private onDependencyChanged(changedField: string): void {
    const dependents = this.collectDependents(changedField);
    for (const name of dependents) {
      const param = this.findParam(name);
      // Parent changed — wipe the selection (do not restore JMX defaults).
      if (param) this.form().get(name)?.setValue(this.emptyControlValue(param), { emitEvent: false });
      this.setOptionsState(name, [], false, '');
    }
    for (const name of dependents) {
      const param = this.findParam(name);
      if (param) this.loadFieldOptions(param);
    }
  }

  private loadDropdownOptions(): void {
    for (const param of this.allApiDropdownParams()) this.loadFieldOptions(param);
  }

  private setOptionsState(name: string, options: FieldOption[] | null, loading: boolean, error: string): void {
    if (options) this.fieldOptions.update((m) => ({ ...m, [name]: options }));
    this.fieldOptionsLoading.update((m) => ({ ...m, [name]: loading }));
    this.fieldOptionsError.update((m) => ({ ...m, [name]: error }));
  }

  private loadFieldOptions(param: ParameterDef): void {
    if (!this.isApiOptionsField(param)) return;
    if (!this.dependenciesReady(param)) {
      this.setOptionsState(param.name, [], false, '');
      return;
    }
    this.setOptionsState(param.name, null, true, '');
    this.runner
      .getFieldOptions({ planFile: this.selectedPlan()?.file, field: param.name, props: this.collectProps() })
      .subscribe({
        next: (response) => {
          this.setOptionsState(param.name, response.options, false, '');
          this.applyLoadedOptionsSelection(param, response.options);
          this.touch();
        },
        error: (err: unknown) => {
          this.setOptionsState(param.name, null, false, toApiError(err).message || this.t('startRun.optionsFailed'));
        },
      });
  }

  private applyLoadedOptionsSelection(param: ParameterDef, options: FieldOption[]): void {
    const control = this.form().get(param.name);
    if (!control || !options.length) return;

    const previous = this.serializeValue(param, control.value as ControlValue);
    // Keep whatever is in the control (including the JMX default set at form build), matched to real options.
    const matched = this.matchOptionValues(options, this.valuesFromControl(param, control.value as ControlValue));

    if (param.type === 'multiselect') {
      if (matched.length) control.setValue([...matched], { emitEvent: false });
    } else if (matched[0]) {
      control.setValue(matched[0], { emitEvent: false });
    }

    this.applyDefaultPopulateFirstElement(param, options);
    const next = this.serializeValue(param, control.value as ControlValue);
    if (next !== previous && this.fieldHasDependents(param.name)) this.onDependencyChanged(param.name);
  }

  private valuesFromControl(param: ParameterDef, current: ControlValue): string[] {
    if (param.type === 'multiselect') {
      return Array.isArray(current) ? current.map((entry) => String(entry).trim()).filter(Boolean) : [];
    }
    const value = String(current ?? '').trim();
    return value ? [value] : [];
  }

  private matchOptionValues(options: FieldOption[], preferred: string[]): string[] {
    const seen = new Set<string>();
    const matched: string[] = [];
    for (const token of preferred) {
      const value = this.findOptionValue(options, token);
      if (value != null && value !== '' && !seen.has(value)) {
        seen.add(value);
        matched.push(value);
      }
    }
    return matched;
  }

  private findOptionValue(options: FieldOption[], token: string): string | null | undefined {
    const needle = token.trim();
    if (!needle) return undefined;
    const normalized = needle.toLowerCase();
    const hit = options.find(
      (option) =>
        option.value === needle ||
        (option.value != null &&
          (option.value.toLowerCase() === normalized ||
            option.label.toLowerCase() === normalized ||
            option.label.toLowerCase().replace(/\s+/g, '') === normalized.replace(/\s+/g, ''))),
    );
    return hit ? hit.value : undefined;
  }

  private applyDefaultPopulateFirstElement(param: ParameterDef, options: FieldOption[]): void {
    if (!param.apiConfig?.defaultPopulateFirstElement || !options.length) return;
    const control = this.form().get(param.name);
    if (!control) return;

    const current = control.value as ControlValue;
    const valid =
      param.type === 'multiselect'
        ? Array.isArray(current) && current.length > 0 && current.every((v) => options.some((o) => o.value === v))
        : current != null && String(current).trim() !== '' && options.some((o) => o.value === String(current));
    if (valid) return;

    const firstValue = options.find((option) => option.value != null && option.value !== '')?.value;
    if (firstValue == null) return;
    control.setValue(param.type === 'multiselect' ? [firstValue] : firstValue);
    this.onDropdownChange(param.name);
  }

  /* ---------- misc ---------- */

  private t(key: string, params?: Record<string, unknown>): string {
    return this.translate.instant(key, params) as string;
  }

  /** Programmatic form changes don't fire template events; tell OnPush to re-render. */
  private touch(): void {
    this.formVersion.update((v) => v + 1);
    this.cdr.markForCheck();
  }
}
