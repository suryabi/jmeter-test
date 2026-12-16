import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideClock, lucideLayoutDashboard, lucideMap, lucideZap } from '@ng-icons/lucide';
import { TranslatePipe } from '@ngx-translate/core';
import { HlmSidebarImports } from '@spartan-ng/helm/sidebar';
import { NAV_ITEMS } from './nav.config';

@Component({
  selector: 'app-sidenav',
  imports: [HlmSidebarImports, RouterLink, RouterLinkActive, NgIcon, TranslatePipe],
  providers: [provideIcons({ lucideClock, lucideLayoutDashboard, lucideMap, lucideZap })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <hlm-sidebar collapsible="icon">
      <div hlmSidebarHeader>
        <div class="flex items-center gap-2 px-2 py-1.5">
          <div class="bg-primary text-primary-foreground grid size-8 place-items-center rounded-md text-sm font-bold">
            BIQ
          </div>
          <div class="grid leading-tight group-data-[collapsible=icon]:hidden">
            <span class="text-sm font-semibold">{{ 'app.title' | translate }}</span>
            <span class="text-muted-foreground text-xs">{{ 'app.subtitle' | translate }}</span>
          </div>
        </div>
      </div>
      <div hlmSidebarContent>
        <div hlmSidebarGroup>
          <div hlmSidebarGroupLabel>{{ 'nav.group' | translate }}</div>
          <ul hlmSidebarMenu>
            @for (item of items; track item.route) {
              <li hlmSidebarMenuItem>
                <a
                  hlmSidebarMenuButton
                  [routerLink]="item.route"
                  routerLinkActive
                  [routerLinkActiveOptions]="{ exact: item.exact ?? false }"
                  #rla="routerLinkActive"
                  [isActive]="rla.isActive"
                  [tooltip]="item.label | translate"
                  data-testid="nav-item"
                >
                  <ng-icon [name]="item.icon" />
                  <span>{{ item.label | translate }}</span>
                </a>
              </li>
            }
          </ul>
        </div>
      </div>
    </hlm-sidebar>
  `,
})
export class SidenavComponent {
  protected readonly items = NAV_ITEMS;
}
