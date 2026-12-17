import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { NgxSonnerToaster } from 'ngx-sonner';

/** Toast outlet: put `<hlm-toaster />` once in the shell, then call `toast('…')` from `ngx-sonner`. */
@Component({
  selector: 'hlm-toaster',
  imports: [NgxSonnerToaster],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ngx-sonner-toaster
    [theme]="theme()"
    [position]="position()"
    [richColors]="richColors()"
    [closeButton]="closeButton()"
    [toastOptions]="{
      classes: {
        toast: 'bg-popover! text-popover-foreground! border-border! shadow-md!',
        description: 'text-muted-foreground!',
      },
    }"
  />`,
})
export class HlmToaster {
  public readonly theme = input<'light' | 'dark' | 'system'>('system');
  public readonly position = input<
    'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'top-center' | 'bottom-center'
  >('bottom-right');
  public readonly richColors = input(false);
  public readonly closeButton = input(true);
}
