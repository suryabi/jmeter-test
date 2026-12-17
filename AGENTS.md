# AGENTS.md — biq-data-population

How to work in this repo. Read [CONTEXT.md](CONTEXT.md) for what the app does and how it is deployed, and
[CLAUDE.md](CLAUDE.md) for JMX conventions and run debugging.

## Hard rules

1. **Context-path safe.** The app runs under `/biq-data-population/` on app-host.
   - Frontend URLs are relative (`api/runs`, never `/api/runs` or `http://localhost:5050`).
   - Don't hard-code `<base href>`: the server rewrites it at runtime.
   - Routes use hash routing (`withHashLocation()`).
   - Server redirects must be relative too (see the `report/` redirect).
2. **app-host contract.** `server.js` exports `createApp({ env, uiDir, contextPath })` and `dispose()`.
   - Inside `createApp`, read config from `env`, never `process.env`. Helper modules get it through
     `setRuntimeEnv(env)` (`jmx-parameters.js`, `scripts/validate.js`).
   - Never call `listen()` except in the `require.main === module` block.
   - New timers or long-lived resources must be released by `handler.dispose()`.
   - Keep `app.json` (`{"context":"biq-data-population","server":"server.js","static":"public"}`) in sync with
     `scripts/package.sh`. A new runtime file the server requires must be copied by `package.sh`.
3. **Secrets only in `tool-config`.** Locally use `.env` (gitignored). On servers, use the Jenkins managed file
   `tool-config` (`biq-data-population.<VAR>=…`). Never hard-code hosts, keys or tokens; hosts come from
   `ec2-servers`. Add every new variable to `.env.example` and to CONTEXT.md.
4. **Data outside the app folder.** Each deploy replaces the app folder, so `RUNS_DIR` and `SCHEDULES_DIR` must point
   outside it on servers.

## Layout

```
server.js              createApp: API (api/*), UI serving, run orchestration, scheduler startup
jmx-parameters.js      JMX parse / patch, BriefingIQ dropdown proxy
log-insights.js        insight rules over jmeter.log
scheduler.js           schedules store + timer
scripts/               validate, load-env, install-jmeter-plugins, setup helpers, package.sh
plans/                 JMeter plans (bundled into the artifact)
vendor/jmeter-plugins/ jpgc-json jars (bundled)
ui/                    Angular 22 UI (Spartan + Tailwind v4 + Vitest, zoneless, i18n); dev proxy ui/proxy.conf.json → :5050; rules in ui/AGENTS.md
app.json               app-host manifest
Jenkinsfile            Build_Deploy_BIQ_Data_Population
```

## Commands

```bash
npm run init           # first-time install + checks
npm run dev            # API :5050 + UI :4200 (proxies api/* to :5050)
npm start              # standalone server at http://localhost:5050/ (serves ui/dist if built)
npm run build          # Angular production build
npm test               # UI unit tests (Vitest, no browser)
npm run package        # build/biq-data-population.tar.gz
```

## Before committing

- `npm run build` succeeds; `npm test` passes if you touched the UI.
- `npm run package`, then `tar -tzf build/biq-data-population.tar.gz | head` shows `biq-data-population/app.json`
  and `biq-data-population/public/index.html`.
- `npm start` still works at `/`: the UI loads and `api/health` answers.
- Don't commit `node_modules/`, `ui/dist/`, `build/`, `runs/`, `schedules/` or `.env`.
- **Jenkinsfile edits:** no apostrophes inside single-quoted Groovy strings; don't name helpers like plugin steps
  (`run`, `bash`); double the backslashes inside `'''` shell blocks; the first run after changing parameters ends as
  NOT_BUILT, then use **Build with Parameters**.
