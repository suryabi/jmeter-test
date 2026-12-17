# Prompt: convert a tool to an app-host app (build + deploy job)

Copy everything below the line into Claude or Cursor, opened in the tool's repository. Replace the three
`<…>` values first. The reference implementation is **suryabi/biq-internal-tools**: its `Jenkinsfile`,
`scripts/package.sh`, `app.json`, `server.js` (`createApp`), `CONTEXT.md` and `AGENTS.md`. If the assistant can read
that repo, tell it to copy from there.

---

Convert this repository into an **app-host application** with a Jenkins build-and-deploy job, following the same
pattern as `suryabi/zoom-ds-preview`.

- App name / context: **biq-data-populate** (lowercase, hyphens; it becomes the URL path `/<app-name>/`)
- GitHub repo: **suryabi/biq-internal-tools**
- GitHub branch: **biq-data-populate**
- Kind: **`frontend & node-backend`**

## How app-host works (target platform — do not change it)

- One Node process (`/opt/app-host/host.js`, systemd unit `app-host`, port **9001**) serves every folder in
  `/opt/app-host/apps/<context>/` at `http://<server>:9001/<context>/`.
- `/opt/app-host/bin/deploy-app.sh <context> <artifact.tar.gz>` unpacks to a staging folder and swaps it into place in
  one step. It keeps 3 previous releases, then hot-reloads **only** that app. `--rollback <context>` and `--list`
  also exist. It runs as the user **`deploy`**.
- Per-app environment variables come from `/opt/app-host/config/<context>.env` (KEY=value). This file is never part of
  the repo or the artifact.
- Admin endpoints: `GET /_host/health` and `GET /_host/apps`. `POST /_host/reload/<context>` needs the header
  `x-admin-token: $ADMIN_TOKEN` (from `/opt/app-host/.env`).

## App contract

**Artifact layout** (`build/<app-name>.tar.gz`, containing a single top-level folder `<app-name>/`):

```
<app-name>/
  app.json            {"context":"<app-name>","static":"public"}               (frontend-only)
                      {"context":"<app-name>","server":"server.js","static":"public"}   (node-backend)
  public/             built UI (index.html + assets)
  server.js …         backend files (node-backend only)
  package.json, package-lock.json, node_modules/   (production deps only: npm ci --omit=dev)
  DEPLOY_INFO.json    {"app","build","commit","branch","builtAt"}  — generate it with node (JSON.stringify), never with a heredoc
```

**Frontend rules** (Angular/React/plain):

- All API and asset URLs are **relative**: `api/items`, never `/api/items` and never `http://localhost…`.
- The built `index.html` keeps `<base href="/">`. app-host rewrites it to `/<app-name>/` at runtime, so do not build
  with a hard-coded base href.
- Use hash routing (Angular `withHashLocation()`, React `HashRouter`), or make sure every router link is relative.
- Any dev proxy (`proxy.conf.json`, Vite `server.proxy`) must still forward `api` to the local backend.

**Backend rules** (node-backend only):

- `server.js` exports `createApp({ env, uiDir, contextPath })` and returns an Express app or a `(req, res, next)`
  handler.
  - Read settings from `env`, never `process.env`, inside `createApp`.
  - Never call `listen()` inside `createApp`. Keep a standalone runner in an
    `if (require.main === module) { … app.listen(PORT) }` block, which loads `.env` itself, so `node server.js` still
    works locally.
  - Serve the UI from `uiDir`:
    - `express.static(uiDir, { index: false })`;
    - send `index.html` for `/` and for the SPA fallback, with `<base href>` replaced by `${req.baseUrl}/` and
      `Cache-Control: no-cache`;
    - keep the fallback from catching `api/*`.
  - Optional: export `dispose()` to close DB pools and timers on reload.
- Keep `.env` in `.gitignore`. Commit a `.env.example` that lists every variable.

## Files to create or update

1. **`app.json`**, as above.
2. **`scripts/package.sh`** (bash, `set -euo pipefail`), which:
   - builds the UI;
   - assembles `build/<app-name>/` (`app.json`, `public/` from the UI build output, backend files, `package*.json`);
   - runs `npm ci --omit=dev` there (node-backend);
   - writes `DEPLOY_INFO.json`. Take the branch from `BRANCH_NAME` or `GIT_BRANCH`, else
     `git symbolic-ref --short -q HEAD`, else `unknown`. Take the commit from `git rev-parse --short HEAD`, else
     `unknown`. Build the JSON with `node -e`.
   - creates `build/<app-name>.tar.gz` and prints its size.
3. **`Jenkinsfile`**: copy the structure of zoom-ds-preview's exactly.
   - **Top of the file:** a `properties([parameters([...])])` block with:
     - `BRANCH`: an Active Choices `ChoiceParameter` whose Groovy script lists
       `https://api.github.com/repos/suryabi/<repo-name>/branches`. It authenticates with the Jenkins credential
       **`Git_PAT`** (StandardUsernamePasswordCredentials), pages through 100 per page, and preselects
       main/develop/master with `:selected`. Use `sandbox: false` and a fallback script.
     - `ENVIRONMENT`: an Active Choices parameter that reads the managed file **`ec2-servers`** via
       `GlobalConfigFiles.get().getById('ec2-servers')`. Show the keys of `servers`, filtered by
       `jobs[<job name>]` when present. Copy the script **verbatim** from zoom-ds-preview so the existing script
       approval applies.
     - `HOST_HOME` (`/opt/app-host`), `APP_USER` (`deploy`), `RUN_TESTS`, `DEPLOY` (true), `UPDATE_ENV` (true) and
       `SKIP_BUILD` (false).
   - **Before `pipeline {}`:** if BRANCH or ENVIRONMENT is empty or starts with `ERROR`, set `NOT_BUILT`, echo
     "Use Build with Parameters" and `return`.
   - **`pipeline`:**
     - `agent { label 'linux' }`;
     - options: timestamps, disableConcurrentBuilds, buildDiscarder(10), timeout(30 min);
     - environment: `NODE_VERSION` (`24.15.0`, or whatever the framework needs), `CI=true`, `CONTEXT`,
       `ARTIFACT_FILE`, and
       `SSH_OPTS='-o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 -o BatchMode=yes'`.
   - **Stages**, all skipped when SKIP_BUILD unless noted:
     1. **Initialize:** `EC2_CONFIG = getEc2Config(params.ENVIRONMENT)` reads `ec2-servers` with
        `configFileProvider` + `readJSON(returnPojo: true)`. It gives `{host, user, identityFile}`.
     2. **Checkout:** `deleteDir()`, then
        `git branch: params.BRANCH.replaceFirst('^origin/',''), credentialsId: 'Git_PAT', url: 'https://github.com/suryabi/<repo-name>.git'`.
        Set `currentBuild.displayName` to `#N branch @sha → ENVIRONMENT`.
     3. **Install, Test, Build, Package:** each `sh` is a `'''#!/bin/bash` script that starts with
        `export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use "$NODE_VERSION" || nvm install "$NODE_VERSION"`.
        Run `bash scripts/package.sh` with `BRANCH_NAME=$BRANCH`, then archive the tar.gz.
     4. **Test SSH Connection:** runs when deploying or updating env.
        `ssh -i identityFile user@host` then `test -x $HOST_HOME/bin/deploy-app.sh`.
     5. **Update env file:** runs when UPDATE_ENV, even with SKIP_BUILD. Steps:
        - call `writeAppEnv(params.ENVIRONMENT, CONTEXT, '.app.env')`;
        - scp the file to `/home/<user>/.app-env.tmp`;
        - over ssh: `sudo install -o deploy -g deploy -m 600 … $HOST_HOME/config/<context>.env`, then strip `\r`;
        - when not deploying in the same run, reload via
          `sudo -u deploy bash -c '. $HOST_HOME/.env; curl -X POST -H "x-admin-token: $ADMIN_TOKEN" http://127.0.0.1:${PORT:-9001}/_host/reload/<context>'`;
        - `trap` removes the local `.app.env`; print only variable names, never values.
     6. **Upload to EC2:** scp the tar.gz to `/home/<user>/`.
     7. **Deploy to app-host:** over ssh,
        `sudo install -o deploy -m 640 <tar> /tmp/<ctx>-<build>.tar.gz && sudo -u deploy $HOST_HOME/bin/deploy-app.sh <ctx> /tmp/… && sudo rm -f /tmp/…`.
     8. **Smoke test:** over ssh, curl `http://127.0.0.1:9001/<ctx>/` until it returns 200 (5 tries, 2 s apart), plus
        one API or health URL for node-backend apps. Fail if not 200.
   - **post:** success echoes the URL; failure echoes
     `sudo -u deploy $HOST_HOME/bin/deploy-app.sh --rollback <ctx>`.
   - **Helpers after the pipeline:** `getEc2Config(name)` (as in zoom-ds-preview) and `writeAppEnv(environment, app, outFile)`:
     - reads the managed **Custom file `tool-config`** (properties format) with `readProperties`;
     - collects `VAR` (all apps) < `<app>.VAR` < `<environment>.<app>.VAR`;
     - fails if there are no `<app>.*` keys;
     - validates names against `[A-Za-z_][A-Za-z0-9_]*` and rejects values containing newlines;
     - writes `KEY=value` lines with `writeFile`;
     - echoes the variable names only.
4. **`CONTEXT.md`**: what the tool does, architecture, endpoints, external systems, configuration variables (names
   only), and the build/deploy flow (Jenkins job `Build_Deploy_<App-Name>`, `tool-config` keys, `ec2-servers`
   environment, URL `http://<server>:9001/<app-name>/`).
5. **`AGENTS.md`**: hard rules (relative URLs, `createApp`/`env` contract, secrets only in `tool-config`, no
   `listen()` in `createApp`), layout, commands, and a before-committing checklist.
6. **README**: add a "Deploy" section that links to CONTEXT.md.
7. **`.gitignore`**: `node_modules/`, `.env`, `dist/`, `build/`, `.angular/`, `Claude outputs/`.

## Jenkins/Groovy pitfalls (these broke zoom-ds-preview's first runs)

- No apostrophes inside single-quoted Groovy strings, for example in parameter descriptions ("app's" ends the
  string).
- Don't name helper methods `run`, `bash` or anything else a plugin already defines as a step. Prefer calling `sh`
  directly.
- In `'''…'''` shell blocks, Groovy still processes backslashes. Write `\\n`, `\\r`, `\\"` and `\\$` when the shell
  must see `\n`, `\r`, `\"` and `\$`. In `"""…"""` blocks, escape every `$` meant for the shell.
- Put remote multi-line scripts in `ssh … bash -s -- args <<'REMOTE' … REMOTE`, with the terminator at column 0,
  instead of nesting quotes.
- The first run after changing parameters ends as NOT_BUILT. Then use **Build with Parameters**, not *Rebuild*,
  which reuses the old empty values.
- Never hard-code hosts, keys or secrets in the repo. Hosts come from `ec2-servers`; variables come from
  `tool-config`.

## Verify before finishing

- Local: `npm test`, the build, `bash scripts/package.sh`. Then `tar -tzf build/<app-name>.tar.gz | head` must show
  `<app-name>/app.json` and `<app-name>/public/index.html`.
- If app-host is available locally, deploy with `HOST_HOME=… deploy-app.sh <app-name> build/<app-name>.tar.gz` and
  open `http://localhost:<port>/<app-name>/`. Check that the page loads, API calls go to `/<app-name>/api/…`, deep
  links work after a refresh, and `/<app-name>` redirects to `/<app-name>/`.
- `node server.js` (or the dev server) still works standalone at `/`.
- Summarise what changed and list the `tool-config` lines to add (names with placeholder values) and the
  `ec2-servers` `jobs` entry for `Build_Deploy_<App-Name>`.
