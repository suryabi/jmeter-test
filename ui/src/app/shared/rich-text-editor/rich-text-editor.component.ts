import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, model } from '@angular/core';
import { Editor } from '@tiptap/core';
import Link from '@tiptap/extension-link';
import { Placeholder } from '@tiptap/extensions';
import StarterKit from '@tiptap/starter-kit';
import { TiptapEditorDirective } from 'ngx-tiptap';

/**
 * Rich-text wrapper (TipTap 3 via ngx-tiptap). Features bind only `[(value)]`, `placeholder` and `readonly`,
 * so the engine can be swapped for @suryabi/spartan-editor later. Import it only from lazy routes.
 */
@Component({
  selector: 'app-rich-text-editor',
  imports: [TiptapEditorDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div
    tiptap
    [editor]="editor"
    class="border-input focus-within:ring-ring/50 min-h-32 rounded-md border p-3 text-sm focus-within:ring-3"
  ></div>`,
})
export class RichTextEditorComponent {
  /** HTML. */
  readonly value = model<string>('');
  readonly placeholder = input<string>('');
  readonly readonly = input(false);

  protected readonly editor = new Editor({
    extensions: [
      StarterKit.configure({ link: false }),
      Link.configure({ openOnClick: false }),
      Placeholder.configure({ placeholder: () => this.placeholder() }),
    ],
    onUpdate: ({ editor }) => this.value.set(editor.getHTML()),
  });

  constructor() {
    effect(() => {
      const html = this.value();
      if (html !== this.editor.getHTML()) this.editor.commands.setContent(html, { emitUpdate: false });
    });
    effect(() => this.editor.setEditable(!this.readonly()));
    inject(DestroyRef).onDestroy(() => this.editor.destroy());
  }
}
