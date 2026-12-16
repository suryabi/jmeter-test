import { inject, Injectable } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';

/** Route `title` values are translation keys; the document title becomes "<page> · <app title>". */
@Injectable({ providedIn: 'root' })
export class TranslatedTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly translate = inject(TranslateService);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const key = this.buildTitle(snapshot);
    const keys = key ? [key, 'app.title'] : ['app.title'];
    this.translate.get(keys).subscribe((t: Record<string, string>) => {
      this.title.setTitle(key ? `${t[key]} · ${t['app.title']}` : t['app.title']);
    });
  }
}
