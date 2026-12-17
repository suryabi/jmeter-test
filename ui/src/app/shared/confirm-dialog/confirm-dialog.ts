import { ChangeDetectionStrategy, Component, inject, Injectable } from '@angular/core';
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog';
import { TranslatePipe } from '@ngx-translate/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { map, Observable } from 'rxjs';
import { AppDialogService } from '../dialogs/app-dialog.service';

export interface ConfirmOptions {
  /** Translation keys (or plain text) for the title and message. */
  title: string;
  message: string;
  params?: Record<string, unknown>;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

@Component({
  selector: 'app-confirm-dialog',
  imports: [HlmDialogImports, HlmButtonImports, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { role: 'alertdialog' },
  template: `
    <hlm-dialog-header>
      <h3 hlmDialogTitle>{{ ctx.title | translate: ctx.params }}</h3>
      <p hlmDialogDescription>{{ ctx.message | translate: ctx.params }}</p>
    </hlm-dialog-header>
    <hlm-dialog-footer>
      <button hlmBtn variant="outline" (click)="ref.close(false)">
        {{ ctx.cancelLabel ?? 'common.cancel' | translate }}
      </button>
      <button hlmBtn [variant]="ctx.destructive ? 'destructive' : 'default'" (click)="ref.close(true)">
        {{ ctx.confirmLabel ?? 'common.ok' | translate }}
      </button>
    </hlm-dialog-footer>
  `,
})
export class ConfirmDialog {
  protected readonly ref = inject<BrnDialogRef<boolean>>(BrnDialogRef);
  protected readonly ctx = injectBrnDialogContext<ConfirmOptions>();
}

/** `confirm.ask({ title, message, destructive: true }).subscribe(ok => …)` — reusable yes/no dialog. */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  private readonly dialogs = inject(AppDialogService);

  ask(options: ConfirmOptions): Observable<boolean> {
    return this.dialogs.open<boolean, ConfirmOptions>(ConfirmDialog, options).pipe(map((r) => r === true));
  }
}
