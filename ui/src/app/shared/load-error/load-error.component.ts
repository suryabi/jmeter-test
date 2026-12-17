import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCircleAlert, lucideRotateCw } from '@ng-icons/lucide';
import { TranslatePipe } from '@ngx-translate/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';

/** Inline error box with an optional retry button. */
@Component({
  selector: 'app-load-error',
  imports: [NgIcon, HlmButtonImports, TranslatePipe],
  providers: [provideIcons({ lucideCircleAlert, lucideRotateCw })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      role="alert"
      class="border-state-red-border bg-state-red-surface text-state-red-badge-fg flex items-start gap-3 rounded-lg border p-3 text-sm"
    >
      <ng-icon name="lucideCircleAlert" class="mt-0.5 shrink-0" />
      <div class="min-w-0 flex-1 break-words">
        <div class="font-medium">{{ title() || ('common.loadError' | translate) }}</div>
        <div class="opacity-90">{{ message() }}</div>
      </div>
      @if (retryable()) {
        <button hlmBtn variant="outline" size="sm" (click)="retry.emit()">
          <ng-icon name="lucideRotateCw" /> {{ 'common.retry' | translate }}
        </button>
      }
    </div>
  `,
})
export class LoadError {
  readonly message = input.required<string>();
  readonly title = input<string>('');
  readonly retryable = input(true);
  readonly retry = output<void>();
}
