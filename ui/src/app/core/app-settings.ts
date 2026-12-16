import { InjectionToken } from '@angular/core';

/**
 * FullCalendar Scheduler licence key. The default is FullCalendar's non-commercial evaluation key for local
 * development only: a commercial licence is required for production. Provide the real key with
 * `{ provide: SCHEDULER_LICENSE_KEY, useValue: '…' }` (never commit a real key).
 */
export const SCHEDULER_LICENSE_KEY = new InjectionToken<string>('SCHEDULER_LICENSE_KEY', {
  providedIn: 'root',
  factory: () => 'CC-Attribution-NonCommercial-NoDerivatives',
});
