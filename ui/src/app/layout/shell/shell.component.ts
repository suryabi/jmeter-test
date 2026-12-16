import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArrowRight, lucideLanguages, lucideMoon, lucideSun } from '@ng-icons/lucide';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDropdownMenuImports } from '@spartan-ng/helm/dropdown-menu';
import { HlmSidebarImports } from '@spartan-ng/helm/sidebar';
import { HlmToasterImports } from '@spartan-ng/helm/sonner';
import { LoadingService } from '../../core/http/loading.interceptor';
import { LayoutService } from '../../core/layout/layout.service';
import { ActiveRunService } from '../../core/runner/active-run.service';
import { StateBadge } from '../../shared/state-color/state-badge';
import { Breadcrumbs } from '../../shared/breadcrumbs/breadcrumbs.component';
import { SidenavComponent } from '../sidenav/sidenav.component';

export const LANGUAGES = [{ code: 'en', label: 'English' }] as const;

@Component({
  selector: 'app-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    StateBadge,
    HlmSidebarImports,
    HlmButtonImports,
    HlmDropdownMenuImports,
    HlmToasterImports,
    SidenavComponent,
    Breadcrumbs,
    TranslatePipe,
    NgIcon,
  ],
  providers: [provideIcons({ lucideArrowRight, lucideMoon, lucideSun, lucideLanguages })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div hlmSidebarWrapper>
      <app-sidenav />
      <main hlmSidebarInset class="min-w-0">
        <header class="bg-background sticky top-0 z-10 border-b">
          <div class="flex h-14 items-center gap-3 px-4">
            <button hlmSidebarTrigger></button>
            <span class="font-semibold">{{ 'app.title' | translate }}</span>
            <span class="flex-1"></span>
            @if (liveRun(); as run) {
              <a
                class="border-state-blue-border bg-state-blue-surface text-state-blue-badge-fg hidden max-w-64 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs sm:inline-flex"
                [routerLink]="['/runs', run.id]"
                [title]="'app.openLiveRun' | translate"
              >
                <span class="bg-state-blue-dot size-1.5 shrink-0 animate-pulse rounded-full"></span>
                <span class="truncate">{{ liveRunLabel() }}</span>
                <ng-icon name="lucideArrowRight" size="12" />
              </a>
            }
            <app-state-badge [color]="apiStatusColor()" dot>{{ apiStatusKey() | translate }}</app-state-badge>
            <button
              hlmBtn
              variant="ghost"
              size="icon-sm"
              [hlmDropdownMenuTrigger]="langMenu"
              [attr.aria-label]="'app.language' | translate"
            >
              <ng-icon name="lucideLanguages" />
            </button>
            <ng-template #langMenu>
              <div hlmDropdownMenu>
                @for (lang of languages; track lang.code) {
                  <button hlmDropdownMenuItem (triggered)="translate.use(lang.code)">{{ lang.label }}</button>
                }
              </div>
            </ng-template>
            <button
              hlmBtn
              variant="ghost"
              size="icon-sm"
              [attr.aria-label]="(layout.theme() === 'dark' ? 'app.lightTheme' : 'app.darkTheme') | translate"
              (click)="layout.toggleTheme()"
            >
              <ng-icon [name]="layout.theme() === 'dark' ? 'lucideSun' : 'lucideMoon'" />
            </button>
          </div>
          @if (loading.busy()) {
            <div class="bg-primary/70 absolute inset-x-0 bottom-0 h-0.5 animate-pulse" role="progressbar"></div>
          }
          <app-breadcrumbs class="block border-t px-4 py-2" />
        </header>
        <div class="p-4 md:p-6">
          <router-outlet />
        </div>
      </main>
    </div>
    <hlm-toaster [theme]="layout.theme()" />
  `,
})
export class ShellComponent {
  protected readonly layout = inject(LayoutService);
  protected readonly loading = inject(LoadingService);
  protected readonly translate = inject(TranslateService);
  protected readonly languages = LANGUAGES;

  private readonly activeRuns = inject(ActiveRunService);
  protected readonly liveRun = computed(() => this.activeRuns.runningRuns()[0] ?? null);
  protected readonly liveRunLabel = computed(() => {
    const runs = this.activeRuns.runningRuns();
    if (runs.length > 1) return this.translate.instant('app.runsInProgress', { count: runs.length }) as string;
    return runs[0]?.label || (this.translate.instant('app.runInProgress') as string);
  });
  protected readonly apiStatusColor = computed(() => {
    const online = this.activeRuns.apiOnline();
    return online === null ? 'gray' : online ? 'green' : 'red';
  });
  protected readonly apiStatusKey = computed(() => {
    const online = this.activeRuns.apiOnline();
    return online === null ? 'app.connecting' : online ? 'app.online' : 'app.offline';
  });
}
