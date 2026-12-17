import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  model,
  viewChild,
} from '@angular/core';
import type { Content, JsonEditor, Mode } from 'vanilla-jsoneditor';

/**
 * vanilla-jsoneditor wrapper (tree / text / table). The library is loaded with a dynamic import inside
 * afterNextRender, so it only lands in a lazy chunk; the editor is destroyed through DestroyRef.
 */
@Component({
  selector: 'app-json-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div #host class="jse-host h-full min-h-[300px]"></div>`,
  styles: `
    :host {
      display: block;
    }
    .jse-host {
      --jse-theme-color: var(--primary);
      --jse-theme-color-highlight: var(--accent);
      --jse-background-color: var(--card);
      --jse-text-color: var(--card-foreground);
    }
  `,
})
export class JsonEditorComponent {
  /** JSON value; a string is shown as text. Updated when the user edits (unless readonly). */
  readonly value = model<unknown>(null);
  readonly readonly = input(false);
  readonly mode = input<'tree' | 'text' | 'table'>('tree');

  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');
  private editor: JsonEditor | null = null;
  private lastEmitted: unknown = undefined;

  constructor() {
    afterNextRender(async () => {
      const { createJSONEditor } = await import('vanilla-jsoneditor');
      this.editor = createJSONEditor({
        target: this.host().nativeElement,
        props: {
          content: this.toContent(this.value()),
          readOnly: this.readonly(),
          mode: this.mode() as Mode,
          onChange: (content: Content) => {
            const next = 'json' in content ? content.json : content.text;
            this.lastEmitted = next;
            this.value.set(next);
          },
        },
      });
    });
    effect(() => {
      const v = this.value();
      if (v !== this.lastEmitted) void this.editor?.set(this.toContent(v));
    });
    effect(() => void this.editor?.updateProps({ readOnly: this.readonly(), mode: this.mode() as Mode }));
    inject(DestroyRef).onDestroy(() => void this.editor?.destroy());
  }

  private toContent(v: unknown): Content {
    return typeof v === 'string' ? { text: v } : { json: v ?? null };
  }
}
