# ui — biq-data-population UI (Angular 22)

The JMeter runner UI: Angular 22, Spartan + Tailwind v4, Vitest. Screens: dashboard, new run, plans (+ insight rules), schedules, run detail.
See [AGENTS.md](AGENTS.md) for the stack, layout, rules and commands.

```bash
npm install
npm start       # http://localhost:4200 (proxies api/* → :5050)
npm test        # Vitest + jsdom
npm run build   # dist/biq-data-population-ui/browser
```
