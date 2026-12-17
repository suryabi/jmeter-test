# CONTEXT — biq-data-population

## What it does

A **BriefingIQ data-population runner**. People pick a JMeter plan (`plans/*.jmx`), fill in its parameters in the
UI (some are dropdowns loaded live from the BriefingIQ API), and start a non-GUI JMeter run that creates requests,
activities, attendees and so on in a BriefingIQ environment. The UI follows the run's logs live, shows the JTL
samples and parsed insights, and opens JMeter's HTML report. Runs can also be scheduled (once, daily, cron).

It is not a load-testing harness.

## Architecture

```
Browser ──> app-host :9001 /biq-data-population/ ──> server.js createApp()
                                                     ├─ public/            Angular UI (hash routing)
                                                     ├─ api/*              JSON API + SSE log stream
                                                     ├─ jmx-parameters.js  JMX parsing / patching, BriefingIQ dropdown proxy
                                                     ├─ scheduler.js       schedules (timer, stopped by dispose())
                                                     └─ spawn java -jar ApacheJMeter.jar  (JMETER_HOME)
                                                              └─ writes RUNS_DIR/<uuid>__<label>/
```

- **Backend:** plain Node `http` handler, no framework. `server.js` exports `createApp({ env, uiDir, contextPath })`
  returning a `(req, res, next)` handler, plus `dispose()`.
- **Frontend:** Angular 22 + Spartan + Tailwind v4 in `ui/` (signals, OnPush, zoneless, i18n in `ui/public/i18n/en.json`, Vitest). All API URLs are relative (`api/...`), routing uses `withHashLocation()`.
- **JMeter:** runs on the same machine as the app. The vendored jpgc-json jars in `vendor/` are copied into
  `JMETER_HOME/lib` on startup when a plan needs them.

## Endpoints (relative to the app, e.g. `/biq-data-population/api/...`)

| Method | Path | Purpose |
|---|---|---|
| GET | `api/health` | Liveness + endpoint list (smoke test) |
| GET / POST | `api/plans` | List / upload plans |
| GET / DELETE | `api/plans/:file`, `api/plans/:file/download` | Download / delete a plan |
| GET / PUT | `api/plans/:file/insights` | Plan insight rules |
| GET | `api/parameters?plan=` | Parameter schema parsed from the JMX |
| POST | `api/field-options` | BriefingIQ API dropdown options |
| GET / POST | `api/runs` | List / start runs |
| GET / DELETE | `api/runs/:id` | Run detail / delete |
| POST | `api/runs/:id/stop` | Stop a run |
| GET | `api/runs/:id/log`, `api/runs/:id/log/stream` | Log poll / SSE stream |
| GET | `api/runs/:id/samples`, `api/runs/:id/samples/payload` | JTL samples |
| GET | `api/runs/:id/report/` | JMeter HTML dashboard |
| GET / POST / PUT / DELETE | `api/schedules`, `api/schedules/:id`, `api/schedules/:id/run-now`, `api/schedules/preview` | Schedules |

The same routes still answer without the `api/` prefix (for older scripts and `README.md` examples).
Any other GET returns the UI's `index.html` with `<base href>` set to the mount path.

## External systems

- **BriefingIQ API** (HTTPS): dropdown options, and everything the JMeter plans call. The Bearer token comes from
  the plan, the run's props (`header__Authorization`), or `BIQ_AUTHORIZATION`.
- **Apache JMeter 5.4+** and **Java 11+** installed on the host.

## Configuration (names only; values live in `.env` locally, `tool-config` on servers)

| Variable | Notes |
|---|---|
| `JMETER_HOME` | JMeter install folder (contains `bin/ApacheJMeter.jar`). Required on servers. |
| `JMETER_BIN` | Optional path to the `jmeter` script when `JMETER_HOME` isn't set |
| `JMETER_JAVA_HOME` | Optional Java for JMeter only |
| `RUNS_DIR` | Run artifacts. **Set outside the app folder on app-host** (each deploy replaces the folder). |
| `SCHEDULES_DIR` | Saved schedules. **Set outside the app folder on app-host.** |
| `PLANS_DIR` | Defaults to the bundled `plans/`. Plans uploaded in the UI go here and are lost on redeploy unless this points outside the app folder. |
| `UI_DIR` | Built UI folder (app-host passes `public/`) |
| `ALLOW_CONCURRENT_RUNS` | `true` to allow parallel runs |
| `BIQ_AUTHORIZATION` | Optional Bearer override for dropdown calls |
| `BIQ_DEBUG_API_FIELDS` | `true` to log dropdown calls |
| `DEFAULT_LOG_TAIL_LINES`, `MAX_LOG_CHUNK_BYTES`, `SSE_POLL_MS` | Tuning |
| `PORT` | Standalone only (default 5050) |

## Build and deploy

- **Jenkins job:** `Build_Deploy_BIQ_Data_Population` (this repo's `Jenkinsfile`). Repo `suryabi/biq-internal-tools`,
  branch `biq-data-population` (one branch per tool, named like the app context).
- **Creating the job** (once): New Item → `Build_Deploy_BIQ_Data_Population` → Pipeline → Definition "Pipeline script
  from SCM", SCM Git, repo `https://github.com/suryabi/biq-internal-tools.git`, credential `Git_PAT`, branch
  `*/biq-data-population`, script path `Jenkinsfile`. Save, then run "Build Now" once: that run stops at Initialize (no ENVIRONMENT yet) and deploys nothing, but registers the
  parameters from `properties([...])` (`BRANCH`, `ENVIRONMENT`, `HOST_HOME`, `APP_USER`, `RUN_TESTS`, `DEPLOY`,
  `UPDATE_ENV`, `SKIP_BUILD`); from then on use "Build with Parameters". Needs the Active Choices and Config File
  Provider plugins and in-process script approval for the two Groovy choice scripts (Manage Jenkins → In-process
  Script Approval), as for the other tool jobs.
- **Steps:** checkout → `npm ci` (root + `ui/`) → optional UI tests → `npm --prefix ui run build` →
  `scripts/package.sh` → `build/biq-data-population.tar.gz` → scp → `deploy-app.sh biq-data-population <tar>` →
  smoke test `/biq-data-population/` and `/biq-data-population/api/health`.
- **Environment:** picked from the managed file `ec2-servers`. Add the job to its `jobs` map:
  `"Build_Deploy_BIQ_Data_Population": ["<environment>"]`.
- **Variables:** managed file `tool-config`, keys `biq-data-population.<VAR>` (or
  `<environment>.biq-data-population.<VAR>`). Jenkins writes them to `/opt/app-host/config/biq-data-population.env`.
  Minimum:
  ```properties
  biq-data-population.JMETER_HOME=/opt/jmeter/apache-jmeter-5.x
  biq-data-population.RUNS_DIR=/opt/app-host/data/biq-data-population/runs
  biq-data-population.SCHEDULES_DIR=/opt/app-host/data/biq-data-population/schedules
  ```
  The `deploy` user must be able to write those folders and run `java`.
- **URL:** `http://<server>:9001/biq-data-population/`
- **Rollback:** `sudo -u deploy /opt/app-host/bin/deploy-app.sh --rollback biq-data-population`

On reload, `dispose()` stops the scheduler timer. JMeter runs that are in progress keep running and finish writing
to `RUNS_DIR`; the new instance reads them from disk.
