---
title: Scaffold Angular 22 UI application (Spartan + Tailwind v4 + Vitest)
mode: agent
inputs:
  APP_NAME: "<app-name>"            # kebab-case, e.g. biq-admin-ui
  APP_PREFIX: "app"                 # component selector prefix
  DEFAULT_LANG: "en"
---

# Goal

Create a new production-ready Angular UI application named **`{{APP_NAME}}`** with the
exact tech stack, repo layout and conventions below. Scaffold it with the Angular CLI.
When you finish, `npm start`, `npm test` and `npm run build` must all succeed.

## Tooling to use (if available)

- **angular-cli MCP server** (`ng mcp`). Use it for best practices, docs lookup, and
  examples before you write code (`get_best_practices`, `search_documentation`,
  `find_examples`, `list_projects`).
- **`angular-new-app` skill.** Load it and follow it for the `ng new` step.
- If neither is available, use the Angular CLI directly (`npx @angular/cli@22 ...`).
- Before installing, check that the versions below are the latest compatible releases
  (`npm view <pkg> version` / peerDependencies). Choose versions that install **without
  `--force` or `--legacy-peer-deps`**. If a peer conflict can't be avoided, stop and
  report it. Don't silently override it.

---

# Tech stack (pin these major versions)

| Area | Packages |
|---|---|
| Framework | `@angular/*` **22.x**: standalone components, **signals**, `ChangeDetectionStrategy.OnPush` everywhere, lazy routes via `loadComponent` |
| Build | `@angular/build` (esbuild + Vite dev server). No webpack, no `@angular-devkit/build-angular` |
| Language | `typescript` **~6.0**, `rxjs` **~7.8** |
| Tests | `vitest` **4.x** + `jsdom`, run through `ng test` (`@angular/build:unit-test`, runner `vitest`) |
| Styling | `tailwindcss` **v4**, `@tailwindcss/postcss`, `postcss`, `tw-animate-css`, `class-variance-authority`, `clsx`, `tailwind-merge` |
| UI primitives | `@spartan-ng/brain`, `@spartan-ng/cli` (dev), Spartan **Hlm** components generated into `libs/ui/*`, `@angular/cdk`, `@ng-icons/core`, `@ng-icons/lucide` |
| Calendar | `@fullcalendar/angular` + `@fullcalendar/angular-scheduler` **v7** (plus required `@fullcalendar/core` / plugin peers) |
| Charts | `highcharts` + `highcharts-angular` |
| i18n | `@ngx-translate/core` + `@ngx-translate/http-loader` |
| Dates | `luxon` (+ `@types/luxon`), `temporal-polyfill` |
| Content/editors | `marked`, `highlight.js`, CodeMirror 6 (`codemirror`, `@codemirror/state`, `@codemirror/view`, `@codemirror/lang-json`, `@codemirror/lang-sql`, `@codemirror/lang-html`), `vanilla-jsoneditor`, `jszip` |
| Formatting | `prettier` (+ `prettier-plugin-tailwindcss`) |
| Package manager | **npm 11**. Set `"packageManager": "npm@11.x.x"` in package.json and add `engines`. |

### Optional private packages (`@suryabi/*` on GitHub Packages)

1. Check whether you have access: an `.npmrc` with `@suryabi:registry=https://npm.pkg.github.com`
   and a valid token, then `npm view @suryabi/spartan-grid version`.
2. **If you have access**, install `@suryabi/spartan-grid` and `@suryabi/spartan-editor`.
3. **If you don't (the default assumption)**, skip them and use:
   - **Grid:** Spartan Hlm table + `@tanstack/angular-table`
   - **Rich text:** TipTap 3 via `ngx-tiptap` (`@tiptap/core`, `@tiptap/starter-kit`, `@tiptap/pm`,
     and only the extensions you need, e.g. `@tiptap/extension-link`, `@tiptap/extension-placeholder`)
4. **Either way**, consumers must only touch thin wrapper components:
   - `src/app/shared/data-grid/data-grid.component.ts` → `<app-data-grid>`
   - `src/app/shared/rich-text-editor/rich-text-editor.component.ts` → `<app-rich-text-editor>`
   The wrappers have a library-agnostic API (see "Wrapper contracts" below), so you can swap
   the implementation later without changing feature code. Never commit tokens. Put a
   commented `.npmrc.example` in the repo instead.

---

# Repo layout (must match)

```
{{APP_NAME}}/
├─ AGENTS.md
├─ components.json                 # Spartan CLI config
├─ .postcssrc.json                 # Tailwind v4 PostCSS plugin
├─ .prettierrc.json / .prettierignore
├─ .npmrc.example
├─ vitest.config.ts (only if needed beyond angular.json options)
├─ libs/
│  └─ ui/                          # Spartan Hlm wrappers (one folder per component)
│     ├─ button/  dialog/  select/  field/  input/  label/  tooltip/
│     ├─ sidebar/ tabs/  skeleton/  spinner/  table/  card/  badge/
│     ├─ dropdown-menu/  separator/  breadcrumb/  sonner/  icon/  utils/
├─ public/
│  └─ i18n/en.json                 # translation files served at ./i18n/*.json
└─ src/
   ├─ main.ts
   ├─ styles.css
   ├─ test-setup.ts (if needed)
   └─ app/
      ├─ app.ts / app.html / app.config.ts / app.routes.ts
      ├─ core/
      │  ├─ http/          # interceptors (auth, error, loading), api helpers, base URL token
      │  ├─ routing/       # route titles, breadcrumb data helpers, guards
      │  └─ layout/        # layout state service (signals): sidenav open/collapsed, theme
      ├─ layout/
      │  ├─ shell/         # <app-shell>: sidenav + header + breadcrumbs + <router-outlet>
      │  └─ sidenav/       # <app-sidenav>, nav items from a typed config array
      ├─ shared/
      │  ├─ breadcrumbs/   confirm-dialog/   load-error/   dialogs/
      │  ├─ data-grid/     rich-text-editor/
      └─ features/
         ├─ dashboard/     # lazy: small Highcharts example + FullCalendar resource timeline
         └─ items/         # lazy: list/grid + dialog CRUD example (see Task 4)
```

Path aliases in `tsconfig.json`:
- `@spartan-ng/helm/*` → `libs/ui/*/src/index.ts` (or whatever the Spartan CLI generates. Keep the CLI's convention.)
- `@core/*`, `@shared/*`, `@features/*`, `@layout/*` → corresponding `src/app/*` folders

---

# Setup tasks

## 1. Create the workspace and install dependencies

```bash
npx @angular/cli@22 new {{APP_NAME}} --style=css --routing --ssr=false \
  --prefix={{APP_PREFIX}} --package-manager=npm --skip-git=false
```
- Confirm that `angular.json` uses `@angular/build:application` / `:dev-server` / `:unit-test`.
- Install all runtime and dev dependencies from the stack table in **two** `npm i` calls
  (deps, then `-D` devDeps). Show the final dependency list.

## 2. Tailwind v4 and Spartan

- `.postcssrc.json`:
  ```json
  { "plugins": { "@tailwindcss/postcss": {} } }
  ```
- `src/styles.css`: `@import "tailwindcss";`, `@import "tw-animate-css";`,
  `@import "./styles/theme.css";`, `@custom-variant dark (&:where(.dark, .dark *));`, and
  `@source` entries so Tailwind scans `libs/ui/**`.
- **Theme:** use the brand theme tokens in **Appendix A**, not the Spartan default
  theme. Section 2a has the rules.
- Run the Spartan init: `npx ng g @spartan-ng/cli:init` and generate `components.json`
  with `componentsPath: "libs/ui"`, `importAlias: "@spartan-ng/helm"`.
- Generate the base Hlm components with `npx ng g @spartan-ng/cli:ui <name>` for:
  button, dialog, alert-dialog, select, form-field/field, input, label, tooltip, sidebar,
  tabs, skeleton, spinner, table, card, badge, dropdown-menu, separator, breadcrumb,
  sonner (toast), icon. Use the current Spartan name where one has been renamed.
- `libs/ui/utils`: an `hlm()` / `cn()` helper using `clsx` + `tailwind-merge`. Use
  `class-variance-authority` for variants.
- Icons: register lucide icons via `provideIcons({...})` at the component level (tree-shakable).

## 2a. Theme and colour tokens (required)

Appendix A gives the full token set for light (`:root`) and dark (`.dark`). Copy it
**verbatim** into `src/styles/theme.css`. Don't change, round or convert any value. Keep a
machine-readable copy at `src/styles/theme-tokens.json` with the same values, `{ light, dark }`.

1. **Base / Spartan tokens.** `--background`, `--foreground`, `--card*`, `--popover*`, `--primary*`,
   `--secondary*`, `--muted*`, `--accent*`, `--destructive`, `--border`, `--input`, `--ring`,
   `--radius`, `--sidebar*` and `--chart-1..8` replace the Spartan defaults. Spartan writes
   default theme variables into `styles.css` during init. Delete or override them so these
   tokens are the only source.
2. **Tailwind mapping.** Expose them as utilities with `@theme inline` in `theme.css`:
   ```css
   @theme inline {
     --color-background: var(--background);
     --color-foreground: var(--foreground);
     --color-card: var(--card);  --color-card-foreground: var(--card-foreground);
     --color-popover: var(--popover);  --color-popover-foreground: var(--popover-foreground);
     --color-primary: var(--primary);  --color-primary-foreground: var(--primary-foreground);
     --color-secondary: var(--secondary);  --color-secondary-foreground: var(--secondary-foreground);
     --color-muted: var(--muted);  --color-muted-foreground: var(--muted-foreground);
     --color-accent: var(--accent);  --color-accent-foreground: var(--accent-foreground);
     --color-destructive: var(--destructive);
     --color-border: var(--border);  --color-input: var(--input);  --color-ring: var(--ring);
     --color-sidebar: var(--sidebar);  --color-sidebar-foreground: var(--sidebar-foreground);
     --color-sidebar-primary: var(--sidebar-primary);  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
     --color-sidebar-accent: var(--sidebar-accent);  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
     --color-sidebar-border: var(--sidebar-border);  --color-sidebar-ring: var(--sidebar-ring);
     --color-chart-1: var(--chart-1); /* … through --color-chart-8 */
     --radius-sm: calc(var(--radius) - 4px);  --radius-md: calc(var(--radius) - 2px);
     --radius-lg: var(--radius);  --radius-xl: calc(var(--radius) + 4px);
     /* state + note tokens, so classes like bg-state-red-badge-bg work */
     --color-state-<name>-dot: var(--state-<name>-dot);  /* generate for every state × every slot */
     --color-note-badge-bg: var(--note-badge-bg);
     --color-note-badge-fg: var(--note-badge-fg);
     --color-note-border: var(--note-border);
   }
   ```
   Generate the `--color-state-*` lines for all **24 state colours × 6 slots** (`dot`, `badge-bg`,
   `badge-fg`, `surface`, `surface-strong`, `border`). Write them out in full. Don't hand-pick a subset.
3. **Tokens that use Tailwind palette variables.** Many state tokens reference Tailwind's
   palette (`var(--color-orange-500)` etc.). Tailwind v4 only emits the palette variables it sees used
   in class names, so these could be missing at runtime. Import Tailwind with
   `@import "tailwindcss" theme(static);` (or the equivalent for the installed v4 minor) so
   every `--color-*-NNN` variable is always emitted on `:root`. Check this in the browser: no state token
   may resolve to an empty value.
4. **State colour model (`src/app/shared/state-color/`).**
   - `state-color.ts`:
     ```ts
     export const STATE_COLORS = ['orange','red','yellow','green','dark-green','beige','blue','pink',
       'gray','purple','dark-gray','brown','teal','indigo','coral','slate','sage','navy','magenta',
       'gold','plum','mint','rust','sky'] as const;
     export type StateColor = (typeof STATE_COLORS)[number];
     export const stateVar = (c: StateColor, slot: 'dot'|'badge-bg'|'badge-fg'|'surface'|'surface-strong'|'border') =>
       `var(--state-${c}-${slot})`;
     ```
     (That is 24 names, all of which appear in the tokens. Keep the list in sync with Appendix A, and add a
     spec that every name × slot exists in `theme-tokens.json`.)
   - `<app-state-badge [color]="'green'" [dot]="true">Active</app-state-badge>`: a pill using
     `badge-bg` / `badge-fg` / `border`, with an optional leading dot in `dot`. Add it as a
     `state` variant on `hlmBadge` via cva too, or as a wrapper. Pick one and document it in AGENTS.md.
   - `<app-state-dot [color]>`: a small coloured circle for grids, legends and calendars.
   - `.state-surface-<name>` / `surface-strong` for highlighted rows, cards and callouts.
   - `<app-note-badge>` using the `--note-*` tokens.
5. **Usage in the example screens.**
   - Items CRUD: each item has a `status` mapped to a `StateColor` (e.g. Draft→gray, Active→green,
     Pending→yellow, Blocked→red, Archived→dark-gray). Show it as a state badge in the grid, and make
     it selectable in the form dialog with a colour swatch in the select options.
   - Dashboard: a "State palette" demo panel that renders all 24 colours (dot + badge + surface),
     so you can review the palette in light and dark.
6. **Charts.** `core/theme/chart-theme.ts` reads `--chart-1..8`, `--foreground`,
   `--muted-foreground` and `--border` via `getComputedStyle(document.documentElement)` and
   builds the Highcharts `colors`, axis, grid and tooltip options. Re-apply them when the theme toggles
   (a `theme` signal in the layout service drives an `effect`).
7. **FullCalendar.** Event colours come from state tokens (`backgroundColor: stateVar(c,'badge-bg')`,
   `textColor: stateVar(c,'badge-fg')`, `borderColor: stateVar(c,'border')`). Map FullCalendar's
   own CSS variables (`--fc-border-color`, `--fc-page-bg-color`, `--fc-today-bg-color`, etc.)
   to the base tokens in `theme.css`, so the calendar follows light and dark.
8. **Dark mode.** The `.dark` class goes on `<html>`. The toggle in the header switches it and
   persists the choice (localStorage in try/catch, falling back to `prefers-color-scheme`).
9. **Rules for AGENTS.md.** Never hard-code hex colours in components. Use only the
   semantic Tailwind classes (`bg-primary`, `text-muted-foreground`, `bg-state-red-badge-bg` …)
   or `stateVar()`. Add a new state colour by updating `theme.css`, `theme-tokens.json` and
   `STATE_COLORS` together.

## 3. `app.config.ts`

Provide, in this order:
- `provideBrowserGlobalErrorListeners()`
- `provideZonelessChangeDetection()` if it's the Angular 22 default. Keep whatever `ng new` generates.
- `provideRouter(routes, withHashLocation(), withComponentInputBinding(), withViewTransitions(), withInMemoryScrolling({ scrollPositionRestoration: 'enabled' }))`
- `provideHttpClient(withFetch(), withInterceptors([authInterceptor, errorInterceptor, loadingInterceptor]))`
- ngx-translate:
  ```ts
  provideTranslateService({
    loader: provideTranslateHttpLoader({ prefix: './i18n/', suffix: '.json' }),
    fallbackLang: '{{DEFAULT_LANG}}',
    lang: '{{DEFAULT_LANG}}',
  })
  ```
  (Use the API of the installed ngx-translate major. Older majors use `TranslateModule.forRoot` + `importProvidersFrom`.)
- `provideHighcharts()` from highcharts-angular (lazy-load Highcharts modules)
- An `API_BASE_URL` `InjectionToken` with a default value, plus `src/environments` only if needed

Import `temporal-polyfill/global` once in `main.ts`. Add a small `core/date` helper
around luxon (formatting, ISO parse, timezone defaults).

## 4. Shell layout and example features

**Shell (`layout/shell`)**
- Uses the Spartan sidebar for the collapsible sidenav. Nav items come from a typed config
  (`label` = translation key, `icon`, `route`). The header has the app title, a language
  switcher, and a light/dark toggle (persisted in `localStorage`, wrapped in try/catch). Breadcrumbs sit
  under the header. The content area holds `<router-outlet>`.
- `shared/breadcrumbs` builds crumbs from `ActivatedRoute` `data.breadcrumb` (translation keys),
  exposed as a `computed` signal.

**Routes (`app.routes.ts`)**: the shell is the parent route. Children lazy-load with `loadComponent`:
- `''` → redirect to `dashboard`
- `dashboard` → `features/dashboard/dashboard.page.ts`
- `items` → `features/items/items.page.ts`
- `**` → a not-found page

**Items CRUD feature (`features/items`)**
- `items.service.ts`: `HttpClient`-based CRUD (`list/get/create/update/delete`) against
  `${API_BASE_URL}/items`. Also ship an in-memory mock (`items.mock.ts`) that is used when no
  backend is configured, so the screen works out of the box.
- `items.store.ts`: signal-based state (`items`, `loading`, `error`, `query`, `selected`),
  `computed` filtered rows, and `rxResource`/`resource` for loading if they're stable in v22.
- `items.page.ts`: a toolbar (search input, "New" button), `<app-data-grid>` with sortable
  columns, pagination, a row actions menu (Edit/Delete), `hlm-skeleton` while loading, and
  `<app-load-error>` with retry on failure.
- `item-form-dialog.component.ts`: a Spartan dialog with a reactive form (typed `FormGroup`,
  validators, Hlm field/input/select/label). Use it for both create and edit.
- Delete goes through `shared/confirm-dialog` (a Spartan alert-dialog) and then shows a toast.
- All user-facing strings go through `translate` pipe / `TranslateService`.

**Dashboard (`features/dashboard`)**
- One Highcharts chart (`<highcharts-chart>`) fed from a signal.
- A FullCalendar v7 **resource timeline** (`@fullcalendar/angular-scheduler`) with mock resources and events. Set
  `schedulerLicenseKey` from config, using a placeholder in dev, and add a comment that a
  commercial license is required for production.
- A small markdown panel rendered with `marked` + `highlight.js` (sanitize the output with Angular's `DomSanitizer`).

**Editors (shared, lazy-loaded)**
- `shared/code-editor`: CodeMirror 6 wrapper with a `language` input (`json | sql | html`),
  `value` model signal, and `readonly` input.
- `shared/json-editor`: `vanilla-jsoneditor` wrapper (create in `afterNextRender`, destroy on `DestroyRef`).
- `shared/rich-text-editor`: see the wrapper contracts below.
- Load heavy libs (CodeMirror, jsoneditor, TipTap, Highcharts, FullCalendar, jszip) only in
  lazy chunks or via dynamic `import()`. Don't import them into the initial bundle.

### Wrapper contracts

```ts
// <app-data-grid>
columns = input.required<GridColumn<T>[]>();   // { id, header (i18n key), cell?: (row)=>string, sortable?, width? }
rows    = input.required<T[]>();
loading = input(false);
pageSize = input(20);
rowAction = output<{ action: string; row: T }>();
sortChange = output<{ id: string; dir: 'asc' | 'desc' | null }>();

// <app-rich-text-editor>
value = model<string>('');                     // HTML
placeholder = input<string>('');
readonly = input(false);
```

## 5. Tests, formatting and docs

- **Vitest**: `ng test` runs Vitest with `jsdom` (configure it in `angular.json` `test` target;
  add `vitest.config.ts` only for extras like coverage). Add `"test": "ng test --watch=false"`
  and `"test:watch": "ng test"` scripts.
- Sample specs (all must pass):
  - `app.spec.ts`: the shell renders and the sidenav shows the nav items
  - `items.store.spec.ts`: filtering and CRUD state transitions with the mock service
  - `breadcrumbs.component.spec.ts`: crumbs derived from route data
  - Use `provideHttpClientTesting()` and a fake translate loader in tests.
- **Prettier**: `.prettierrc.json` (`singleQuote: true`, `printWidth: 120`, `plugins: ["prettier-plugin-tailwindcss"]`,
  an Angular HTML parser override), `.prettierignore`, and scripts `format` / `format:check`.
- **AGENTS.md**: stack summary, folder conventions, rules (standalone only, OnPush,
  signals over BehaviorSubject for local state, `inject()` over constructor DI, new control
  flow `@if/@for/@switch`, `input()/output()/model()` APIs, no NgModules, Hlm components
  from `@spartan-ng/helm/*`, add a component with `ng g @spartan-ng/cli:ui <name>`,
  i18n keys required for all UI text, heavy libs lazy-only, grid/editor only via wrappers),
  commands, and a "how to add a feature" checklist.

## 6. Verify (required. Paste the output.)

Run each of these and fix every failure before you report done:
```bash
npm run format:check
npm test            # all specs green
npm run build       # production build, no errors; report initial bundle size
npm start           # dev server starts; curl http://localhost:4200 returns 200; stop it
```
Also check:
- No `any` types in app code (enable `strict` and the `strictTemplates` Angular compiler options).
- The initial bundle doesn't contain highcharts, fullcalendar, codemirror, tiptap, jsoneditor or jszip
  (check the build stats / chunk names).
- Hash routing works: `/#/items` loads the CRUD screen.
- Theme: every `--state-*`, `--note-*`, base and chart token in Appendix A resolves to a
  non-empty computed value in both light and `.dark` (add a spec or a dev-only check). The
  state palette panel and the item status badges render correctly in both modes.

---

# Deliverable / final report

When done, reply with:
1. The final `package.json` dependencies and devDependencies with resolved versions
2. A tree of the created files (depth 4, excluding `node_modules`)
3. Output of test + build (summarised), including bundle sizes
4. Which optional path you took (`@suryabi/*` vs alternatives) and why
5. Any deviations from this prompt and the reason for each

---

# Appendix A: Theme tokens (copy verbatim into `src/styles/theme.css`)

Light values go on `:root` and dark values on `.dark`. Both modes define the same 182 variables.
Put the `@theme inline` mapping from section 2a **after** these blocks in the same file.

```css
:root {
  --state-orange-dot: var(--color-orange-500);
  --state-orange-badge-bg: var(--color-orange-100);
  --state-orange-badge-fg: var(--color-orange-800);
  --state-orange-surface: var(--color-orange-50);
  --state-orange-surface-strong: var(--color-orange-100);
  --state-orange-border: color-mix(in oklch, var(--color-orange-500) 40%, transparent);
  --state-red-dot: var(--color-red-500);
  --state-red-badge-bg: var(--color-red-100);
  --state-red-badge-fg: var(--color-red-800);
  --state-red-surface: var(--color-red-50);
  --state-red-surface-strong: var(--color-red-100);
  --state-red-border: color-mix(in oklch, var(--color-red-500) 40%, transparent);
  --state-yellow-dot: var(--color-yellow-400);
  --state-yellow-badge-bg: var(--color-yellow-100);
  --state-yellow-badge-fg: var(--color-yellow-800);
  --state-yellow-surface: var(--color-yellow-50);
  --state-yellow-surface-strong: var(--color-yellow-100);
  --state-yellow-border: color-mix(in oklch, var(--color-yellow-400) 40%, transparent);
  --state-green-dot: var(--color-green-500);
  --state-green-badge-bg: var(--color-green-100);
  --state-green-badge-fg: var(--color-green-800);
  --state-green-surface: var(--color-green-50);
  --state-green-surface-strong: var(--color-green-100);
  --state-green-border: color-mix(in oklch, var(--color-green-500) 40%, transparent);
  --state-dark-green-dot: var(--color-emerald-700);
  --state-dark-green-badge-bg: var(--color-emerald-100);
  --state-dark-green-badge-fg: var(--color-emerald-800);
  --state-dark-green-surface: var(--color-emerald-50);
  --state-dark-green-surface-strong: var(--color-emerald-100);
  --state-dark-green-border: color-mix(in oklch, var(--color-emerald-700) 40%, transparent);
  --state-beige-dot: #c2a878;
  --state-beige-badge-bg: #f0e6d2;
  --state-beige-badge-fg: #7a6440;
  --state-beige-surface: #faf5e8;
  --state-beige-surface-strong: #f0e6d2;
  --state-beige-border: color-mix(in srgb, #c2a878 40%, transparent);
  --state-blue-dot: var(--color-blue-500);
  --state-blue-badge-bg: var(--color-blue-100);
  --state-blue-badge-fg: var(--color-blue-800);
  --state-blue-surface: var(--color-blue-50);
  --state-blue-surface-strong: var(--color-blue-100);
  --state-blue-border: color-mix(in oklch, var(--color-blue-500) 40%, transparent);
  --state-pink-dot: var(--color-pink-500);
  --state-pink-badge-bg: var(--color-pink-100);
  --state-pink-badge-fg: var(--color-pink-800);
  --state-pink-surface: var(--color-pink-50);
  --state-pink-surface-strong: var(--color-pink-100);
  --state-pink-border: color-mix(in oklch, var(--color-pink-500) 40%, transparent);
  --state-gray-dot: var(--color-gray-400);
  --state-gray-badge-bg: var(--color-gray-100);
  --state-gray-badge-fg: var(--color-gray-700);
  --state-gray-surface: var(--color-gray-50);
  --state-gray-surface-strong: var(--color-gray-100);
  --state-gray-border: color-mix(in oklch, var(--color-gray-400) 40%, transparent);
  --state-purple-dot: var(--color-purple-500);
  --state-purple-badge-bg: var(--color-purple-100);
  --state-purple-badge-fg: var(--color-purple-800);
  --state-purple-surface: var(--color-purple-50);
  --state-purple-surface-strong: var(--color-purple-100);
  --state-purple-border: color-mix(in oklch, var(--color-purple-500) 40%, transparent);
  --state-dark-gray-dot: var(--color-slate-600);
  --state-dark-gray-badge-bg: var(--color-slate-100);
  --state-dark-gray-badge-fg: var(--color-slate-700);
  --state-dark-gray-surface: var(--color-slate-50);
  --state-dark-gray-surface-strong: var(--color-slate-100);
  --state-dark-gray-border: color-mix(in oklch, var(--color-slate-600) 40%, transparent);
  --state-brown-dot: var(--color-amber-800);
  --state-brown-badge-bg: var(--color-amber-100);
  --state-brown-badge-fg: var(--color-amber-900);
  --state-brown-surface: var(--color-amber-50);
  --state-brown-surface-strong: var(--color-amber-100);
  --state-brown-border: color-mix(in oklch, var(--color-amber-800) 40%, transparent);
  --state-teal-dot: #50afa5;
  --state-teal-badge-bg: color-mix(in srgb, #50afa5 22%, white);
  --state-teal-badge-fg: color-mix(in srgb, #50afa5 40%, black);
  --state-teal-surface: color-mix(in srgb, #50afa5 8%, white);
  --state-teal-surface-strong: color-mix(in srgb, #50afa5 22%, white);
  --state-teal-border: color-mix(in srgb, #50afa5 40%, transparent);
  --state-indigo-dot: #6978cd;
  --state-indigo-badge-bg: color-mix(in srgb, #6978cd 22%, white);
  --state-indigo-badge-fg: color-mix(in srgb, #6978cd 40%, black);
  --state-indigo-surface: color-mix(in srgb, #6978cd 8%, white);
  --state-indigo-surface-strong: color-mix(in srgb, #6978cd 22%, white);
  --state-indigo-border: color-mix(in srgb, #6978cd 40%, transparent);
  --state-coral-dot: #e68278;
  --state-coral-badge-bg: color-mix(in srgb, #e68278 22%, white);
  --state-coral-badge-fg: color-mix(in srgb, #e68278 40%, black);
  --state-coral-surface: color-mix(in srgb, #e68278 8%, white);
  --state-coral-surface-strong: color-mix(in srgb, #e68278 22%, white);
  --state-coral-border: color-mix(in srgb, #e68278 40%, transparent);
  --state-slate-dot: #7d91a5;
  --state-slate-badge-bg: color-mix(in srgb, #7d91a5 22%, white);
  --state-slate-badge-fg: color-mix(in srgb, #7d91a5 40%, black);
  --state-slate-surface: color-mix(in srgb, #7d91a5 8%, white);
  --state-slate-surface-strong: color-mix(in srgb, #7d91a5 22%, white);
  --state-slate-border: color-mix(in srgb, #7d91a5 40%, transparent);
  --state-sage-dot: #8caf91;
  --state-sage-badge-bg: color-mix(in srgb, #8caf91 22%, white);
  --state-sage-badge-fg: color-mix(in srgb, #8caf91 40%, black);
  --state-sage-surface: color-mix(in srgb, #8caf91 8%, white);
  --state-sage-surface-strong: color-mix(in srgb, #8caf91 22%, white);
  --state-sage-border: color-mix(in srgb, #8caf91 40%, transparent);
  --state-navy-dot: #465fa0;
  --state-navy-badge-bg: color-mix(in srgb, #465fa0 22%, white);
  --state-navy-badge-fg: color-mix(in srgb, #465fa0 40%, black);
  --state-navy-surface: color-mix(in srgb, #465fa0 8%, white);
  --state-navy-surface-strong: color-mix(in srgb, #465fa0 22%, white);
  --state-navy-border: color-mix(in srgb, #465fa0 40%, transparent);
  --state-magenta-dot: #d264af;
  --state-magenta-badge-bg: color-mix(in srgb, #d264af 22%, white);
  --state-magenta-badge-fg: color-mix(in srgb, #d264af 40%, black);
  --state-magenta-surface: color-mix(in srgb, #d264af 8%, white);
  --state-magenta-surface-strong: color-mix(in srgb, #d264af 22%, white);
  --state-magenta-border: color-mix(in srgb, #d264af 40%, transparent);
  --state-gold-dot: #dcaf46;
  --state-gold-badge-bg: color-mix(in srgb, #dcaf46 22%, white);
  --state-gold-badge-fg: color-mix(in srgb, #dcaf46 40%, black);
  --state-gold-surface: color-mix(in srgb, #dcaf46 8%, white);
  --state-gold-surface-strong: color-mix(in srgb, #dcaf46 22%, white);
  --state-gold-border: color-mix(in srgb, #dcaf46 40%, transparent);
  --state-plum-dot: #9b69a5;
  --state-plum-badge-bg: color-mix(in srgb, #9b69a5 22%, white);
  --state-plum-badge-fg: color-mix(in srgb, #9b69a5 40%, black);
  --state-plum-surface: color-mix(in srgb, #9b69a5 8%, white);
  --state-plum-surface-strong: color-mix(in srgb, #9b69a5 22%, white);
  --state-plum-border: color-mix(in srgb, #9b69a5 40%, transparent);
  --state-mint-dot: #8cd2b9;
  --state-mint-badge-bg: color-mix(in srgb, #8cd2b9 22%, white);
  --state-mint-badge-fg: color-mix(in srgb, #8cd2b9 40%, black);
  --state-mint-surface: color-mix(in srgb, #8cd2b9 8%, white);
  --state-mint-surface-strong: color-mix(in srgb, #8cd2b9 22%, white);
  --state-mint-border: color-mix(in srgb, #8cd2b9 40%, transparent);
  --state-rust-dot: #c37355;
  --state-rust-badge-bg: color-mix(in srgb, #c37355 22%, white);
  --state-rust-badge-fg: color-mix(in srgb, #c37355 40%, black);
  --state-rust-surface: color-mix(in srgb, #c37355 8%, white);
  --state-rust-surface-strong: color-mix(in srgb, #c37355 22%, white);
  --state-rust-border: color-mix(in srgb, #c37355 40%, transparent);
  --state-sky-dot: #82b9dc;
  --state-sky-badge-bg: color-mix(in srgb, #82b9dc 22%, white);
  --state-sky-badge-fg: color-mix(in srgb, #82b9dc 40%, black);
  --state-sky-surface: color-mix(in srgb, #82b9dc 8%, white);
  --state-sky-surface-strong: color-mix(in srgb, #82b9dc 22%, white);
  --state-sky-border: color-mix(in srgb, #82b9dc 40%, transparent);
  --note-badge-bg: var(--color-purple-100);
  --note-badge-fg: var(--color-purple-800);
  --note-border: color-mix(in oklch, var(--color-purple-400) 50%, transparent);
  --radius: 0.625rem;
  --background: #F8FAFC;
  --foreground: #0F172A;
  --card: #FFFFFF;
  --card-foreground: #0F172A;
  --popover: #FFFFFF;
  --popover-foreground: #0F172A;
  --primary: #4F46E5;
  --primary-foreground: #FFFFFF;
  --secondary: #F1F5F9;
  --secondary-foreground: #0F172A;
  --muted: #F1F5F9;
  --muted-foreground: #64748B;
  --accent: #EEF2FF;
  --accent-foreground: #3730A3;
  --destructive: #DC2626;
  --border: #E2E8F0;
  --input: #E2E8F0;
  --ring: #6366F1;
  --sidebar: #FFFFFF;
  --sidebar-foreground: #334155;
  --sidebar-primary: #4F46E5;
  --sidebar-primary-foreground: #FFFFFF;
  --sidebar-accent: #EEF2FF;
  --sidebar-accent-foreground: #3730A3;
  --sidebar-border: #E2E8F0;
  --sidebar-ring: #6366F1;
  --chart-1: #4F46E5;
  --chart-2: #0EA5E9;
  --chart-3: #10B981;
  --chart-4: #F59E0B;
  --chart-5: #EC4899;
  --chart-6: #8B5CF6;
  --chart-7: #14B8A6;
  --chart-8: #F97316;
}

.dark {
  --state-orange-dot: var(--color-orange-400);
  --state-orange-badge-bg: color-mix(in oklch, var(--color-orange-900) 40%, transparent);
  --state-orange-badge-fg: var(--color-orange-200);
  --state-orange-surface: color-mix(in oklch, var(--color-orange-950) 30%, transparent);
  --state-orange-surface-strong: color-mix(in oklch, var(--color-orange-950) 50%, transparent);
  --state-orange-border: color-mix(in oklch, var(--color-orange-400) 40%, transparent);
  --state-red-dot: var(--color-red-400);
  --state-red-badge-bg: color-mix(in oklch, var(--color-red-900) 40%, transparent);
  --state-red-badge-fg: var(--color-red-200);
  --state-red-surface: color-mix(in oklch, var(--color-red-950) 30%, transparent);
  --state-red-surface-strong: color-mix(in oklch, var(--color-red-950) 50%, transparent);
  --state-red-border: color-mix(in oklch, var(--color-red-400) 40%, transparent);
  --state-yellow-dot: var(--color-yellow-300);
  --state-yellow-badge-bg: color-mix(in oklch, var(--color-yellow-900) 40%, transparent);
  --state-yellow-badge-fg: var(--color-yellow-200);
  --state-yellow-surface: color-mix(in oklch, var(--color-yellow-950) 30%, transparent);
  --state-yellow-surface-strong: color-mix(in oklch, var(--color-yellow-950) 50%, transparent);
  --state-yellow-border: color-mix(in oklch, var(--color-yellow-300) 40%, transparent);
  --state-green-dot: var(--color-green-400);
  --state-green-badge-bg: color-mix(in oklch, var(--color-green-900) 40%, transparent);
  --state-green-badge-fg: var(--color-green-200);
  --state-green-surface: color-mix(in oklch, var(--color-green-950) 30%, transparent);
  --state-green-surface-strong: color-mix(in oklch, var(--color-green-950) 50%, transparent);
  --state-green-border: color-mix(in oklch, var(--color-green-400) 40%, transparent);
  --state-dark-green-dot: var(--color-emerald-500);
  --state-dark-green-badge-bg: color-mix(in oklch, var(--color-emerald-900) 40%, transparent);
  --state-dark-green-badge-fg: var(--color-emerald-200);
  --state-dark-green-surface: color-mix(in oklch, var(--color-emerald-950) 30%, transparent);
  --state-dark-green-surface-strong: color-mix(in oklch, var(--color-emerald-950) 50%, transparent);
  --state-dark-green-border: color-mix(in oklch, var(--color-emerald-500) 40%, transparent);
  --state-beige-dot: #a68a5c;
  --state-beige-badge-bg: color-mix(in srgb, #4a3f2a 60%, transparent);
  --state-beige-badge-fg: #e4d6b3;
  --state-beige-surface: color-mix(in srgb, #3a3220 30%, transparent);
  --state-beige-surface-strong: color-mix(in srgb, #3a3220 55%, transparent);
  --state-beige-border: color-mix(in srgb, #a68a5c 40%, transparent);
  --state-blue-dot: var(--color-blue-400);
  --state-blue-badge-bg: color-mix(in oklch, var(--color-blue-900) 40%, transparent);
  --state-blue-badge-fg: var(--color-blue-200);
  --state-blue-surface: color-mix(in oklch, var(--color-blue-950) 30%, transparent);
  --state-blue-surface-strong: color-mix(in oklch, var(--color-blue-950) 50%, transparent);
  --state-blue-border: color-mix(in oklch, var(--color-blue-400) 40%, transparent);
  --state-pink-dot: var(--color-pink-400);
  --state-pink-badge-bg: color-mix(in oklch, var(--color-pink-900) 40%, transparent);
  --state-pink-badge-fg: var(--color-pink-200);
  --state-pink-surface: color-mix(in oklch, var(--color-pink-950) 30%, transparent);
  --state-pink-surface-strong: color-mix(in oklch, var(--color-pink-950) 50%, transparent);
  --state-pink-border: color-mix(in oklch, var(--color-pink-400) 40%, transparent);
  --state-gray-dot: var(--color-gray-500);
  --state-gray-badge-bg: color-mix(in oklch, var(--color-gray-800) 50%, transparent);
  --state-gray-badge-fg: var(--color-gray-200);
  --state-gray-surface: color-mix(in oklch, var(--color-gray-900) 30%, transparent);
  --state-gray-surface-strong: color-mix(in oklch, var(--color-gray-900) 50%, transparent);
  --state-gray-border: color-mix(in oklch, var(--color-gray-500) 40%, transparent);
  --state-purple-dot: var(--color-purple-400);
  --state-purple-badge-bg: color-mix(in oklch, var(--color-purple-900) 40%, transparent);
  --state-purple-badge-fg: var(--color-purple-200);
  --state-purple-surface: color-mix(in oklch, var(--color-purple-950) 30%, transparent);
  --state-purple-surface-strong: color-mix(in oklch, var(--color-purple-950) 50%, transparent);
  --state-purple-border: color-mix(in oklch, var(--color-purple-400) 40%, transparent);
  --state-dark-gray-dot: var(--color-slate-400);
  --state-dark-gray-badge-bg: color-mix(in oklch, var(--color-slate-800) 50%, transparent);
  --state-dark-gray-badge-fg: var(--color-slate-200);
  --state-dark-gray-surface: color-mix(in oklch, var(--color-slate-900) 30%, transparent);
  --state-dark-gray-surface-strong: color-mix(in oklch, var(--color-slate-900) 50%, transparent);
  --state-dark-gray-border: color-mix(in oklch, var(--color-slate-400) 40%, transparent);
  --state-brown-dot: var(--color-amber-600);
  --state-brown-badge-bg: color-mix(in oklch, var(--color-amber-900) 40%, transparent);
  --state-brown-badge-fg: var(--color-amber-200);
  --state-brown-surface: color-mix(in oklch, var(--color-amber-950) 30%, transparent);
  --state-brown-surface-strong: color-mix(in oklch, var(--color-amber-950) 50%, transparent);
  --state-brown-border: color-mix(in oklch, var(--color-amber-600) 40%, transparent);
  --state-teal-dot: #50afa5;
  --state-teal-badge-bg: color-mix(in srgb, #50afa5 25%, transparent);
  --state-teal-badge-fg: color-mix(in srgb, #50afa5 45%, white);
  --state-teal-surface: color-mix(in srgb, #50afa5 10%, transparent);
  --state-teal-surface-strong: color-mix(in srgb, #50afa5 18%, transparent);
  --state-teal-border: color-mix(in srgb, #50afa5 40%, transparent);
  --state-indigo-dot: #6978cd;
  --state-indigo-badge-bg: color-mix(in srgb, #6978cd 25%, transparent);
  --state-indigo-badge-fg: color-mix(in srgb, #6978cd 45%, white);
  --state-indigo-surface: color-mix(in srgb, #6978cd 10%, transparent);
  --state-indigo-surface-strong: color-mix(in srgb, #6978cd 18%, transparent);
  --state-indigo-border: color-mix(in srgb, #6978cd 40%, transparent);
  --state-coral-dot: #e68278;
  --state-coral-badge-bg: color-mix(in srgb, #e68278 25%, transparent);
  --state-coral-badge-fg: color-mix(in srgb, #e68278 45%, white);
  --state-coral-surface: color-mix(in srgb, #e68278 10%, transparent);
  --state-coral-surface-strong: color-mix(in srgb, #e68278 18%, transparent);
  --state-coral-border: color-mix(in srgb, #e68278 40%, transparent);
  --state-slate-dot: #7d91a5;
  --state-slate-badge-bg: color-mix(in srgb, #7d91a5 25%, transparent);
  --state-slate-badge-fg: color-mix(in srgb, #7d91a5 45%, white);
  --state-slate-surface: color-mix(in srgb, #7d91a5 10%, transparent);
  --state-slate-surface-strong: color-mix(in srgb, #7d91a5 18%, transparent);
  --state-slate-border: color-mix(in srgb, #7d91a5 40%, transparent);
  --state-sage-dot: #8caf91;
  --state-sage-badge-bg: color-mix(in srgb, #8caf91 25%, transparent);
  --state-sage-badge-fg: color-mix(in srgb, #8caf91 45%, white);
  --state-sage-surface: color-mix(in srgb, #8caf91 10%, transparent);
  --state-sage-surface-strong: color-mix(in srgb, #8caf91 18%, transparent);
  --state-sage-border: color-mix(in srgb, #8caf91 40%, transparent);
  --state-navy-dot: #465fa0;
  --state-navy-badge-bg: color-mix(in srgb, #465fa0 25%, transparent);
  --state-navy-badge-fg: color-mix(in srgb, #465fa0 45%, white);
  --state-navy-surface: color-mix(in srgb, #465fa0 10%, transparent);
  --state-navy-surface-strong: color-mix(in srgb, #465fa0 18%, transparent);
  --state-navy-border: color-mix(in srgb, #465fa0 40%, transparent);
  --state-magenta-dot: #d264af;
  --state-magenta-badge-bg: color-mix(in srgb, #d264af 25%, transparent);
  --state-magenta-badge-fg: color-mix(in srgb, #d264af 45%, white);
  --state-magenta-surface: color-mix(in srgb, #d264af 10%, transparent);
  --state-magenta-surface-strong: color-mix(in srgb, #d264af 18%, transparent);
  --state-magenta-border: color-mix(in srgb, #d264af 40%, transparent);
  --state-gold-dot: #dcaf46;
  --state-gold-badge-bg: color-mix(in srgb, #dcaf46 25%, transparent);
  --state-gold-badge-fg: color-mix(in srgb, #dcaf46 45%, white);
  --state-gold-surface: color-mix(in srgb, #dcaf46 10%, transparent);
  --state-gold-surface-strong: color-mix(in srgb, #dcaf46 18%, transparent);
  --state-gold-border: color-mix(in srgb, #dcaf46 40%, transparent);
  --state-plum-dot: #9b69a5;
  --state-plum-badge-bg: color-mix(in srgb, #9b69a5 25%, transparent);
  --state-plum-badge-fg: color-mix(in srgb, #9b69a5 45%, white);
  --state-plum-surface: color-mix(in srgb, #9b69a5 10%, transparent);
  --state-plum-surface-strong: color-mix(in srgb, #9b69a5 18%, transparent);
  --state-plum-border: color-mix(in srgb, #9b69a5 40%, transparent);
  --state-mint-dot: #8cd2b9;
  --state-mint-badge-bg: color-mix(in srgb, #8cd2b9 25%, transparent);
  --state-mint-badge-fg: color-mix(in srgb, #8cd2b9 45%, white);
  --state-mint-surface: color-mix(in srgb, #8cd2b9 10%, transparent);
  --state-mint-surface-strong: color-mix(in srgb, #8cd2b9 18%, transparent);
  --state-mint-border: color-mix(in srgb, #8cd2b9 40%, transparent);
  --state-rust-dot: #c37355;
  --state-rust-badge-bg: color-mix(in srgb, #c37355 25%, transparent);
  --state-rust-badge-fg: color-mix(in srgb, #c37355 45%, white);
  --state-rust-surface: color-mix(in srgb, #c37355 10%, transparent);
  --state-rust-surface-strong: color-mix(in srgb, #c37355 18%, transparent);
  --state-rust-border: color-mix(in srgb, #c37355 40%, transparent);
  --state-sky-dot: #82b9dc;
  --state-sky-badge-bg: color-mix(in srgb, #82b9dc 25%, transparent);
  --state-sky-badge-fg: color-mix(in srgb, #82b9dc 45%, white);
  --state-sky-surface: color-mix(in srgb, #82b9dc 10%, transparent);
  --state-sky-surface-strong: color-mix(in srgb, #82b9dc 18%, transparent);
  --state-sky-border: color-mix(in srgb, #82b9dc 40%, transparent);
  --note-badge-bg: color-mix(in oklch, var(--color-purple-900) 40%, transparent);
  --note-badge-fg: var(--color-purple-200);
  --note-border: color-mix(in oklch, var(--color-purple-400) 40%, transparent);
  --radius: 0.625rem;
  --background: #0B1120;
  --foreground: #F1F5F9;
  --card: #111A2E;
  --card-foreground: #F1F5F9;
  --popover: #111A2E;
  --popover-foreground: #F1F5F9;
  --primary: #818CF8;
  --primary-foreground: #0F172A;
  --secondary: #1E293B;
  --secondary-foreground: #F1F5F9;
  --muted: #1E293B;
  --muted-foreground: #94A3B8;
  --accent: #252A4A;
  --accent-foreground: #C7D2FE;
  --destructive: #F87171;
  --border: #263248;
  --input: #263248;
  --ring: #818CF8;
  --sidebar: #070C18;
  --sidebar-foreground: #E2E8F0;
  --sidebar-primary: #6366F1;
  --sidebar-primary-foreground: #FFFFFF;
  --sidebar-accent: #1E293B;
  --sidebar-accent-foreground: #C7D2FE;
  --sidebar-border: #1E293B;
  --sidebar-ring: #818CF8;
  --chart-1: #818CF8;
  --chart-2: #38BDF8;
  --chart-3: #34D399;
  --chart-4: #FBBF24;
  --chart-5: #F472B6;
  --chart-6: #A78BFA;
  --chart-7: #2DD4BF;
  --chart-8: #FB923C;
}
```
