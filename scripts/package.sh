#!/usr/bin/env bash
# Build a deployable app-host artifact:  build/biq-data-population.tar.gz
#
#   biq-data-population/
#     app.json            context + entry points for app-host
#     server.js           backend (exports createApp)  jmx-parameters.js  log-insights.js  scheduler.js
#     scripts/            runtime helpers (validate, load-env, install-jmeter-plugins, sample-detail listener)
#     plans/              bundled JMeter plans (*.jmx + insight configs)
#     vendor/             jpgc-json plugin jars, copied into JMETER_HOME on startup
#     package.json  package-lock.json  node_modules/   (production deps only)
#     public/             Angular build (ui/dist/biq-data-population-ui/browser)
#     DEPLOY_INFO.json    build number, commit, branch, time
#
# Usage: bash scripts/package.sh   (builds the UI first unless SKIP_UI_BUILD=1)
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="$(node -p "require('./app.json').context")"
UI="ui/dist/biq-data-population-ui/browser"
OUT="build/$NAME"

if [ "${SKIP_UI_BUILD:-0}" != "1" ]; then
  [ -d ui/node_modules ] || npm --prefix ui ci --no-audit --no-fund
  npm --prefix ui run build
fi
[ -f "$UI/index.html" ] || { echo "UI not built: run npm --prefix ui run build"; exit 1; }

rm -rf build && mkdir -p "$OUT/scripts"
cp app.json server.js jmx-parameters.js log-insights.js scheduler.js package.json package-lock.json "$OUT/"
cp scripts/load-env.js scripts/validate.js scripts/install-jmeter-plugins.js scripts/jmeter-sample-detail-listener.groovy "$OUT/scripts/"
cp -r plans vendor "$OUT/"
find "$OUT/plans" -name .DS_Store -delete
cp -r "$UI" "$OUT/public"
( cd "$OUT" && npm ci --omit=dev --no-audit --no-fund --silent )

COMMIT="$(git rev-parse --short HEAD 2>/dev/null)" || COMMIT=unknown
BRANCH="${BRANCH_NAME:-${GIT_BRANCH:-}}"
[ -n "$BRANCH" ] || BRANCH="$(git symbolic-ref --short -q HEAD 2>/dev/null)" || BRANCH=unknown
APP="$NAME" BUILD="${BUILD_NUMBER:-local}" COMMIT="$COMMIT" BRANCH="$BRANCH" node -e '
  const e = process.env;
  process.stdout.write(JSON.stringify({ app: e.APP, build: e.BUILD, commit: e.COMMIT, branch: e.BRANCH,
    builtAt: new Date().toISOString() }, null, 2) + "\n");' > "$OUT/DEPLOY_INFO.json"

tar -czf "build/$NAME.tar.gz" -C build "$NAME"
echo "Artifact: build/$NAME.tar.gz ($(du -h "build/$NAME.tar.gz" | cut -f1))"
