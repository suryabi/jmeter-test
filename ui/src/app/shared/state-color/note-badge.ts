import { ChangeDetectionStrategy, Component } from '@angular/core';

/** Badge for notes and annotations, using the --note-* tokens: `<app-note-badge>Note</app-note-badge>` */
@Component({
  selector: 'app-note-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class:
      'bg-note-badge-bg text-note-badge-fg border-note-border inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
  },
  template: '<ng-content />',
})
export class NoteBadge {}
