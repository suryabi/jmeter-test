import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService, TranslateLoader, TranslationObject } from '@ngx-translate/core';
import { Observable, of } from 'rxjs';
import { ActiveRunService } from './core/runner/active-run.service';
import { ShellComponent } from './layout/shell/shell.component';
import { NAV_ITEMS } from './layout/sidenav/nav.config';

/** Fake loader: no HTTP, keys render as-is unless given here. */
class FakeLoader implements TranslateLoader {
  getTranslation(): Observable<TranslationObject> {
    return of({ nav: { dashboard: 'Dashboard', newRun: 'New run', plans: 'Plans', schedules: 'Schedules' } });
  }
}

describe('ShellComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ShellComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        // No polling in tests: the real service hits api/runs every 5 s.
        { provide: ActiveRunService, useValue: { runningRuns: signal([]), apiOnline: signal(true) } },
        provideTranslateService({ loader: { provide: TranslateLoader, useClass: FakeLoader }, lang: 'en' }),
      ],
    }).compileComponents();
  });

  it('renders the shell with a router outlet', async () => {
    const fixture = TestBed.createComponent(ShellComponent);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('router-outlet')).not.toBeNull();
    expect(el.querySelector('app-sidenav')).not.toBeNull();
  });

  it('shows one sidenav entry per nav item', async () => {
    const fixture = TestBed.createComponent(ShellComponent);
    await fixture.whenStable();
    const links = (fixture.nativeElement as HTMLElement).querySelectorAll('[data-testid="nav-item"]');
    expect(links.length).toBe(NAV_ITEMS.length);
    expect(links[0].textContent).toContain('Dashboard');
  });
});
