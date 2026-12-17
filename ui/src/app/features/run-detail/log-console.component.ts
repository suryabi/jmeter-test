import { ChangeDetectionStrategy, Component, effect, ElementRef, input, untracked, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

/** Pixels from the bottom still treated as "following" the live stream. */
const SCROLL_BOTTOM_THRESHOLD_PX = 48;

/** Scrolling log viewer that follows the tail until the user scrolls up. */
@Component({
  selector: 'app-log-console',
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      #viewport
      class="bg-muted/40 h-[min(60vh,32rem)] overflow-auto rounded-lg border font-mono text-xs leading-5"
      (scroll)="onScroll()"
    >
      @for (line of lines(); track $index) {
        <div class="hover:bg-accent/50 flex gap-3 px-3">
          <span class="text-muted-foreground w-10 shrink-0 text-end select-none">{{ $index + 1 }}</span>
          <span class="break-all whitespace-pre-wrap">{{ line }}</span>
        </div>
      } @empty {
        <div class="text-muted-foreground grid h-full place-items-center text-sm">{{ 'log.waiting' | translate }}</div>
      }
    </div>
  `,
})
export class LogConsoleComponent {
  readonly lines = input<string[]>([]);
  /** When this changes (e.g. run id), tail-follow resets and the view scrolls to the bottom. */
  readonly scrollKey = input('');

  private readonly viewport = viewChild<ElementRef<HTMLDivElement>>('viewport');
  private followTail = true;

  constructor() {
    effect(() => {
      this.scrollKey();
      this.followTail = true;
    });
    effect(() => {
      this.lines();
      untracked(() => {
        if (!this.followTail) return;
        requestAnimationFrame(() => {
          const el = this.viewport()?.nativeElement;
          if (el && this.followTail) el.scrollTop = el.scrollHeight;
        });
      });
    });
  }

  protected onScroll(): void {
    const el = this.viewport()?.nativeElement;
    if (!el) return;
    this.followTail = el.scrollHeight - el.scrollTop - el.clientHeight <= SCROLL_BOTTOM_THRESHOLD_PX;
  }
}
