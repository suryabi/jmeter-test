import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  forwardRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCheck, lucideChevronDown, lucideX } from '@ng-icons/lucide';
import { TranslatePipe } from '@ngx-translate/core';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';

export interface PickerOption {
  label: string;
  value: string | null;
}

type PickerValue = string | null | string[];

const POSITIONS: ConnectedPosition[] = [
  { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 4 },
  { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -4 },
];

/**
 * Searchable single / multi select for long option lists (BriefingIQ API dropdowns).
 * A form control: `<app-option-picker formControlName="x" [options]="…" [multiple]="true" />`.
 * Short static lists use `hlm-select` instead.
 */
@Component({
  selector: 'app-option-picker',
  imports: [CdkConnectedOverlay, CdkOverlayOrigin, NgIcon, TranslatePipe, HlmSpinnerImports],
  providers: [
    provideIcons({ lucideChevronDown, lucideCheck, lucideX }),
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => OptionPicker), multi: true },
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      #trigger
      type="button"
      cdkOverlayOrigin
      #origin="cdkOverlayOrigin"
      [id]="inputId() || null"
      class="border-input focus-visible:border-ring focus-visible:ring-ring/50 dark:bg-input/30 flex min-h-9 w-full items-center gap-2 rounded-md border bg-transparent px-2.5 py-1 text-start text-sm shadow-xs outline-none focus-visible:ring-3 disabled:cursor-not-allowed disabled:opacity-50"
      [disabled]="isDisabled()"
      [attr.aria-expanded]="open()"
      aria-haspopup="listbox"
      (click)="toggle()"
      (blur)="onTouched()"
    >
      <span class="flex min-w-0 flex-1 flex-wrap gap-1">
        @if (multiple() && selectedOptions().length) {
          @for (opt of selectedOptions(); track opt.value) {
            <span class="bg-secondary text-secondary-foreground inline-flex max-w-full items-center gap-1 rounded px-1.5 py-0.5 text-xs">
              <span class="truncate">{{ opt.label }}</span>
              <span
                role="button"
                tabindex="-1"
                class="opacity-60 hover:opacity-100"
                [attr.aria-label]="'common.remove' | translate"
                (click)="remove(opt.value, $event)"
                ><ng-icon name="lucideX" size="12"
              /></span>
            </span>
          }
        } @else if (!multiple() && selectedOptions().length) {
          <span class="truncate">{{ selectedOptions()[0].label }}</span>
        } @else {
          <span class="text-muted-foreground truncate">{{ placeholder() }}</span>
        }
      </span>
      @if (loading()) {
        <hlm-spinner class="size-4" />
      } @else {
        <ng-icon name="lucideChevronDown" class="shrink-0 opacity-50" />
      }
    </button>

    <ng-template
      cdkConnectedOverlay
      [cdkConnectedOverlayOrigin]="origin"
      [cdkConnectedOverlayOpen]="open()"
      [cdkConnectedOverlayPositions]="positions"
      [cdkConnectedOverlayMinWidth]="triggerWidth()"
      cdkConnectedOverlayHasBackdrop
      cdkConnectedOverlayBackdropClass="cdk-overlay-transparent-backdrop"
      (backdropClick)="close()"
      (detach)="close()"
      (overlayKeydown)="onOverlayKey($event)"
    >
      <div class="bg-popover text-popover-foreground z-50 w-full max-w-[32rem] rounded-md border p-1 shadow-md">
        <input
          #search
          class="border-input mb-1 h-8 w-full rounded-sm border bg-transparent px-2 text-sm outline-none"
          [placeholder]="'common.search' | translate"
          [value]="query()"
          (input)="query.set(search.value)"
        />
        <ul role="listbox" class="max-h-64 overflow-y-auto" [attr.aria-multiselectable]="multiple()">
          @for (opt of filtered(); track opt.value ?? '__null__') {
            <li
              role="option"
              [attr.aria-selected]="isSelected(opt.value)"
              class="hover:bg-accent hover:text-accent-foreground flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm"
              (click)="pick(opt.value)"
            >
              <span class="grid size-4 shrink-0 place-items-center">
                @if (isSelected(opt.value)) {
                  <ng-icon name="lucideCheck" size="14" />
                }
              </span>
              <span class="truncate" [class.text-muted-foreground]="opt.value === null">{{ opt.label }}</span>
            </li>
          } @empty {
            <li class="text-muted-foreground px-2 py-3 text-center text-sm">{{ 'common.noOptions' | translate }}</li>
          }
        </ul>
      </div>
    </ng-template>
  `,
})
export class OptionPicker implements ControlValueAccessor {
  readonly options = input<PickerOption[]>([]);
  readonly multiple = input(false, { transform: booleanAttribute });
  readonly placeholder = input('');
  readonly loading = input(false);
  readonly inputId = input('');
  /** Fires after the user changes the selection (not on writeValue). */
  readonly changed = output<PickerValue>();

  protected readonly positions = POSITIONS;
  protected readonly open = signal(false);
  protected readonly query = signal('');
  protected readonly value = signal<PickerValue>(null);
  private readonly disabledByForm = signal(false);
  protected readonly isDisabled = computed(() => this.disabledByForm());
  protected readonly triggerWidth = signal(0);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');

  protected readonly selectedValues = computed(() => {
    const v = this.value();
    if (Array.isArray(v)) return v;
    return v == null || v === '' ? [] : [v];
  });

  protected readonly selectedOptions = computed(() => {
    const opts = this.options();
    return this.selectedValues().map((v) => opts.find((o) => o.value === v) ?? { label: v, value: v });
  });

  protected readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    const opts = this.options();
    return q ? opts.filter((o) => o.label.toLowerCase().includes(q)) : opts;
  });

  private onChange: (v: PickerValue) => void = () => undefined;
  protected onTouched: () => void = () => undefined;

  writeValue(v: PickerValue): void {
    this.value.set(this.multiple() ? (Array.isArray(v) ? [...v] : []) : Array.isArray(v) ? (v[0] ?? null) : v);
  }

  registerOnChange(fn: (v: PickerValue) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.disabledByForm.set(disabled);
    if (disabled) this.close();
  }

  protected toggle(): void {
    if (this.open()) {
      this.close();
      return;
    }
    this.triggerWidth.set(this.trigger().nativeElement.offsetWidth);
    this.query.set('');
    this.open.set(true);
  }

  protected close(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.onTouched();
  }

  protected onOverlayKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.close();
      this.trigger().nativeElement.focus();
    }
  }

  protected isSelected(v: string | null): boolean {
    if (v === null) return !this.multiple() && this.selectedValues().length === 0;
    return this.selectedValues().includes(v);
  }

  protected pick(v: string | null): void {
    if (this.multiple()) {
      if (v === null) return;
      const current = this.selectedValues();
      this.emit(current.includes(v) ? current.filter((x) => x !== v) : [...current, v]);
      return;
    }
    this.emit(v);
    this.close();
  }

  protected remove(v: string | null, event: Event): void {
    event.stopPropagation();
    this.emit(this.selectedValues().filter((x) => x !== v));
  }

  private emit(next: PickerValue): void {
    this.value.set(next);
    this.onChange(next);
    this.changed.emit(next);
  }
}
