import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArrowLeft } from '@ng-icons/lucide';
import { TranslatePipe } from '@ngx-translate/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { LoadError } from '../../shared/load-error/load-error.component';
import { PlanInsightsEditorComponent } from './plan-insights-editor.component';

/** `plans/:planFile/insights` — the route param arrives through component input binding. */
@Component({
  selector: 'app-plan-insights-page',
  imports: [RouterLink, NgIcon, TranslatePipe, HlmButtonImports, LoadError, PlanInsightsEditorComponent],
  providers: [provideIcons({ lucideArrowLeft })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="grid gap-6">
      <div>
        <a hlmBtn variant="ghost" size="sm" routerLink="/plans">
          <ng-icon name="lucideArrowLeft" /> {{ 'plans.back' | translate }}
        </a>
      </div>
      @if (plan()) {
        <app-plan-insights-editor [planFile]="plan()" />
      } @else {
        <app-load-error [message]="'insights.noPlan' | translate" [retryable]="false" />
      }
    </div>
  `,
})
export class PlanInsightsPage {
  readonly planFile = input<string>('');
  protected readonly plan = computed(() => {
    const raw = (this.planFile() ?? '').trim();
    if (!raw) return '';
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  });
}
