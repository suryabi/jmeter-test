import { DOCUMENT, effect, inject, Injectable, signal } from '@angular/core';

export type ThemeMode = 'light' | 'dark';
const THEME_KEY = 'biq.theme';
const SIDENAV_KEY = 'biq.sidenav.collapsed';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable (private mode, disabled cookies) */
  }
}

/** Layout state: sidenav open/collapsed and light/dark theme (`.dark` on <html>), persisted in localStorage. */
@Injectable({ providedIn: 'root' })
export class LayoutService {
  private readonly doc = inject(DOCUMENT);

  readonly theme = signal<ThemeMode>(this.initialTheme());
  readonly sidenavOpen = signal(true);
  readonly sidenavCollapsed = signal(read(SIDENAV_KEY) === 'true');

  constructor() {
    effect(() => {
      const mode = this.theme();
      this.doc.documentElement.classList.toggle('dark', mode === 'dark');
      write(THEME_KEY, mode);
    });
    effect(() => write(SIDENAV_KEY, String(this.sidenavCollapsed())));
  }

  toggleTheme(): void {
    this.theme.update((m) => (m === 'dark' ? 'light' : 'dark'));
  }

  toggleSidenav(): void {
    this.sidenavCollapsed.update((c) => !c);
  }

  private initialTheme(): ThemeMode {
    const saved = read(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    return this.doc.defaultView?.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
}
