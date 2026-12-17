# AGENTS.md — ui (biq-data-population UI, Angular 22)

The runner UI for biq-data-population. `scripts/package.sh` ships `dist/biq-data-population-ui/browser` as `public/`.
Read the repo-root [AGENTS.md](../AGENTS.md) for the app-host rules (relative URLs, hash routing, `api/` prefix).

## Stack

| Area | Packages |
|---|---|
| Framework | Angular 22: standalone, signals, OnPush everywhere, zoneless, lazy routes (`loadComponent`) |
| Build / test | `@angular/build` (esbuild + Vite), `ng test` → Vitest 4 + jsdom |
| Styling | Tailwind v4 (`@tailwindcss/postcss`), `tw-animate-css`, cva + clsx + tailwind-merge |
| UI | Spartan brain + Hlm components in `libs/ui/*` (`@spartan-ng/helm/*`), `@angular/cdk`, ng-icons (lucide) |
| Grid / rich text | TanStack Table and TipTap 3 (ngx-tiptap), only behind `<app-data-grid>` / `<app-rich-text-editor>` |
| Other | FullCalendar 7 + scheduler, Highcharts, ngx-translate, luxon, temporal-polyfill, marked + highlight.js, CodeMirror 6, vanilla-jsoneditor, jszip, ngx-sonner |

`@suryabi/spartan-grid` / `@suryabi/spartan-editor` were not used (no GitHub Packages access was assumed). To switch,
see `.npmrc.example`, then change only the two wrapper components.

## Layout

```
libs/ui/<name>/src           Spartan Hlm components (generated; dropdown-menu, sonner and icon are hand-written)
src/styles.css               Tailwind entry (theme(static)), .state-surface-* classes
src/styles/theme.css         brand tokens (light :root + .dark) + @theme inline mapping + FullCalendar vars
src/styles/theme-tokens.json same tokens as data (specs, dev theme check)
src/app/core/http            API_BASE_URL token ('api'), auth / error / loading interceptors
src/app/core/routing         page() route helper (title + breadcrumb keys), translated TitleStrategy
src/app/core/layout          LayoutService: theme + sidenav signals, persisted
src/app/core/theme           chart-theme.ts (Highcharts from tokens), dev-only token check
src/app/core/date            luxon helpers
src/app/layout/shell|sidenav <app-shell> and <app-sidenav> (nav items in nav.config.ts)
src/app/shared               breadcrumbs, confirm-dialog, dialogs, load-error, data-grid, rich-text-editor,
                             code-editor, json-editor, state-color, not-found
src/app/core/runner          RunnerService (API client), runner.models.ts, ActiveRunService (live-run poll), utils/
src/app/shared/option-picker searchable single/multi select used for JMX API dropdowns (form control)
src/app/features             runs (dashboard, route ''), create-run ('create', start-run-form), plans (+ insight
                             rule editor), schedules (list + edit), run-detail ('runs/:id': log SSE, samples, report)
public/i18n/en.json          translations, loaded from ./i18n/*.json
```

## Rules

- Standalone components only, no NgModules. `ChangeDetectionStrategy.OnPush` on every component.
- Signals for local state (not BehaviorSubject). `inject()`, not constructor DI. `input()` / `output()` / `model()`.
- New control flow only: `@if`, `@for`, `@switch`.
- Hlm components come from `@spartan-ng/helm/*`. Add one with `npx ng g @spartan-ng/cli:ui <name>`.
- Every user-facing string goes through `translate` (keys in `public/i18n/en.json`).
- Heavy libraries (Highcharts, FullCalendar, CodeMirror, TipTap, jsoneditor, jszip) only in lazy routes or behind
  dynamic `import()`. Never import them from `app.config.ts`, the shell or `shared/` code used by the shell.
- Grids and rich text only through `<app-data-grid>` and `<app-rich-text-editor>`.
- **Colours:** never hard-code hex values in components. Use semantic classes (`bg-primary`, `text-muted-foreground`,
  `bg-state-red-badge-bg` …) or `stateVar()`. To add a state colour, update `theme.css`, `theme-tokens.json` and
  `STATE_COLORS` together (the spec checks they agree).
- State badges: use the `<app-state-badge [color] [dot]>` wrapper (not an `hlmBadge` variant).
- Relative URLs only (`api/...`, `./i18n/`), hash routing; the server rewrites `<base href>`.
- No `any` in app code (`strict` + `strictTemplates` are on).

## Commands

```bash
npm install
npm start              # http://localhost:4200, proxies api/* → http://localhost:5050
npm test               # Vitest, once
npm run test:watch
npm run build          # dist/biq-data-population-ui/browser
npm run format         # prettier (+ tailwind class sorting)
npm run format:check
```

## Adding a feature

1. Create `src/app/features/<name>/<name>.page.ts` (standalone, OnPush).
2. Add a route in `app.routes.ts` with `page('<path>', 'nav.<name>', () => import(...))`.
3. Add a nav entry in `layout/sidenav/nav.config.ts` and register its lucide icon in `sidenav.component.ts`.
4. Add translation keys to `public/i18n/en.json`.
5. Put HTTP calls in a `<name>.service.ts` using `API_BASE_URL`; state in a `<name>.store.ts` with signals.
6. Add a spec for the store or any non-trivial logic; run `npm test` and `npm run build`.
