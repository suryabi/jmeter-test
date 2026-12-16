import { booleanAttribute, ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { STATE_BADGE_CLASS, STATE_DOT_CLASS, StateColor } from './state-color';

/** Pill in a state colour: `<app-state-badge [color]="'green'" [dot]="true">Active</app-state-badge>` */
@Component({
  selector: 'app-state-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': 'cls()' },
  template: `@if (dot()) {
      <span class="size-1.5 rounded-full" [class]="dotCls()"></span>
    }
    <ng-content />`,
})
export class StateBadge {
  readonly color = input<StateColor>('gray');
  readonly dot = input(false, { transform: booleanAttribute });
  protected readonly cls = computed(
    () =>
      `inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${STATE_BADGE_CLASS[this.color()]}`,
  );
  protected readonly dotCls = computed(() => STATE_DOT_CLASS[this.color()]);
}
