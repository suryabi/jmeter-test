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
import type { Compartment } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

export type CodeLanguage = 'json' | 'sql' | 'html';

async function loadLanguage(lang: CodeLanguage) {
  switch (lang) {
    case 'json':
      return (await import('@codemirror/lang-json')).json();
    case 'sql':
      return (await import('@codemirror/lang-sql')).sql();
    case 'html':
      return (await import('@codemirror/lang-html')).html();
  }
}

/**
 * CodeMirror 6 wrapper. Everything is imported dynamically in afterNextRender, so CodeMirror stays out of the
 * initial bundle. `[(value)]` is two-way; `language` and `readonly` can change at runtime.
 */
@Component({
  selector: 'app-code-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div #host class="bg-card overflow-hidden rounded-md border text-sm"></div>`,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class CodeEditorComponent {
  readonly value = model('');
  readonly language = input<CodeLanguage>('json');
  readonly readonly = input(false);

  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');
  private view: EditorView | null = null;
  private langSlot: Compartment | null = null;
  private roSlot: Compartment | null = null;

  constructor() {
    afterNextRender(async () => {
      const [{ basicSetup }, { EditorState, Compartment }, { EditorView }] = await Promise.all([
        import('codemirror'),
        import('@codemirror/state'),
        import('@codemirror/view'),
      ]);
      this.langSlot = new Compartment();
      this.roSlot = new Compartment();
      this.view = new EditorView({
        parent: this.host().nativeElement,
        state: EditorState.create({
          doc: this.value(),
          extensions: [
            basicSetup,
            this.langSlot.of(await loadLanguage(this.language())),
            this.roSlot.of(EditorState.readOnly.of(this.readonly())),
            EditorView.updateListener.of((u) => {
              if (u.docChanged) this.value.set(u.state.doc.toString());
            }),
          ],
        }),
      });
    });

    effect(() => {
      const v = this.value();
      const view = this.view;
      if (view && v !== view.state.doc.toString()) {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: v } });
      }
    });
    effect(async () => {
      const lang = this.language();
      if (this.view && this.langSlot) {
        this.view.dispatch({ effects: this.langSlot.reconfigure(await loadLanguage(lang)) });
      }
    });
    effect(async () => {
      const ro = this.readonly();
      if (this.view && this.roSlot) {
        const { EditorState } = await import('@codemirror/state');
        this.view.dispatch({ effects: this.roSlot.reconfigure(EditorState.readOnly.of(ro)) });
      }
    });
    inject(DestroyRef).onDestroy(() => this.view?.destroy());
  }
}
