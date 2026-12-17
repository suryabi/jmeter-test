// Build_Deploy_BIQ_Data_Population
// 1. Checks out suryabi/biq-internal-tools (branch picked from a live GitHub list, credential Git_PAT)
// 2. Installs, tests and builds the Angular UI (ui/) + Node backend (server.js), packages build/biq-data-population.tar.gz
// 3. Writes this app's variables from the shared managed file "tool-config" to /opt/app-host/config/biq-data-population.env
// 4. Deploys to the selected ENVIRONMENT (from the managed file "ec2-servers") into app-host as /biq-data-population/
//      SSH as the ec2-servers user → copy the tar.gz → sudo -u deploy deploy-app.sh (atomic swap + reload)
//      → http://<server>:9001/biq-data-population/
// The target instance needs Java 11+ and Apache JMeter 5.4+ (JMETER_HOME in tool-config); see CONTEXT.md.
// ec2-servers entry needed (Manage Jenkins -> Managed files -> ec2-servers):
//      "<environment>": { "host": "<private ip>", "user": "ec2-user", "identityFile": "<path to key>" }
//   and, to limit this job's list:  "jobs": { "Build_Deploy_BIQ_Data_Population": ["<environment>"] }
properties([
    parameters([
        [$class: 'ChoiceParameter',
         name: 'BRANCH',
         description: 'Branch (suryabi/biq-internal-tools)',
         choiceType: 'PT_SINGLE_SELECT',
         filterable: true,
         filterLength: 1,
         randomName: 'choice-parameter-bdp_branch',
         script: [$class: 'GroovyScript',
                  fallbackScript: [classpath: [], sandbox: false, script: "return ['ERROR: could not list branches']"],
                  script: [classpath: [], sandbox: false, script: '''import com.cloudbees.plugins.credentials.CredentialsProvider
import com.cloudbees.plugins.credentials.common.StandardUsernamePasswordCredentials
import hudson.security.ACL
import jenkins.model.Jenkins
def REPO = 'suryabi/biq-internal-tools'
def CRED = 'Git_PAT'
def c = CredentialsProvider.lookupCredentialsInItemGroup(StandardUsernamePasswordCredentials, Jenkins.get(), ACL.SYSTEM2, []).find { it.id == CRED }
if (!c) { return ['ERROR: credential ' + CRED + ' not found'] }
def auth = 'Basic ' + (c.username + ':' + c.password.plainText).bytes.encodeBase64().toString()
def names = []
for (int page = 1; page <= 10; page++) {
    def conn = new URL('https://api.github.com/repos/' + REPO + '/branches?per_page=100&page=' + page).openConnection()
    conn.setRequestProperty('Authorization', auth)
    conn.setRequestProperty('Accept', 'application/vnd.github+json')
    conn.setConnectTimeout(10000)
    conn.setReadTimeout(20000)
    if (conn.responseCode != 200) { return ['ERROR: GitHub returned ' + conn.responseCode + ' for ' + REPO] }
    def batch = new groovy.json.JsonSlurper().parse(conn.inputStream).collect { it.name.toString() }
    names.addAll(batch)
    if (batch.size() < 100) { break }
}
names = names.sort()
def preferred = ['biq-data-population', 'biq-data-populate', 'main', 'develop', 'master'].find { names.contains(it) }
if (preferred) { names.remove(preferred); names.add(0, preferred + ':selected') }
return names''']]],
        [$class: 'ChoiceParameter',
         name: 'ENVIRONMENT',
         description: 'Target environment (list maintained in Manage Jenkins -> Managed files -> ec2-servers)',
         choiceType: 'PT_SINGLE_SELECT',
         filterable: false,
         filterLength: 1,
         randomName: 'choice-parameter-ec2-servers',
         script: [$class: 'GroovyScript',
                  fallbackScript: [classpath: [], sandbox: false, script: "return ['ERROR: could not read ec2-servers']"],
                  script: [classpath: [], sandbox: false, script: '''import org.jenkinsci.plugins.configfiles.GlobalConfigFiles
def f = GlobalConfigFiles.get().getById('ec2-servers')
if (f == null) { return ['ERROR: managed file ec2-servers not found'] }
def cfg = new groovy.json.JsonSlurper().parseText(f.content)
def servers = cfg.servers ?: cfg
def job = binding.hasVariable('jenkinsProject') ? jenkinsProject.name : null
def list = (job && cfg.jobs && cfg.jobs[job]) ? cfg.jobs[job] : servers.keySet()
return list.findAll { servers.containsKey(it) }.collect { it.toString() }''']]],
        string(name: 'HOST_HOME', defaultValue: '/opt/app-host', description: 'app-host folder on the instance'),
        string(name: 'APP_USER', defaultValue: 'deploy', description: 'User that owns app-host on the instance'),
        booleanParam(name: 'RUN_TESTS', defaultValue: true, description: 'Run the UI unit tests (Vitest, no browser needed)'),
        booleanParam(name: 'DEPLOY', defaultValue: true, description: 'Deploy to ENVIRONMENT after building'),
        booleanParam(name: 'UPDATE_ENV', defaultValue: true, description: 'Write the app variables from the managed file "tool-config" to /opt/app-host/config/biq-data-population.env on ENVIRONMENT'),
        booleanParam(name: 'SKIP_BUILD', defaultValue: false, description: 'Only update the env file (and reload the app); no build or deploy')
    ])
])

if (!params.BRANCH || params.BRANCH.startsWith('ERROR') || !params.ENVIRONMENT || params.ENVIRONMENT.startsWith('ERROR')) {
    currentBuild.result = 'NOT_BUILT'
    echo 'BRANCH / ENVIRONMENT not selected (parameters were just refreshed, or GitHub / ec2-servers could not be read). Use "Build with Parameters".'
    return
}

pipeline {
    agent { label 'linux' }

    options {
        timestamps()
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '10'))
        timeout(time: 30, unit: 'MINUTES')
    }

    environment {
        NODE_VERSION     = '24.15.0'          // ui/package.json engines: ^22.22.3 || ^24.15.0 || >=26
        NODE_OPTIONS     = '--max-old-space-size=4096'
        CI               = 'true'
        NG_CLI_ANALYTICS = 'false'
        SSH_OPTS         = '-o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 -o BatchMode=yes'
        CONTEXT          = 'biq-data-population'
        ARTIFACT_FILE    = 'biq-data-population.tar.gz'
    }

    stages {
        stage('Initialize') {
            steps {
                script {
                    EC2_CONFIG = getEc2Config(params.ENVIRONMENT)
                    echo "Target: ${params.ENVIRONMENT} → ${EC2_CONFIG.user}@${EC2_CONFIG.host}"
                }
            }
        }

        stage('Checkout') {
            when { expression { !params.SKIP_BUILD } }
            steps {
                deleteDir()
                git branch: params.BRANCH.replaceFirst('^origin/', ''),
                    credentialsId: 'Git_PAT',
                    url: 'https://github.com/suryabi/biq-internal-tools.git'
                script {
                    env.GIT_SHORT = sh(script: 'git rev-parse --short HEAD', returnStdout: true).trim()
                    currentBuild.displayName = "#${env.BUILD_NUMBER} ${params.BRANCH} @${env.GIT_SHORT} → ${params.ENVIRONMENT}"
                }
            }
        }

        stage('Install') {
            when { expression { !params.SKIP_BUILD } }
            steps {
                sh '''#!/bin/bash
                    export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"
                    nvm use "$NODE_VERSION" || nvm install "$NODE_VERSION" || exit 1
                    set -ex
                    node -v; npm -v
                    npm ci --no-audit --no-fund
                    # ui/package-lock.json comes from the first npm install; commit it so later builds use npm ci
                    if [ -f ui/package-lock.json ]; then npm --prefix ui ci --no-audit --no-fund; else npm --prefix ui install --no-audit --no-fund; fi
                '''
            }
        }

        stage('Test') {
            when { expression { params.RUN_TESTS && !params.SKIP_BUILD } }
            steps {
                sh '''#!/bin/bash
                    export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use "$NODE_VERSION" >/dev/null || exit 1
                    set -ex
                    npm --prefix ui test
                '''
            }
        }

        stage('Build UI') {
            when { expression { !params.SKIP_BUILD } }
            steps {
                sh '''#!/bin/bash
                    export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use "$NODE_VERSION" >/dev/null || exit 1
                    set -ex
                    npm --prefix ui run build
                    test -f ui/dist/biq-data-population-ui/browser/index.html
                '''
            }
        }

        stage('Package') {
            when { expression { !params.SKIP_BUILD } }
            steps {
                sh '''#!/bin/bash
                    export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh"; nvm use "$NODE_VERSION" >/dev/null || exit 1
                    set -ex
                    export BRANCH_NAME="$BRANCH"
                    SKIP_UI_BUILD=1 bash scripts/package.sh
                    tar -tzf "build/$ARTIFACT_FILE" | head -20
                '''
                archiveArtifacts artifacts: "build/${ARTIFACT_FILE}", fingerprint: true
            }
        }

        stage('Test SSH Connection') {
            when { expression { (params.DEPLOY && !params.SKIP_BUILD) || params.UPDATE_ENV } }
            steps {
                sh "ssh ${SSH_OPTS} -i ${EC2_CONFIG.identityFile} ${EC2_CONFIG.user}@${EC2_CONFIG.host} " +
                   "'echo Connected to \$(hostname); test -x ${params.HOST_HOME}/bin/deploy-app.sh || { echo \"app-host not installed at ${params.HOST_HOME}\"; exit 1; }'"
            }
        }

        stage('Upload to EC2') {
            when { expression { params.DEPLOY && !params.SKIP_BUILD } }
            steps {
                sh """
                scp ${SSH_OPTS} -i ${EC2_CONFIG.identityFile} build/${ARTIFACT_FILE} \
                ${EC2_CONFIG.user}@${EC2_CONFIG.host}:/home/${EC2_CONFIG.user}/${ARTIFACT_FILE}
                """
            }
        }

        stage('Update env file') {
            when { expression { params.UPDATE_ENV } }
            steps {
                // Shared managed file "tool-config" (properties) -> this app's .env: VAR < <app>.VAR < <environment>.<app>.VAR
                script { writeAppEnv(params.ENVIRONMENT, env.CONTEXT, '.app.env') }
                withEnv(["ENV_FILE=${env.WORKSPACE}/.app.env"]) {
                    withEnv(["EC2_HOST=${EC2_CONFIG.host}", "EC2_USER=${EC2_CONFIG.user}", "EC2_KEY=${EC2_CONFIG.identityFile}",
                             "RELOAD=${(params.DEPLOY && !params.SKIP_BUILD) ? 'no' : 'yes'}"]) {
                        sh '''#!/bin/bash
                            set -euo pipefail
                            trap 'rm -f "$ENV_FILE"' EXIT
                            echo "Keys from tool-config: $(grep -oE '^[A-Za-z_][A-Za-z0-9_]*' "$ENV_FILE" | tr '\\n' ' ')"
                            scp $SSH_OPTS -i "$EC2_KEY" "$ENV_FILE" "$EC2_USER@$EC2_HOST:/home/$EC2_USER/.bdp-env.tmp"
                            ssh $SSH_OPTS -i "$EC2_KEY" "$EC2_USER@$EC2_HOST" bash -s -- "$EC2_USER" "$APP_USER" "$HOST_HOME" "$CONTEXT" "$RELOAD" <<'REMOTE'
set -euo pipefail
U=$1; APP=$2; HH=$3; CTX=$4; RELOAD=$5
sudo install -o "$APP" -g "$APP" -m 600 "/home/$U/.bdp-env.tmp" "$HH/config/$CTX.env"
rm -f "/home/$U/.bdp-env.tmp"
sudo sed -i 's/\\r$//' "$HH/config/$CTX.env"
echo "Updated $HH/config/$CTX.env"
if [ "$RELOAD" = yes ]; then
  echo "Reloading /$CTX/"
  sudo -u "$APP" bash -c ". '$HH/.env'; curl -fsS -X POST -H \\"x-admin-token: \\$ADMIN_TOKEN\\" http://127.0.0.1:\\${PORT:-9001}/_host/reload/$CTX"; echo
fi
REMOTE
                        '''
                    }
                }
            }
        }

        stage('Deploy to app-host') {
            when { expression { params.DEPLOY && !params.SKIP_BUILD } }
            steps {
                // Hand the file to the app-host user, swap the folder and hot-reload /biq-data-population/ only
                sh """
                ssh ${SSH_OPTS} -i ${EC2_CONFIG.identityFile} ${EC2_CONFIG.user}@${EC2_CONFIG.host} \
                "set -e; \
                 T=/tmp/${CONTEXT}-${BUILD_NUMBER}.tar.gz; \
                 sudo install -o ${params.APP_USER} -m 640 /home/${EC2_CONFIG.user}/${ARTIFACT_FILE} \\\$T; \
                 rm -f /home/${EC2_CONFIG.user}/${ARTIFACT_FILE}; \
                 sudo -u ${params.APP_USER} ${params.HOST_HOME}/bin/deploy-app.sh ${CONTEXT} \\\$T; \
                 sudo rm -f \\\$T"
                """
            }
        }

        stage('Smoke test') {
            when { expression { (params.DEPLOY && !params.SKIP_BUILD) || params.UPDATE_ENV } }
            steps {
                sh """
                ssh ${SSH_OPTS} -i ${EC2_CONFIG.identityFile} ${EC2_CONFIG.user}@${EC2_CONFIG.host} \
                "for i in 1 2 3 4 5; do c=\\\$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:9001/${CONTEXT}/); [ \\\"\\\$c\\\" = 200 ] && break; sleep 2; done; \
                 echo GET /${CONTEXT}/ = \\\$c; curl -fsS http://127.0.0.1:9001/${CONTEXT}/api/health; echo; [ \\\"\\\$c\\\" = 200 ]"
                """
            }
        }
    }

    post {
        always  { echo "Pipeline execution completed." }
        success { echo "✅ ${params.SKIP_BUILD ? 'Env updated' : 'Deployed ' + params.BRANCH + ' @' + env.GIT_SHORT} → ${params.ENVIRONMENT} /${env.CONTEXT}/" }
        failure { echo "❌ Failed. To roll back on the host: sudo -u ${params.APP_USER} ${params.HOST_HOME}/bin/deploy-app.sh --rollback ${env.CONTEXT}" }
    }
}

// Deploy targets live in ONE place: Manage Jenkins -> Managed files -> "ec2-servers"
def getEc2Config(String name) {
    def cfg
    configFileProvider([configFile(fileId: 'ec2-servers', variable: 'EC2_SERVERS_FILE')]) {
        cfg = readJSON(file: env.EC2_SERVERS_FILE, returnPojo: true)
    }
    def servers = cfg.servers ?: cfg
    if (!servers.containsKey(name)) {
        error("Unknown environment: ${name}. Known: ${servers.keySet()}")
    }
    // The ENVIRONMENT drop-down may list every server; only the ones in ec2-servers "jobs" for this job are allowed.
    def allowed = cfg.jobs ? cfg.jobs[env.JOB_NAME] : null
    if (allowed && !allowed.contains(name)) {
        error("Environment ${name} is not allowed for ${env.JOB_NAME}. Allowed (ec2-servers jobs): ${allowed}")
    }
    return servers[name]
}

// Shared app settings live in ONE place: Manage Jenkins -> Managed files -> "tool-config" (Custom file, properties format)
//
//   # every app
//   TZ=Asia/Kolkata
//
//   # <app>.<VARIABLE>
//   biq-data-population.JMETER_HOME=/opt/jmeter/apache-jmeter-5.6.3
//   biq-data-population.RUNS_DIR=/opt/app-host/data/biq-data-population/runs
//   biq-data-population.SCHEDULES_DIR=/opt/app-host/data/biq-data-population/schedules
//
//   # <environment>.<app>.<VARIABLE>  (optional, environment = key in ec2-servers)
//   <environment>.biq-data-population.BIQ_AUTHORIZATION=Bearer xxxx
//
// Later levels override earlier ones: VARIABLE < app.VARIABLE < environment.app.VARIABLE
def writeAppEnv(String environment, String app, String outFile) {
    def props
    configFileProvider([configFile(fileId: 'tool-config', variable: 'TOOL_CONFIG_FILE')]) {
        props = readProperties(file: env.TOOL_CONFIG_FILE)
    }
    def common = [:], appVars = [:], envVars = [:]
    for (Object k in props.keySet()) {
        def parts = k.toString().trim().split('\\.')
        def val = props[k] == null ? '' : props[k].toString().trim()
        if (parts.length == 1) { common[parts[0]] = val }
        else if (parts.length == 2 && parts[0] == app) { appVars[parts[1]] = val }
        else if (parts.length == 3 && parts[0] == environment && parts[1] == app) { envVars[parts[2]] = val }
    }
    if (appVars.isEmpty()) { error("tool-config has no '${app}.*' entries (Manage Jenkins -> Managed files -> tool-config)") }
    def vars = [:]
    vars.putAll(common); vars.putAll(appVars); vars.putAll(envVars)

    def lines = []
    for (Object k in vars.keySet()) {
        def key = k.toString()
        if (!(key ==~ /[A-Za-z_][A-Za-z0-9_]*/)) { error("tool-config: invalid variable name '${key}' for ${app}") }
        def val = vars[k].toString()
        if (val.contains('\n')) { error("tool-config: ${key} for ${app} contains a newline") }
        lines << "${key}=${val}"
    }
    writeFile file: outFile, text: lines.join('\n') + '\n'
    echo "tool-config → ${app}@${environment}: ${vars.size()} variables (${vars.keySet().join(', ')})"
}
