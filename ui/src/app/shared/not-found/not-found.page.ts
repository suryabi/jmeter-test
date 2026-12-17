import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { HlmButtonImports } from '@spartan-ng/helm/button';

@Component({
  selector: 'app-not-found-page',
  imports: [RouterLink, TranslatePipe, HlmButtonImports],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mx-auto max-w-md py-16 text-center">
      <h1 class="text-2xl font-semibold">{{ 'notFound.title' | translate }}</h1>
      <p class="text-muted-foreground mt-2">{{ 'notFound.message' | translate }}</p>
      <a hlmBtn class="mt-6" routerLink="/">{{ 'notFound.back' | translate }}</a>
    </div>
  `,
})
export class NotFoundPage {}
