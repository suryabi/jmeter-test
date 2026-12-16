import { Directive, input } from '@angular/core';
import { classes } from '@spartan-ng/helm/utils';
import { cva, type VariantProps } from 'class-variance-authority';

const iconVariants = cva('inline-flex shrink-0 items-center justify-center', {
  variants: {
    size: {
      xs: 'text-[length:--spacing(3)]',
      sm: 'text-[length:--spacing(4)]',
      base: 'text-[length:--spacing(5)]',
      lg: 'text-[length:--spacing(6)]',
      xl: 'text-[length:--spacing(8)]',
    },
  },
  defaultVariants: { size: 'sm' },
});

export type IconVariants = VariantProps<typeof iconVariants>;

/** Sizes an `<ng-icon hlmIcon size="sm" />` (icons come from @ng-icons/lucide via provideIcons). */
@Directive({
  selector: 'ng-icon[hlmIcon], ng-icon[hlm]',
  host: { 'data-slot': 'icon' },
})
export class HlmIcon {
  public readonly size = input<IconVariants['size']>('sm');

  constructor() {
    classes(() => iconVariants({ size: this.size() }));
  }
}
