import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog';
import { TranslatePipe } from '@ngx-translate/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { HlmSpinnerImports } from '@spartan-ng/helm/spinner';
import { RunSamplePayloadResponse, RunSampleRow } from '../../core/runner/runner.models';
import { RunnerService } from '../../core/runner/runner.service';

export interface SamplePayloadContext {
  runId: string;
  row: RunSampleRow;
}

/** Pretty-prints JSON; anything else is shown as-is. */
export function formatPayload(value: string | null | undefined): string {
  const text = value?.trim();
  if (!text) return '—';
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** Request and response body of one JTL sample. */
@Component({
  selector: 'app-sample-payload-dialog',
  imports: [TranslatePipe, HlmButtonImports, HlmDialogImports, HlmSpinnerImports],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <hlm-dialog-header>
      <h3 hlmDialogTitle class="font-mono text-sm">{{ ctx.row.label || '—' }}</h3>
      <p hlmDialogDescription class="font-mono text-xs break-all">{{ ctx.row.apiUrl || '—' }}</p>
    </hlm-dialog-header>
    <div class="grid max-h-[70vh] w-[min(64rem,90vw)] gap-4 overflow-y-auto md:grid-cols-2">
      @if (loading()) {
        <div class="text-muted-foreground flex items-center gap-2 text-sm md:col-span-2">
          <hlm-spinner class="size-4" /> {{ 'samples.loadingPayload' | translate }}
        </div>
      } @else {
        @for (block of blocks(); track block.key) {
          <section class="grid min-w-0 content-start gap-1.5">
            <h4 class="flex items-center gap-2 text-sm font-medium">
              {{ 'samples.' + block.key | translate }}
              @if (block.truncated) {
                <span class="bg-muted text-muted-foreground rounded px-1 text-[10px] uppercase">
                  {{ 'samples.truncated' | translate }}
                </span>
              }
            </h4>
            <pre class="bg-muted/50 max-h-[60vh] overflow-auto rounded-md border p-3 font-mono text-xs whitespace-pre-wrap">{{
              block.text
            }}</pre>
          </section>
        }
      }
    </div>
    <hlm-dialog-footer>
      <button hlmBtn variant="outline" (click)="ref.close()">{{ 'common.close' | translate }}</button>
    </hlm-dialog-footer>
  `,
})
export class SamplePayloadDialog implements OnInit {
  private readonly runner = inject(RunnerService);
  protected readonly ref = inject<BrnDialogRef<void>>(BrnDialogRef);
  protected readonly ctx = injectBrnDialogContext<SamplePayloadContext>();
  protected readonly loading = signal(true);
  protected readonly blocks = signal<{ key: 'request' | 'response'; text: string; truncated: boolean }[]>([]);

  ngOnInit(): void {
    this.runner.getRunSamplePayload(this.ctx.runId, this.ctx.row.sampleKey).subscribe({
      next: (p) => this.show(p),
      error: () => this.show(null),
    });
  }

  private show(p: RunSamplePayloadResponse | null): void {
    this.blocks.set([
      { key: 'request', text: formatPayload(p?.requestPayload), truncated: !!p?.requestTruncated },
      { key: 'response', text: formatPayload(p?.responseBody), truncated: !!p?.responseTruncated },
    ]);
    this.loading.set(false);
  }
}
