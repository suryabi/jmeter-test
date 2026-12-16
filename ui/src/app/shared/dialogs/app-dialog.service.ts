import { Injectable, inject, Type } from '@angular/core';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { Observable } from 'rxjs';

/**
 * One place to open Spartan dialogs. The component reads its context with `injectBrnDialogContext<TContext>()`
 * and closes with `inject(BrnDialogRef).close(result)`. Emits the result (undefined when dismissed).
 */
@Injectable({ providedIn: 'root' })
export class AppDialogService {
  private readonly dialog = inject(HlmDialogService);

  open<TResult, TContext extends object>(
    component: Type<unknown>,
    context: TContext,
    options: { contentClass?: string } = {},
  ): Observable<TResult | undefined> {
    return this.dialog.open<TResult, TContext>(component, {
      context,
      showCloseButton: false,
      contentClass: options.contentClass,
    }).closed$ as Observable<TResult | undefined>;
  }
}
