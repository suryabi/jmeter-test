/** One sidenav entry. `label` is a translation key; `icon` is a lucide icon name registered in the sidenav. */
export interface NavItem {
  label: string;
  icon: string;
  route: string;
  /** Active only on an exact URL match (needed for the root route). */
  exact?: boolean;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { label: 'nav.dashboard', icon: 'lucideLayoutDashboard', route: '/', exact: true },
  { label: 'nav.newRun', icon: 'lucideZap', route: '/create' },
  { label: 'nav.plans', icon: 'lucideMap', route: '/plans' },
  { label: 'nav.schedules', icon: 'lucideClock', route: '/schedules' },
];
