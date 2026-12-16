import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucidePlus } from '@ng-icons/lucide';
import { TranslatePipe } from '@ngx-translate/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';

export interface InsightGuideTemplate {
  id: string;
  /** Translation key. */
  label: string;
  description: string;
}

export interface InsightGuideContext {
  templates: InsightGuideTemplate[];
}

const KINDS = ['scope_open', 'field', 'step', 'run_field', 'summary', 'ui'] as const;

const TAGS: { tag: string; key: string }[] = [
  { tag: 'entity=', key: 'entity' },
  { tag: 'scope=', key: 'scope' },
  { tag: 'match=`…`', key: 'match' },
  { tag: 'label=`…`', key: 'label' },
  { tag: 'set= + group=N', key: 'set' },
  { tag: 'link.index=$1', key: 'link' },
  { tag: 'onlyIfEmpty=true', key: 'onlyIfEmpty' },
  { tag: 'counts=', key: 'counts' },
];

const EXAMPLES: { key: string; rule: string }[] = [
  {
    key: 'openRequest',
    rule: 'kind=scope_open entity=request match=`Request (\\d+)/(\\d+) Creation Started` index=$1 total=$2 status=started',
  },
  {
    key: 'openPresenter',
    rule: 'kind=scope_open entity=presenter match=`Presenter #(\\d+): will be assigned` index=$1 total=$presentersPlanned status=started',
  },
  {
    key: 'scopedStep',
    rule: 'kind=step scope=presenter match=`Presenter created (\\d+)/(\\d+) id=(\\S+)` link.index=$1 label=`Presenter $index/$total created` status=success',
  },
];

/** Insight rule syntax reference. Picking a template closes the dialog with it. */
@Component({
  selector: 'app-plan-insights-guide',
  imports: [NgIcon, TranslatePipe, HlmButtonImports, HlmDialogImports],
  providers: [provideIcons({ lucidePlus })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <hlm-dialog-header>
      <h3 hlmDialogTitle>{{ 'insights.guide.title' | translate }}</h3>
      <p hlmDialogDescription>{{ 'insights.guide.intro' | translate }}</p>
    </hlm-dialog-header>

    <div class="grid max-h-[70vh] w-[min(56rem,90vw)] gap-5 overflow-y-auto text-sm md:grid-cols-2">
      <section class="grid content-start gap-2">
        <h4 class="font-medium">{{ 'insights.guide.howTitle' | translate }}</h4>
        <ol class="text-muted-foreground list-decimal space-y-1 ps-5">
          @for (i of [1, 2, 3, 4]; track i) {
            <li>{{ 'insights.guide.how' + i | translate }}</li>
          }
        </ol>
      </section>

      <section class="grid content-start gap-2">
        <h4 class="font-medium">{{ 'insights.guide.kindsTitle' | translate }}</h4>
        <dl class="grid gap-1.5">
          @for (kind of kinds; track kind) {
            <div>
              <dt><code class="bg-muted rounded px-1 text-xs">{{ kind }}</code></dt>
              <dd class="text-muted-foreground">{{ 'insights.guide.kind.' + kind | translate }}</dd>
            </div>
          }
        </dl>
      </section>

      <section class="grid content-start gap-2">
        <h4 class="font-medium">{{ 'insights.guide.tagsTitle' | translate }}</h4>
        <ul class="grid gap-1">
          @for (t of tags; track t.key) {
            <li class="text-muted-foreground">
              <code class="bg-muted text-foreground rounded px-1 text-xs">{{ t.tag }}</code>
              {{ 'insights.guide.tag.' + t.key | translate }}
            </li>
          }
        </ul>
      </section>

      <section class="grid content-start gap-2">
        <h4 class="font-medium">{{ 'insights.guide.templatesTitle' | translate }}</h4>
        <p class="text-muted-foreground">{{ 'insights.guide.templatesHint' | translate }}</p>
        <div class="flex flex-wrap gap-2">
          @for (template of ctx.templates; track template.id) {
            <button hlmBtn variant="outline" size="sm" (click)="ref.close(template)">
              <ng-icon name="lucidePlus" /> {{ template.label | translate }}
            </button>
          }
        </div>
      </section>

      <section class="grid content-start gap-2 md:col-span-2">
        <h4 class="font-medium">{{ 'insights.guide.examplesTitle' | translate }}</h4>
        @for (ex of examples; track ex.key) {
          <div class="grid gap-1">
            <span class="text-muted-foreground text-xs">{{ 'insights.guide.example.' + ex.key | translate }}</span>
            <pre class="bg-muted overflow-x-auto rounded-md p-2 font-mono text-xs">{{ ex.rule }}</pre>
          </div>
        }
      </section>

      <section class="grid content-start gap-2 md:col-span-2">
        <h4 class="font-medium">{{ 'insights.guide.tipsTitle' | translate }}</h4>
        <ul class="text-muted-foreground list-disc space-y-1 ps-5">
          @for (i of [1, 2, 3, 4]; track i) {
            <li>{{ 'insights.guide.tip' + i | translate }}</li>
          }
        </ul>
      </section>
    </div>

    <hlm-dialog-footer>
      <button hlmBtn variant="outline" (click)="ref.close(undefined)">{{ 'common.close' | translate }}</button>
    </hlm-dialog-footer>
  `,
})
export class PlanInsightsGuideComponent {
  protected readonly ref = inject<BrnDialogRef<InsightGuideTemplate | undefined>>(BrnDialogRef);
  protected readonly ctx = injectBrnDialogContext<InsightGuideContext>();
  protected readonly kinds = KINDS;
  protected readonly tags = TAGS;
  protected readonly examples = EXAMPLES;
}
