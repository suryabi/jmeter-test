import { CdkMenu, CdkMenuItem, CdkMenuTrigger } from '@angular/cdk/menu';
import { Directive, input } from '@angular/core';
import { classes } from '@spartan-ng/helm/utils';

/**
 * Dropdown menu on @angular/cdk/menu (the same primitive Spartan's brain menu builds on).
 *
 *   <button hlmBtn [hlmDropdownMenuTrigger]="menu">…</button>
 *   <ng-template #menu><div hlmDropdownMenu><button hlmDropdownMenuItem (triggered)="…">Edit</button></div></ng-template>
 */
@Directive({
  selector: '[hlmDropdownMenuTrigger]',
  hostDirectives: [
    {
      directive: CdkMenuTrigger,
      inputs: ['cdkMenuTriggerFor: hlmDropdownMenuTrigger', 'cdkMenuPosition: hlmDropdownMenuPosition'],
      outputs: ['cdkMenuOpened: opened', 'cdkMenuClosed: closed'],
    },
  ],
  host: { 'data-slot': 'dropdown-menu-trigger' },
})
export class HlmDropdownMenuTrigger {}

@Directive({
  selector: '[hlmDropdownMenu],hlm-dropdown-menu',
  hostDirectives: [CdkMenu],
  host: { 'data-slot': 'dropdown-menu-content' },
})
export class HlmDropdownMenu {
  constructor() {
    classes(
      () =>
        'bg-popover text-popover-foreground ring-foreground/10 animate-in fade-in-0 zoom-in-95 z-50 my-1 flex min-w-36 flex-col rounded-md p-1 shadow-md ring-1',
    );
  }
}

@Directive({
  selector: '[hlmDropdownMenuItem]',
  hostDirectives: [
    { directive: CdkMenuItem, inputs: ['cdkMenuItemDisabled: disabled'], outputs: ['cdkMenuItemTriggered: triggered'] },
  ],
  host: { 'data-slot': 'dropdown-menu-item', '[attr.data-variant]': 'variant()' },
})
export class HlmDropdownMenuItem {
  public readonly variant = input<'default' | 'destructive'>('default');

  constructor() {
    classes(() => [
      'focus:bg-accent focus:text-accent-foreground relative flex w-full cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-start text-sm outline-hidden select-none disabled:pointer-events-none disabled:opacity-50 [&_ng-icon]:shrink-0',
      this.variant() === 'destructive' ? 'text-destructive focus:bg-destructive/10 focus:text-destructive' : '',
    ]);
  }
}

@Directive({
  selector: '[hlmDropdownMenuSeparator],hlm-dropdown-menu-separator',
  host: { role: 'separator', 'data-slot': 'dropdown-menu-separator' },
})
export class HlmDropdownMenuSeparator {
  constructor() {
    classes(() => 'bg-border -mx-1 my-1 block h-px');
  }
}

@Directive({
  selector: '[hlmDropdownMenuLabel],hlm-dropdown-menu-label',
  host: { 'data-slot': 'dropdown-menu-label' },
})
export class HlmDropdownMenuLabel {
  constructor() {
    classes(() => 'text-muted-foreground block px-2 py-1.5 text-xs font-medium');
  }
}
