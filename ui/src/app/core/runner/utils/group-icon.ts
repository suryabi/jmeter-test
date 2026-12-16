import {
  lucideArrowRightLeft,
  lucideCalendar,
  lucideEllipsis,
  lucideFolder,
  lucideGlobe,
  lucideServer,
  lucideSettings,
  lucideSlidersHorizontal,
  lucideUsers,
} from '@ng-icons/lucide';

/** Register these with provideIcons() in any component that renders groupIcon(). */
export const GROUP_ICONS = {
  lucideArrowRightLeft,
  lucideCalendar,
  lucideEllipsis,
  lucideFolder,
  lucideGlobe,
  lucideServer,
  lucideSettings,
  lucideSlidersHorizontal,
  lucideUsers,
};

/** Lucide icon name for a parameter group, picked from its id / title. */
export function groupIcon(group: { id: string; title: string }): string {
  const key = `${group.id} ${group.title}`.toLowerCase();
  if (key.includes('header')) return 'lucideArrowRightLeft';
  if (key.includes('global')) return 'lucideGlobe';
  if (key.includes('config')) return 'lucideSettings';
  if (key.includes('env')) return 'lucideServer';
  if (key.includes('request')) return 'lucideCalendar';
  if (key.includes('customer')) return 'lucideUsers';
  return 'lucideFolder';
}
