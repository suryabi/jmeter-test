import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { STATE_DOT_CLASS, StateColor } from './state-color';

/** Small coloured circle for grids, legends and calendars: `<app-state-dot [color]="'red'" />` */
@Component({
  selector: 'app-state-dot',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': 'cls()', 'aria-hidden': 'true' },
  template: '',
})
export class StateDot {
  readonly color = input<StateColor>('gray');
  readonly size = input<'sm' | 'md'>('sm');
  protected readonly cls = computed(
    () => `inline-block shrink-0 rounded-full ${this.size() === 'sm' ? 'size-2' : 'size-3'} ${STATE_DOT_CLASS[this.color()]}`,
  );
}
