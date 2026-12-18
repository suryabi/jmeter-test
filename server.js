const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { randomUUID } = require("crypto");
const { loadEnvFile } = require("./scripts/load-env");

const {
  parseJmxParameters,
  applyParameterOverrides,
  patchPlanForSampleDetailsListener,
  fetchApiFieldOptions,
  parseInsightFields,
  readInsightFieldsConfig,
  writeInsightFieldsConfig,
  setRuntimeEnv: configureJmxParametersEnv
} = require("./jmx-parameters");
const { parseLogInsights, normalizeInsightRules } = require("./log-insights");
const {
  resolveJmeterBin,
  resolveJmeterHome,
  resolveJavaHomeForJmeter,
  javaExecutableForHome,
  hasJsonPlugins,
  planRequiresJsonPlugins,
  setRuntimeEnv: configureValidateEnv
} = require("./scripts/validate");
const { installJmeterPlugins } = require("./scripts/install-jmeter-plugins");
const { startScheduler, isValidCronExpression, computeNextRunAt } = require("./scheduler");

/**
 * Builds the request handler. Works two ways:
 *  - standalone: `node server.js` (bottom of this file) serves it at "/" on PORT;
 *  - inside app-host: the host requires this module and mounts createApp(...) under "/<context>",
 *    passing that app's own env (from /opt/app-host/config/<context>.env) and the folder holding the built UI.
 * API routes live under api/ (legacy un-prefixed paths still work). The UI uses relative URLs and hash routing,
 * so the same build works at any context path.
 */
function createApp(options = {}) {
  const env = options.env || process.env;
  configureJmxParametersEnv(env);
  configureValidateEnv(env);
  const JMETER_BIN = env.JMETER_BIN || "jmeter";
  const PLANS_DIR = env.PLANS_DIR || path.join(__dirname, "plans");
  // Legacy single-plan fallback for JMETER_TEST_PLAN env var.
  const LEGACY_PLAN_PATH = env.JMETER_TEST_PLAN || null;
  const RUNS_DIR = path.resolve(__dirname, env.RUNS_DIR || "runs");
  const SCHEDULES_DIR = env.SCHEDULES_DIR || path.join(__dirname, "schedules");
  const ALLOW_CONCURRENT_RUNS = env.ALLOW_CONCURRENT_RUNS === "true";
  const DEFAULT_LOG_TAIL_LINES = Number(env.DEFAULT_LOG_TAIL_LINES || 100);
  const MAX_LOG_CHUNK_BYTES = Number(env.MAX_LOG_CHUNK_BYTES || 256 * 1024);
  const SSE_POLL_MS = Number(env.SSE_POLL_MS || 500);

  // Ensure runtime directories exist.
  if (!fs.existsSync(RUNS_DIR)) {
    fs.mkdirSync(RUNS_DIR, { recursive: true });
  }
  if (!fs.existsSync(PLANS_DIR)) {
    fs.mkdirSync(PLANS_DIR, { recursive: true });
  }
  if (!fs.existsSync(SCHEDULES_DIR)) {
    fs.mkdirSync(SCHEDULES_DIR, { recursive: true });
  }

  // ----------------------------
  // Plans helpers
  // ----------------------------

  const MAX_PLAN_UPLOAD_BYTES = 25 * 1024 * 1024;

  function listPlans() {
    if (!fs.existsSync(PLANS_DIR)) return [];
    return fs
      .readdirSync(PLANS_DIR)
      .filter((f) => f.toLowerCase().endsWith(".jmx"))
      .sort();
  }

  function getPlanMeta(file) {
    const planPath = path.join(PLANS_DIR, file);
    const stat = fs.statSync(planPath);
    return {
      file,
      name: file.replace(/\.jmx$/i, ""),
      sizeBytes: stat.size,
      updatedAt: stat.mtime.toISOString()
    };
  }

  function listPlanDetails() {
    return listPlans().map((file) => getPlanMeta(file));
  }

  function sanitizePlanFilename(name) {
    const base = path.basename(String(name || "").trim());
    if (!base || base === "." || base === "..") {
      throw new Error("Invalid plan filename.");
    }
    if (base.includes("/") || base.includes("\\")) {
      throw new Error("Invalid plan filename.");
    }
    return base.toLowerCase().endsWith(".jmx") ? base : `${base}.jmx`;
  }

  function planIsInUse(planFile) {
    return Array.from(runs.values()).some(
      (run) => run.status === "running" && run.planFile === planFile
    );
  }

  function resolvePlanPath(planFile) {
    // If a legacy env override is set and no planFile is specified, honour it.
    if (!planFile && LEGACY_PLAN_PATH) return LEGACY_PLAN_PATH;

    const file = planFile || (listPlans()[0] ?? null);
    if (!file) throw new Error("No JMX plans found in the plans/ directory.");

    // Reject path traversal.
    if (file.includes("/") || file.includes("\\")) {
      throw new Error("Invalid plan name.");
    }

    const resolved = path.join(PLANS_DIR, file);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Plan not found: ${file}`);
    }
    return resolved;
  }

  const RUN_META_FILE = "run.meta.json";
  const RUN_DIR_UUID_RE =
    /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:__(.+))?$/i;

  // In-memory run index. Hydrated from disk on-demand.
  const runs = new Map();

  // Set once the scheduler starts listening (server.listen callback).
  let scheduler = null;

  // ----------------------------
  // Run directory + metadata helpers
  // ----------------------------

  function slugifyLabel(label) {
    if (!label || !String(label).trim()) return "";
    return String(label)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
  }

  function runDirNameFor(id, label) {
    const slug = slugifyLabel(label);
    return slug ? `${id}__${slug}` : id;
  }

  function parseRunDirName(dirName) {
    const match = dirName.match(RUN_DIR_UUID_RE);
    if (!match) {
      return { id: dirName, slug: "", label: "" };
    }
    const slug = match[2] || "";
    return {
      id: match[1],
      slug,
      label: slug ? labelFromSlug(slug) : ""
    };
  }

  function labelFromSlug(slug) {
    return slug
      .split("-")
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");
  }

  function findRunDir(id) {
    const exact = path.join(RUNS_DIR, id);
    if (fs.existsSync(exact) && fs.statSync(exact).isDirectory()) {
      return exact;
    }

    const prefix = `${id}__`;
    if (!fs.existsSync(RUNS_DIR)) return null;

    for (const name of fs.readdirSync(RUNS_DIR)) {
      if (!name.startsWith(prefix)) continue;
      const full = path.join(RUNS_DIR, name);
      if (fs.statSync(full).isDirectory()) return full;
    }

    return null;
  }

  function readRunMeta(runDir) {
    const metaPath = path.join(runDir, RUN_META_FILE);
    if (!fs.existsSync(metaPath)) return null;
    try {
      return JSON.parse(fs.readFileSync(metaPath, "utf-8"));
    } catch {
      return null;
    }
  }

  function writeRunMeta(runDir, meta) {
    fs.writeFileSync(
      path.join(runDir, RUN_META_FILE),
      JSON.stringify(meta, null, 2),
      "utf-8"
    );
  }

  // ----------------------------
  // HTTP helpers
  // ----------------------------

  function setCors(res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }

  function sendJson(res, statusCode, body) {
    setCors(res);
    res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(body, null, 2));
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let data = "";
      req.on("data", (chunk) => {
        data += chunk;
        if (data.length > 1024 * 1024) {
          reject(new Error("Request body too large"));
        }
      });
      req.on("end", () => resolve(data));
      req.on("error", reject);
    });
  }

  function readBodyBuffer(req, maxBytes = MAX_PLAN_UPLOAD_BYTES) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on("data", (chunk) => {
        size += chunk.length;
        if (size > maxBytes) {
          reject(new Error("Request body too large"));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => resolve(Buffer.concat(chunks)));
      req.on("error", reject);
    });
  }

  function sendPlanDownload(res, planPath, fileName) {
    setCors(res);
    res.writeHead(200, {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName}"`
    });
    res.end(fs.readFileSync(planPath));
  }

  async function handlePlanUpload(req, url, res) {
    let fileName;
    try {
      fileName = sanitizePlanFilename(url.searchParams.get("filename") || "");
    } catch (err) {
      return sendJson(res, 400, { error: err.message || "Invalid plan filename" });
    }

    let buffer;
    try {
      buffer = await readBodyBuffer(req);
    } catch (err) {
      return sendJson(res, 413, { error: err.message || "Upload too large" });
    }

    if (!buffer.length) {
      return sendJson(res, 400, { error: "Empty file" });
    }

    const dest = path.join(PLANS_DIR, fileName);
    const existed = fs.existsSync(dest);
    fs.writeFileSync(dest, buffer);

    return sendJson(res, existed ? 200 : 201, {
      plan: getPlanMeta(fileName),
      replaced: existed
    });
  }

  function handlePlanDelete(planFile, res) {
    let fileName;
    try {
      fileName = sanitizePlanFilename(planFile);
    } catch (err) {
      return sendJson(res, 400, { error: err.message || "Invalid plan filename" });
    }

    if (planIsInUse(fileName)) {
      return sendJson(res, 409, {
        error: `Plan "${fileName}" is used by a running test and cannot be deleted.`
      });
    }

    const planPath = path.join(PLANS_DIR, fileName);
    if (!fs.existsSync(planPath)) {
      return sendJson(res, 404, { error: `Plan not found: ${fileName}` });
    }

    fs.unlinkSync(planPath);
    return sendJson(res, 200, { deleted: true, file: fileName });
  }

  function handleGetPlanInsights(planFile, res) {
    let fileName;
    try {
      fileName = sanitizePlanFilename(planFile);
      const planPath = resolvePlanPath(fileName);
      const config = readInsightFieldsConfig(planPath);
      return sendJson(res, 200, config);
    } catch (err) {
      const status = err.message?.includes("not found") ? 404 : 400;
      return sendJson(res, status, { error: err.message || "Failed to load insight fields" });
    }
  }

  async function handlePutPlanInsights(req, planFile, res) {
    let fileName;
    try {
      fileName = sanitizePlanFilename(planFile);
    } catch (err) {
      return sendJson(res, 400, { error: err.message || "Invalid plan filename" });
    }

    if (planIsInUse(fileName)) {
      return sendJson(res, 409, {
        error: `Plan "${fileName}" is used by a running test and cannot be edited.`
      });
    }

    let body;
    try {
      const raw = await readBody(req);
      body = raw ? JSON.parse(raw) : {};
    } catch (err) {
      return sendJson(res, 400, { error: err.message || "Invalid JSON body" });
    }

    try {
      const planPath = resolvePlanPath(fileName);
      const config = writeInsightFieldsConfig(planPath, body.fields || []);
      return sendJson(res, 200, config);
    } catch (err) {
      const status = err.message?.includes("not found") ? 404 : 400;
      return sendJson(res, status, { error: err.message || "Failed to save insight fields" });
    }
  }

  // ----------------------------
  // File/log utilities
  // ----------------------------

  function fileSize(filePath) {
    try {
      return fs.statSync(filePath).size;
    } catch {
      return 0;
    }
  }

  function tailFromOffset(filePath, fromByte) {
    if (!fs.existsSync(filePath)) {
      return { chunk: "", nextOffset: fromByte, size: 0 };
    }
    const size = fileSize(filePath);
    const start = Math.min(Math.max(0, fromByte), size);
    if (start >= size) {
      return { chunk: "", nextOffset: size, size };
    }
    const toRead = Math.min(size - start, MAX_LOG_CHUNK_BYTES);
    const buffer = Buffer.alloc(toRead);
    const fd = fs.openSync(filePath, "r");
    try {
      fs.readSync(fd, buffer, 0, toRead, start);
    } finally {
      fs.closeSync(fd);
    }
    return { chunk: buffer.toString("utf-8"), nextOffset: start + toRead, size };
  }

  function lastLines(text, maxLines) {
    if (!text) return [];
    const lines = text.split(/\r?\n/);
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    return lines.slice(-maxLines);
  }

  function readCombinedLogTail(run, maxLines) {
    const runDir = path.dirname(run.logFile);
    const launcherLog = path.join(runDir, "launcher.log");
    const parts = [];
    if (fs.existsSync(launcherLog)) {
      parts.push(fs.readFileSync(launcherLog, "utf-8"));
    }
    if (fs.existsSync(run.logFile)) {
      parts.push(fs.readFileSync(run.logFile, "utf-8"));
    }
    return lastLines(parts.join("\n"), maxLines);
  }

  // ----------------------------
  // JTL parsing
  // ----------------------------

  function getContextNameFromRun(run) {
    const props = run?.props || {};
    const name = String(props.contextname || props.contextName || "").trim();
    return name || null;
  }

  /** Label/dummy HTTP samplers hit only /{contextName}/api with no resource path. */
  function isDummyLabelApiUrl(url, contextName) {
    if (!url || url === "null") return false;
    try {
      const pathname = new URL(url).pathname.replace(/\/+$/, "") || "/";
      if (contextName) {
        return pathname.toLowerCase() === `/${String(contextName).trim().toLowerCase()}/api`;
      }
      return /^\/[^/]+\/api$/i.test(pathname);
    } catch {
      return false;
    }
  }

  function sampleDetailKey(row) {
    return `${row.timeStamp ?? ""}|${row.label ?? ""}|${row.threadName ?? ""}|${row.elapsed ?? ""}|${row.url ?? row.apiUrl ?? ""}`;
  }

  function encodeSampleKey(rawKey) {
    return Buffer.from(String(rawKey || ""), "utf-8").toString("base64url");
  }

  function decodeSampleKey(encodedKey) {
    try {
      return Buffer.from(String(encodedKey || ""), "base64url").toString("utf-8");
    } catch {
      return "";
    }
  }

  function loadSampleDetailsMap(detailsFile, contextName = null) {
    const map = new Map();
    if (!detailsFile || !fs.existsSync(detailsFile)) return map;

    try {
      const raw = fs.readFileSync(detailsFile, "utf-8");
      for (const line of raw.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try {
          const entry = JSON.parse(line);
          const apiUrl = entry.url || "";
          if (isDummyLabelApiUrl(apiUrl, contextName)) continue;
          map.set(sampleDetailKey({ ...entry, apiUrl }), entry);
        } catch {
          // skip malformed lines (e.g. while the file is being written)
        }
      }
    } catch {
      return map;
    }

    return map;
  }

  function parseJtlSummary(jtlFile, contextName = null) {
    if (!fs.existsSync(jtlFile)) return null;
    try {
      const raw = fs.readFileSync(jtlFile, "utf-8");
      const lines = splitCsvRecords(raw);
      if (lines.length < 2) return { samples: 0, success: 0, failed: 0 };
      const header = splitCsvLine(lines[0]);
      const successIdx = header.indexOf("success");
      const urlIdx = header.indexOf("URL");
      let success = 0;
      let failed = 0;
      for (let i = 1; i < lines.length; i++) {
        const cols = splitCsvLine(lines[i]);
        const apiUrl = urlIdx >= 0 ? cols[urlIdx] || "" : "";
        if (isDummyLabelApiUrl(apiUrl, contextName)) continue;
        const ok = successIdx >= 0 && cols[successIdx]?.toLowerCase() === "true";
        if (ok) success++;
        else failed++;
      }
      return { samples: success + failed, success, failed };
    } catch {
      return null;
    }
  }

  // Splits JTL text into CSV records. A quoted field (e.g. a failure message) may contain
  // line breaks, so a plain split on newlines would turn its continuation into a bogus
  // "failed" row with no label.
  function splitCsvRecords(raw) {
    const records = [];
    let start = 0;
    let inQuotes = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (ch === "\n" && !inQuotes) {
        records.push(raw.slice(start, i).replace(/\r$/, ""));
        start = i + 1;
      }
    }
    // JMeter ends every record with a newline, so text after the last one is a row still being
    // written by a live run: leave it out until it is complete.
    return records.filter((r) => r.trim() !== "");
  }

  // Minimal CSV parser for JTL lines, including quoted values.
  function splitCsvLine(line) {
    const out = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
        continue;
      }
      if (ch === "," && !inQuotes) {
        out.push(cur);
        cur = "";
        continue;
      }
      cur += ch;
    }
    out.push(cur);
    return out;
  }

  // Returns filtered sample rows used by the Passed/Failed drill-down table.
  function parseJtlSamples(
    jtlFile,
    { status = "all", offset = 0, limit = 200, contextName = null, sampleDetailsFile = null } = {}
  ) {
    if (!fs.existsSync(jtlFile)) {
      return { total: 0, offset, limit, rows: [] };
    }

    const normalizedStatus =
      status === "passed" || status === "success"
        ? "passed"
        : status === "failed"
          ? "failed"
          : "all";
    const safeOffset = Math.max(0, Number(offset) || 0);
    const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 200));

    try {
      const raw = fs.readFileSync(jtlFile, "utf-8");
      const lines = splitCsvRecords(raw);
      if (lines.length < 2) {
        return { total: 0, offset: safeOffset, limit: safeLimit, rows: [] };
      }

      const header = splitCsvLine(lines[0]);
      const idx = {
        timeStamp: header.indexOf("timeStamp"),
        elapsed: header.indexOf("elapsed"),
        label: header.indexOf("label"),
        responseCode: header.indexOf("responseCode"),
        responseMessage: header.indexOf("responseMessage"),
        failureMessage: header.indexOf("failureMessage"),
        success: header.indexOf("success"),
        threadName: header.indexOf("threadName"),
        url: header.indexOf("URL"),
        samplerData: header.indexOf("samplerData")
      };

      const detailsMap = loadSampleDetailsMap(sampleDetailsFile, contextName);
      const filtered = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = splitCsvLine(lines[i]);
        const apiUrl = idx.url >= 0 ? cols[idx.url] || "" : "";
        if (isDummyLabelApiUrl(apiUrl, contextName)) continue;

        const ok = idx.success >= 0 && String(cols[idx.success] || "").toLowerCase() === "true";
        const rowStatus = ok ? "passed" : "failed";
        if (normalizedStatus !== "all" && rowStatus !== normalizedStatus) continue;

        const label = idx.label >= 0 ? cols[idx.label] || "" : "";
        const threadName = idx.threadName >= 0 ? cols[idx.threadName] || "" : "";
        const timeStamp = idx.timeStamp >= 0 ? Number(cols[idx.timeStamp]) || null : null;
        const elapsed = idx.elapsed >= 0 ? Number(cols[idx.elapsed]) || null : null;
        const detail = detailsMap.get(
          sampleDetailKey({ timeStamp, label, threadName, elapsed, apiUrl })
        );
        const requestFromJtl = idx.samplerData >= 0 ? cols[idx.samplerData] || "" : "";

        const rowKey = sampleDetailKey({ timeStamp, label, threadName, elapsed, apiUrl });
        filtered.push({
          status: rowStatus,
          timeStamp,
          elapsed,
          label,
          apiUrl,
          responseCode: idx.responseCode >= 0 ? cols[idx.responseCode] || "" : "",
          responseMessage: idx.responseMessage >= 0 ? cols[idx.responseMessage] || "" : "",
          failureMessage: idx.failureMessage >= 0 ? cols[idx.failureMessage] || "" : "",
          threadName,
          sampleKey: encodeSampleKey(rowKey),
          hasPayload: Boolean(detail?.request || detail?.response || requestFromJtl)
        });
      }

      return {
        total: filtered.length,
        offset: safeOffset,
        limit: safeLimit,
        rows: filtered.slice(safeOffset, safeOffset + safeLimit)
      };
    } catch {
      return { total: 0, offset: safeOffset, limit: safeLimit, rows: [] };
    }
  }

  function getSamplePayload(run, encodedSampleKey) {
    const key = decodeSampleKey(encodedSampleKey);
    if (!key) return null;

    const contextName = getContextNameFromRun(run);
    const detailsFile = path.join(path.dirname(run.jtlFile), "sample-details.jsonl");
    const detailsMap = loadSampleDetailsMap(detailsFile, contextName);
    const detail = detailsMap.get(key);
    if (detail) {
      return {
        sampleKey: encodedSampleKey,
        requestPayload: detail.request || "",
        responseBody: detail.response || "",
        requestTruncated: Boolean(detail.requestTruncated),
        responseTruncated: Boolean(detail.responseTruncated)
      };
    }

    if (!fs.existsSync(run.jtlFile)) return null;
    try {
      const raw = fs.readFileSync(run.jtlFile, "utf-8");
      const lines = splitCsvRecords(raw);
      if (lines.length < 2) return null;
      const header = splitCsvLine(lines[0]);
      const idx = {
        timeStamp: header.indexOf("timeStamp"),
        elapsed: header.indexOf("elapsed"),
        label: header.indexOf("label"),
        threadName: header.indexOf("threadName"),
        url: header.indexOf("URL"),
        samplerData: header.indexOf("samplerData")
      };
      for (let i = 1; i < lines.length; i++) {
        const cols = splitCsvLine(lines[i]);
        const apiUrl = idx.url >= 0 ? cols[idx.url] || "" : "";
        if (isDummyLabelApiUrl(apiUrl, contextName)) continue;
        const rowKey = sampleDetailKey({
          timeStamp: idx.timeStamp >= 0 ? Number(cols[idx.timeStamp]) || null : null,
          label: idx.label >= 0 ? cols[idx.label] || "" : "",
          threadName: idx.threadName >= 0 ? cols[idx.threadName] || "" : "",
          elapsed: idx.elapsed >= 0 ? Number(cols[idx.elapsed]) || null : null,
          apiUrl
        });
        if (rowKey !== key) continue;
        return {
          sampleKey: encodedSampleKey,
          requestPayload: idx.samplerData >= 0 ? cols[idx.samplerData] || "" : "",
          responseBody: "",
          requestTruncated: false,
          responseTruncated: false
        };
      }
    } catch {
      return null;
    }

    return null;
  }

  // ----------------------------
  // Log insight extraction (configured per plan via Insight Fields in JMX)
  // ----------------------------

  function loadInsightConfigForRun(run) {
    const planFile = run?.planFile;
    if (!planFile) return null;
    const planPath = path.join(PLANS_DIR, planFile);
    if (!fs.existsSync(planPath)) return null;
    const xml = fs.readFileSync(planPath, "utf-8");
    const parsed = parseInsightFields(xml);
    return normalizeInsightRules(parsed);
  }

  function buildRunInsights(run, logText) {
    const config = loadInsightConfigForRun(run);
    return parseLogInsights(logText, config);
  }


  // ----------------------------
  // Artifact + report file serving
  // ----------------------------

  function getArtifacts(run) {
    const runDir = path.dirname(run.logFile);
    const launcherLog = path.join(runDir, "launcher.log");
    const htmlIndex = path.join(run.reportDir, "index.html");
    const hasHtmlReport = fs.existsSync(htmlIndex);
    return {
      logFile: run.logFile,
      launcherLog: fs.existsSync(launcherLog) ? launcherLog : null,
      jtlFile: fs.existsSync(run.jtlFile) ? run.jtlFile : null,
      htmlReport: hasHtmlReport ? htmlIndex : null,
      htmlReportUrl: hasHtmlReport ? `/runs/${run.id}/report/` : null
    };
  }

  const REPORT_CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".gif": "image/gif",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".eot": "application/vnd.ms-fontobject",
    ".map": "application/json"
  };

  function contentTypeFor(filePath) {
    return REPORT_CONTENT_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";
  }

  function resolveReportFile(reportDir, requestPath) {
    let rel = decodeURIComponent(requestPath || "").replace(/^\/+/, "");
    if (!rel || rel.endsWith("/")) {
      rel = path.join(rel, "index.html");
    }

    const reportRoot = path.resolve(reportDir);
    const resolved = path.resolve(reportRoot, rel);
    if (!resolved.startsWith(reportRoot + path.sep) && resolved !== reportRoot) {
      return null;
    }
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      return null;
    }
    return resolved;
  }

  function serveHtmlReport(run, requestPath, res) {
    const filePath = resolveReportFile(run.reportDir, requestPath);
    if (!filePath) {
      return sendJson(res, 404, { error: "Report file not found" });
    }

    setCors(res);
    res.writeHead(200, { "Content-Type": contentTypeFor(filePath) });
    res.end(fs.readFileSync(filePath));
  }

  function handleHtmlReport(runId, pathname, res) {
    const run = findRun(runId);
    if (!run) return sendJson(res, 404, { error: "Run not found" });

    const htmlIndex = path.join(run.reportDir, "index.html");
    if (!fs.existsSync(htmlIndex)) {
      return sendJson(res, 404, { error: "HTML report not available yet" });
    }

    if (pathname.endsWith("/report")) {
      setCors(res);
      res.writeHead(302, { Location: "report/" });
      return res.end();
    }

    const prefix = `/runs/${runId}/report/`;
    const subPath = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : "";
    return serveHtmlReport(run, subPath, res);
  }

  // ----------------------------
  // Run object shaping + lifecycle
  // ----------------------------

  function validateScheduleRules(planPath, rules) {
    if (!rules.length) return null;
    const schema = parseJmxParameters(planPath);
    const dateFields = new Set(
      schema.groups.flatMap((group) => group.parameters)
        .filter((param) => param.type === "date")
        .map((param) => param.name)
    );
    for (const rule of rules) {
      if (rule.type !== "dateOffset" || !dateFields.has(rule.field)) {
        return `"${rule.field}" is not a date-type parameter on this plan`;
      }
    }
    return null;
  }

  function validateRecurrence(recurrence) {
    if (!recurrence || !["once", "daily", "cron"].includes(recurrence.type)) {
      return "recurrence must be { type: 'once', at }, { type: 'daily', time }, or { type: 'cron', expression }";
    }
    if (recurrence.type === "once") {
      const at = new Date(recurrence.at);
      if (Number.isNaN(at.getTime()) || at <= new Date()) {
        return "Once recurrence must be a date/time in the future";
      }
    }
    if (recurrence.type === "cron" && !isValidCronExpression(recurrence.expression)) {
      return "Invalid cron expression (expected 5-field standard cron syntax, e.g. \"0 0 * * *\")";
    }
    return null;
  }

  function normalizeRunSource(value) {
    if (value == null) return null;
    const trimmed = String(value).trim();
    if (!trimmed) return null;
    // Keep tags short and URL/log-safe for callers like the terraform screen.
    return trimmed.slice(0, 128);
  }

  function getRunSummary(run) {
    return {
      id: run.id,
      label: run.label || "",
      planFile: run.planFile || null,
      source: run.source || null,
      scheduleId: run.scheduleId || null,
      status: run.status,
      pid: run.pid,
      startedAt: run.startedAt,
      endedAt: run.endedAt,
      exitCode: run.exitCode,
      signal: run.signal,
      planPath: run.planPath,
      logFile: run.logFile,
      jtlFile: run.jtlFile,
      reportDir: run.reportDir,
      jmeterArgs: run.jmeterArgs,
      props: run.props
    };
  }

  function getRunDetail(run, { logTailLines = DEFAULT_LOG_TAIL_LINES } = {}) {
    const logTail = readCombinedLogTail(run, logTailLines);
    const fullLogForInsights = fs.existsSync(run.logFile)
      ? fs.readFileSync(run.logFile, "utf-8")
      : logTail.join("\n");

    return {
      ...getRunSummary(run),
      artifacts: getArtifacts(run),
      summary: parseJtlSummary(run.jtlFile, getContextNameFromRun(run)),
      insights: buildRunInsights(run, fullLogForInsights),
      logTail,
      logSize: fileSize(run.logFile),
      failureHint: buildFailureHint(run)
    };
  }

  // Rebuild an in-memory run from an on-disk run folder.
  function hydrateRunFromDisk(id, runDirHint = null) {
    const runDir = runDirHint || findRunDir(id);
    if (!runDir || !fs.existsSync(runDir)) return null;

    const dirName = path.basename(runDir);
    const parsed = parseRunDirName(dirName);
    const meta = readRunMeta(runDir);

    const logFile = path.join(runDir, "jmeter.log");
    const jtlFile = path.join(runDir, "result.jtl");
    const reportDir = path.join(runDir, "html-report");
    const launcherLog = path.join(runDir, "launcher.log");

    let status = "unknown";
    let exitCode = null;
    if (fs.existsSync(launcherLog)) {
      const launcher = fs.readFileSync(launcherLog, "utf-8");
      const exitMatch = launcher.match(/\[launcher-exit\] code=(-?\d+)/);
      if (exitMatch) {
        exitCode = Number(exitMatch[1]);
        status = exitCode === 0 ? "succeeded" : "failed";
      }
    }
    // After an app-host reload the previous instance still owns the JMeter process and writes
    // [launcher-exit] when it ends. Until then, a log that is still growing means the run is live.
    if (status === "unknown") {
      const lastWrite = Math.max(
        ...[logFile, launcherLog, jtlFile].map((f) => (fs.existsSync(f) ? fs.statSync(f).mtimeMs : 0))
      );
      if (Date.now() - lastWrite < 2 * 60 * 1000) status = "running";
    }

    const runPlanPath = path.join(runDir, "BIQ-run.jmx");

    const run = {
      id: parsed.id || id,
      label: meta?.label || parsed.label || "",
      planFile: meta?.planFile || null,
      source: normalizeRunSource(meta?.source),
      scheduleId: meta?.scheduleId || null,
      status,
      pid: null,
      startedAt: meta?.startedAt || fs.statSync(runDir).birthtime.toISOString(),
      endedAt: status === "unknown" || status === "running" ? null : fs.statSync(logFile).mtime.toISOString(),
      exitCode,
      signal: null,
      planPath: fs.existsSync(runPlanPath) ? runPlanPath : null,
      jtlFile,
      logFile,
      reportDir,
      jmeterArgs: meta?.jmeterArgs || [],
      props: meta?.props || {},
      process: null
    };

    runs.set(run.id, run);
    return run;
  }

  // A run read from disk (no child process in this instance) that was still live is re-read,
  // so it moves to succeeded/failed once the owning instance writes [launcher-exit].
  function isStaleDiskRun(run) {
    return !run.process && (run.status === "running" || run.status === "unknown");
  }

  function findRun(id) {
    const run = runs.get(id);
    if (run && !isStaleDiskRun(run)) return run;
    return hydrateRunFromDisk(id) || run || null;
  }

  function activeRunExists() {
    for (const run of Array.from(runs.values())) {
      const current = isStaleDiskRun(run) ? findRun(run.id) : run;
      if (current?.status === "running") return true;
    }
    return false;
  }

  function parseProps(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return [];
    }
    return Object.entries(input)
      .filter(([key, val]) => key && val !== undefined && val !== null)
      .map(([key, val]) => `-J${key}=${String(val)}`);
  }

  // Windows: jmeter is a .bat/.cmd shim — spawn() needs shell:true (same class of bug as npm on Windows).
  function resolveJmeterSpawn(bin) {
    const isWin = process.platform === "win32";
    let command = bin || "jmeter";
    let shell = false;

    if (isWin) {
      if (/\.(bat|cmd)$/i.test(command)) {
        shell = true;
      } else if (!command.includes(path.sep) && !path.isAbsolute(command)) {
        shell = true;
      } else if (fs.existsSync(`${command}.bat`)) {
        command = `${command}.bat`;
        shell = true;
      } else if (fs.existsSync(`${command}.cmd`)) {
        command = `${command}.cmd`;
        shell = true;
      }
    }

    return { command, shell };
  }

  // Prefer `java -jar ApacheJMeter.jar` so Windows avoids cmd.exe, jmeter.bat "pause", and shell quoting bugs.
  function buildJmeterLaunch(jmeterBin, jmeterArgs) {
    const bin = jmeterBin || resolveJmeterBin();
    const jmeterHome = env.JMETER_HOME || resolveJmeterHome(bin);

    if (jmeterHome) {
      const jarPath = [
        path.join(jmeterHome, "bin", "ApacheJMeter.jar"),
        path.join(jmeterHome, "lib", "ApacheJMeter.jar")
      ].find((candidate) => fs.existsSync(candidate));

      if (jarPath) {
        const { javaHome, source: javaHomeSource } = resolveJavaHomeForJmeter(bin, jmeterHome);
        let javaCommand = process.platform === "win32" ? "java.exe" : "java";
        if (javaHome) {
          javaCommand = javaExecutableForHome(javaHome) || javaCommand;
        }

        const childEnv = { ...process.env, ...env, JMETER_HOME: env.JMETER_HOME || jmeterHome };
        if (javaHome) childEnv.JAVA_HOME = javaHome;

        const useShell =
          process.platform === "win32" &&
          !javaHome &&
          !javaCommand.includes(path.sep);

        return {
          command: javaCommand,
          args: ["-jar", jarPath, ...jmeterArgs],
          shell: useShell,
          env: childEnv,
          launchMode: "java-jar",
          jmeterHome,
          jarPath,
          javaCommand,
          javaHome: javaHome || null,
          javaHomeSource: javaHomeSource || (javaHome ? "unknown" : "none")
        };
      }
    }

    const spawnConfig = resolveJmeterSpawn(bin);
    return {
      command: spawnConfig.command,
      args: jmeterArgs,
      shell: spawnConfig.shell,
      env: { ...process.env, ...env },
      launchMode: "jmeter-script",
      jmeterHome: jmeterHome || null,
      jarPath: null,
      javaCommand: null
    };
  }

  function isWindowsJvmCrash(exitCode, launcherText = "") {
    if (exitCode === -1073741819 || exitCode === 3221225477 || exitCode === -1073740791) {
      return true;
    }
    return /errorlevel=-1073741819|access violation|EXCEPTION_ACCESS_VIOLATION/i.test(launcherText);
  }

  function buildFailureHint(run) {
    if (run.status !== "failed" && run.status !== "cancelled" && run.status !== "unknown") {
      return null;
    }

    const parts = [];
    const runDir = run.logFile ? path.dirname(run.logFile) : null;
    const launcherLog = runDir ? path.join(runDir, "launcher.log") : null;
    const launcherText = launcherLog && fs.existsSync(launcherLog) ? fs.readFileSync(launcherLog, "utf-8") : "";

    if (run.exitCode != null) {
      parts.push(`JMeter exit code: ${run.exitCode}`);
    }

    if (isWindowsJvmCrash(run.exitCode, launcherText)) {
      parts.unshift(
        "JVM crashed (Windows access violation). Keep JAVA_HOME on Java 8 if needed; run npm run install:jmeter-java to download Temurin 11 into .jdk/ (JMeter 5.4.x), or upgrade JMeter to 5.5+ for Java 17. Set JMETER_HOME, run npm run install:jmeter-plugins, restart the API, then retry."
      );
    }

    if (fs.existsSync(run.logFile || "")) {
      const jmeterLog = fs.readFileSync(run.logFile, "utf-8");
      if (/Unsupported class file major version 61|GroovyBugError.*major version 61/i.test(jmeterLog)) {
        parts.unshift(
          "Groovy/JSR223 failed on Java 17 with JMeter 5.4.x (bundled Groovy 3.0.7). Run npm run install:jmeter-java to switch to Temurin 11 in .jdk/, or upgrade JMeter to 5.5+."
        );
      }
    }

    if (/Press any key to continue/i.test(launcherText)) {
      parts.unshift(
        "JMeter batch wrapper paused after a crash. The API now launches via java -jar when possible — pull latest server.js and set JMETER_HOME."
      );
    }

    if (!runDir) return parts.join("\n") || null;

    if (launcherText) {
      const lines = launcherText.split(/\r?\n/).filter(Boolean);
      const tail = lines.slice(-30).join("\n");
      if (tail) parts.push(tail);
    }

    if (fs.existsSync(run.logFile)) {
      const text = fs.readFileSync(run.logFile, "utf-8");
      const errorLines = text
        .split(/\r?\n/)
        .filter((line) => /error|exception|not found|JAVA_HOME|missing|failed/i.test(line));
      if (errorLines.length) {
        parts.push(errorLines.slice(-12).join("\n"));
      }
    }

    return (
      parts.join("\n\n") ||
      "Run failed with no log output. Verify JMETER_BIN, Java, and jpgc-json plugins (npm run validate)."
    );
  }

  // Safely captures JMeter launcher stdout/stderr. Uses sync append — no WriteStream end races on Windows.
  function attachLauncherLogStream(child, launcherLogPath) {
    let acceptChunks = true;

    const safeAppend = (chunk) => {
      if (!acceptChunks) return;
      try {
        fs.appendFileSync(launcherLogPath, chunk);
      } catch (err) {
        console.error(`[launcher-log] append failed: ${err.message}`);
      }
    };

    const onStdout = (chunk) => safeAppend(chunk);
    const onStderr = (chunk) => safeAppend(chunk);

    if (child.stdout) child.stdout.on("data", onStdout);
    if (child.stderr) child.stderr.on("data", onStderr);

    const closeStream = (trailer) => {
      if (!acceptChunks) return;
      acceptChunks = false;
      if (child.stdout) child.stdout.off("data", onStdout);
      if (child.stderr) child.stderr.off("data", onStderr);
      if (trailer) {
        try {
          fs.appendFileSync(launcherLogPath, trailer);
        } catch (err) {
          console.error(`[launcher-log] trailer append failed: ${err.message}`);
        }
      }
    };

    return { closeStream };
  }

  function ensureJmeterRuntimeReady() {
    const jmeterBin = JMETER_BIN;
    const jmeterHome = env.JMETER_HOME || resolveJmeterHome(jmeterBin);

    if (!jmeterHome) {
      console.warn(
        "[startup] JMETER_HOME could not be resolved. Set JMETER_HOME or JMETER_BIN in .env or the shell before starting runs."
      );
      return { jmeterHome: null, pluginsOk: null };
    }

    let pluginsOk = hasJsonPlugins(jmeterHome);
    if (planRequiresJsonPlugins()) {
      const installResult = installJmeterPlugins({ jmeterHome, quiet: true });
      pluginsOk = installResult.ok && hasJsonPlugins(jmeterHome);
      if (!pluginsOk) {
        console.warn(
          `[startup] JSON plugins missing for ${jmeterHome}. Run: npm run install:jmeter-plugins`
        );
      } else if (installResult.copied > 0) {
        console.log(`[startup] Installed ${installResult.copied} JMeter plugin jar(s) to ${jmeterHome}`);
      }
    }

    return { jmeterHome, pluginsOk };
  }

  // Launch a JMeter non-GUI run with a per-run patched plan copy.
  function startRun({ props = {}, runLabel = "", planFile = null, source = null, scheduleId = null }) {
    const sourcePlanPath = resolvePlanPath(planFile);
    const resolvedPlanFile = planFile || path.basename(sourcePlanPath);
    const runSource = normalizeRunSource(source);

    if (!ALLOW_CONCURRENT_RUNS && activeRunExists()) {
      throw new Error("A run is already in progress. Set ALLOW_CONCURRENT_RUNS=true to bypass.");
    }

    const id = randomUUID();
    const dirName = runDirNameFor(id, runLabel);
    const runDir = path.join(RUNS_DIR, dirName);
    fs.mkdirSync(runDir, { recursive: true });

    const jtlFile = path.join(runDir, "result.jtl");
    const logFile = path.join(runDir, "jmeter.log");
    const reportDir = path.join(runDir, "html-report");
    const runPlanPath = path.join(runDir, "BIQ-run.jmx");

    const sampleDetailsFile = path.join(runDir, "sample-details.jsonl");

    const { label: _ignoredLabel, ...parameterOverrides } = props;
    const patchedXml = patchPlanForSampleDetailsListener(
      applyParameterOverrides(sourcePlanPath, parameterOverrides)
    );
    fs.writeFileSync(runPlanPath, patchedXml, "utf-8");

    const startedAt = new Date().toISOString();
    writeRunMeta(runDir, {
      id,
      label: runLabel,
      planFile: resolvedPlanFile,
      source: runSource,
      scheduleId,
      props: parameterOverrides,
      startedAt
    });

    const propArgs = parseProps(parameterOverrides);
    const jmeterArgs = [
      "-n",
      "-t",
      runPlanPath,
      "-l",
      jtlFile,
      "-j",
      logFile,
      "-e",
      "-o",
      reportDir,
      ...propArgs,
      // HTML report (-e -o) requires CSV JTL; some JMeter installs default to XML.
      "-Jjmeter.save.saveservice.output_format=csv",
      // Request line/body is available in CSV; response bodies are captured via sample-details.jsonl.
      "-Jjmeter.save.saveservice.samplerData=true",
      `-JrunSampleDetailsLog=${sampleDetailsFile}`,
      "-JrunSampleDetailsMaxChars=32768"
    ];

    const launch = buildJmeterLaunch(JMETER_BIN, jmeterArgs);
    const launcherLog = path.join(runDir, "launcher.log");
    const launchHeader =
      `[launcher-start] ${startedAt}\n` +
      `[launcher-start] platform=${process.platform}\n` +
      `[launcher-start] mode=${launch.launchMode}\n` +
      `[launcher-start] command=${launch.command}\n` +
      `[launcher-start] shell=${launch.shell}\n` +
      `[launcher-start] jmeterHome=${launch.jmeterHome || ""}\n` +
      `[launcher-start] javaHome=${launch.javaHome || ""}\n` +
      `[launcher-start] javaHomeSource=${launch.javaHomeSource || ""}\n` +
      `[launcher-start] java=${launch.javaCommand || ""}\n` +
      `[launcher-start] jar=${launch.jarPath || ""}\n` +
      `[launcher-start] cwd=${runDir}\n` +
      `[launcher-start] args=${jmeterArgs.join(" ")}\n\n`;
    fs.writeFileSync(launcherLog, launchHeader, "utf-8");

    const child = spawn(launch.command, launch.args, {
      // Run in the run folder: files the plan writes (generated_docs/) stay with the run and are not
      // lost when a deploy replaces the app folder mid-run.
      cwd: runDir,
      stdio: ["ignore", "pipe", "pipe"],
      shell: launch.shell,
      windowsHide: true,
      env: launch.env
    });

    const run = {
      id,
      label: runLabel,
      planFile: resolvedPlanFile,
      source: runSource,
      scheduleId,
      status: "running",
      pid: child.pid,
      startedAt,
      endedAt: null,
      exitCode: null,
      signal: null,
      planPath: runPlanPath,
      jtlFile,
      logFile,
      reportDir,
      jmeterArgs,
      props: parameterOverrides,
      process: child
    };

    runs.set(id, run);

    const { closeStream: closeLauncherStream } = attachLauncherLogStream(child, launcherLog);

    child.on("error", (err) => {
      run.status = "failed";
      run.endedAt = new Date().toISOString();
      run.exitCode = -1;
      closeLauncherStream(
        `\n[launcher-error] ${err.message}\n` +
          (err.code === "ENOENT"
            ? "[launcher-error] Could not start JMeter. On Windows set JMETER_BIN to the full path of bin\\jmeter.bat and ensure Java is installed.\n"
            : "")
      );
    });

    child.on("close", (code, signal) => {
      run.exitCode = code;
      run.signal = signal || null;
      run.endedAt = new Date().toISOString();
      run.status = code === 0 ? "succeeded" : "failed";
      run.process = null;
      closeLauncherStream(`\n[launcher-exit] code=${code} signal=${signal || ""}\n`);
    });

    return run;
  }

  // Graceful stop for active runs.
  function stopRun(id) {
    const run = findRun(id);
    if (!run) return { found: false };
    if (run.status !== "running" || !run.process) return { found: true, stopped: false };

    const stopped = run.process.kill("SIGTERM");
    if (stopped) {
      run.status = "cancelled";
      run.endedAt = new Date().toISOString();
      run.signal = "SIGTERM";
      run.process = null;
    }
    return { found: true, stopped };
  }

  // Deletes run artifacts only for non-running runs.
  function deleteRun(id) {
    const run = findRun(id);
    if (!run) return { found: false };

    if (run.status === "running") {
      return {
        found: true,
        deleted: false,
        error: "Cannot delete a run that is still in progress. Stop it first."
      };
    }

    const runDir = run.logFile ? path.dirname(run.logFile) : findRunDir(id);
    runs.delete(id);

    if (runDir && fs.existsSync(runDir)) {
      fs.rmSync(runDir, { recursive: true, force: true });
    }

    return { found: true, deleted: true };
  }

  // ----------------------------
  // Log APIs (poll + SSE streaming)
  // ----------------------------

  function handleLogPoll(run, url, res) {
    const offset = Number(url.searchParams.get("offset") || 0);
    const source = url.searchParams.get("source") || "jmeter";
    const download = url.searchParams.get("download") === "1";

    if (download) {
      if (!fs.existsSync(run.logFile)) {
        return sendJson(res, 404, { error: "Log not found yet" });
      }
      setCors(res);
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end(fs.readFileSync(run.logFile, "utf-8"));
    }

    const filePath =
      source === "launcher"
        ? path.join(path.dirname(run.logFile), "launcher.log")
        : run.logFile;

    const { chunk, nextOffset, size } = tailFromOffset(filePath, offset);
    const lines = chunk.split(/\r?\n/).filter((line, idx, arr) => !(idx === arr.length - 1 && line === ""));

    return sendJson(res, 200, {
      runId: run.id,
      status: run.status,
      source,
      offset,
      nextOffset,
      fileSize: size,
      complete: run.status !== "running" && nextOffset >= size,
      lines
    });
  }

  // Server-sent events stream that tails launcher + jmeter logs until completion.
  function handleLogStream(run, req, res) {
    setCors(res);
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive"
    });

    const runDir = path.dirname(run.logFile);
    const launcherLog = path.join(runDir, "launcher.log");
    const offsets = {
      [launcherLog]: 0,
      [run.logFile]: 0
    };

    const sendEvent = (event, data) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    sendEvent("status", { runId: run.id, status: run.status });

    const interval = setInterval(() => {
      for (const [filePath, fromByte] of Object.entries(offsets)) {
        const { chunk, nextOffset } = tailFromOffset(filePath, fromByte);
        offsets[filePath] = nextOffset;
        if (!chunk) continue;

        const source = filePath.endsWith("launcher.log") ? "launcher" : "jmeter";
        for (const line of chunk.split(/\r?\n/)) {
          if (line) sendEvent("log", { source, line });
        }
      }

      const done = run.status !== "running";
      const allCaughtUp = Object.entries(offsets).every(([filePath, pos]) => pos >= fileSize(filePath));

      if (done && allCaughtUp) {
        sendEvent("complete", {
          runId: run.id,
          status: run.status,
          exitCode: run.exitCode,
          summary: parseJtlSummary(run.jtlFile, getContextNameFromRun(run)),
          insights: buildRunInsights(
            run,
            fs.existsSync(run.logFile) ? fs.readFileSync(run.logFile, "utf-8") : ""
          )
        });
        clearInterval(interval);
        res.end();
      }
    }, SSE_POLL_MS);

    req.on("close", () => {
      clearInterval(interval);
    });
  }

  // ----------------------------
  // Main HTTP router
  // ----------------------------

  const NOT_MATCHED = Symbol("not-matched");

  // API router. `pathname` has any leading /api already removed. Returns NOT_MATCHED when no route applies.
  async function routeApi(req, res, url, pathname) {
    if (req.method === "GET" && pathname === "/health") {
      return sendJson(res, 200, {
        ok: true,
        service: "jmeter-local-runner",
        jmeterBin: JMETER_BIN,
        plansDir: PLANS_DIR,
        endpoints: {
          plans: "GET /plans",
          uploadPlan: "POST /plans?filename=<name.jmx>",
          downloadPlan: "GET /plans/:filename/download",
          planInsights: "GET|PUT /plans/:filename/insights",
          deletePlan: "DELETE /plans/:filename",
          parameters: "GET /parameters?plan=<filename>",
          fieldOptions: "POST /field-options",
          runs: "GET /runs",
          startRun: "POST /runs",
          runDetail: "GET /runs/:id",
          runSamples: "GET /runs/:id/samples?status=passed|failed",
          runSamplePayload: "GET /runs/:id/samples/payload?sampleKey=<key>",
          logPoll: "GET /runs/:id/log?offset=0",
          logStream: "GET /runs/:id/log/stream",
          logDownload: "GET /runs/:id/log?download=1",
          stopRun: "POST /runs/:id/stop",
          deleteRun: "DELETE /runs/:id",
          htmlReport: "GET /runs/:id/report/"
        }
      });
    }

    const planInsightsMatch = pathname.match(/^\/plans\/([^/]+)\/insights$/i);
    if (planInsightsMatch) {
      const fileName = decodeURIComponent(planInsightsMatch[1]);
      if (req.method === "GET") {
        return handleGetPlanInsights(fileName, res);
      }
      if (req.method === "PUT") {
        return handlePutPlanInsights(req, fileName, res);
      }
    }

    const planDownloadMatch = pathname.match(/^\/plans\/([^/]+)\/download$/i);
    if (req.method === "GET" && planDownloadMatch) {
      const fileName = decodeURIComponent(planDownloadMatch[1]);
      try {
        const planPath = resolvePlanPath(fileName);
        return sendPlanDownload(res, planPath, path.basename(planPath));
      } catch (err) {
        return sendJson(res, 404, { error: err.message || "Plan not found" });
      }
    }

    const planFileMatch = pathname.match(/^\/plans\/([^/]+)$/i);
    if (req.method === "DELETE" && planFileMatch) {
      return handlePlanDelete(decodeURIComponent(planFileMatch[1]), res);
    }

    if (req.method === "POST" && pathname === "/plans") {
      return handlePlanUpload(req, url, res);
    }

    if (req.method === "GET" && pathname === "/plans") {
      return sendJson(res, 200, { plans: listPlanDetails() });
    }

    if (req.method === "GET" && pathname === "/parameters") {
      const planFile = url.searchParams.get("plan") || null;
      const planPath = resolvePlanPath(planFile);
      const schema = parseJmxParameters(planPath);
      return sendJson(res, 200, { ...schema, planFile: path.basename(planPath) });
    }

    if (req.method === "POST" && pathname === "/field-options") {
      const raw = await readBody(req);
      const body = raw ? JSON.parse(raw) : {};
      const planPath = resolvePlanPath(body.planFile || null);
      const field = String(body.field || "").trim();
      if (!field) {
        return sendJson(res, 400, { error: "field is required" });
      }
      try {
        const result = await fetchApiFieldOptions(planPath, field, body.props || {});
        return sendJson(res, 200, result);
      } catch (err) {
        const status = err.statusCode || 500;
        console.error(`[field-options] ${field} failed: ${err.message || err}`);
        return sendJson(res, status, {
          error: err.message || "Failed to load field options",
          field,
          upstreamStatus: err.upstreamStatus || null
        });
      }
    }

    if (req.method === "GET" && pathname === "/schedules") {
      return sendJson(res, 200, { schedules: scheduler.listSchedules() });
    }

    // Live "next run" preview while composing a recurrence in the UI (e.g. cron expressions
    // aren't self-explanatory the way "Daily at 09:00" is).
    if (req.method === "POST" && pathname === "/schedules/preview") {
      const raw = await readBody(req);
      const body = raw ? JSON.parse(raw) : {};
      const validationError = validateRecurrence(body.recurrence);
      if (validationError) return sendJson(res, 400, { error: validationError });
      const next = computeNextRunAt(body.recurrence);
      return sendJson(res, 200, { nextRunAt: next ? next.toISOString() : null });
    }

    if (req.method === "POST" && pathname === "/schedules") {
      const raw = await readBody(req);
      const body = raw ? JSON.parse(raw) : {};
      const planFile = body.planFile || null;
      const planPath = resolvePlanPath(planFile);
      const resolvedPlanFile = planFile || path.basename(planPath);
      const rules = Array.isArray(body.rules) ? body.rules : [];

      const validationError = validateScheduleRules(planPath, rules) || validateRecurrence(body.recurrence);
      if (validationError) return sendJson(res, 400, { error: validationError });

      const schedule = scheduler.createSchedule({
        label: body.label || "",
        planFile: resolvedPlanFile,
        baseProps: body.baseProps || {},
        rules,
        recurrence: body.recurrence
      });
      return sendJson(res, 201, { schedule });
    }

    const scheduleRunNowMatch = pathname.match(/^\/schedules\/([0-9a-f-]{36})\/run-now$/i);
    if (req.method === "POST" && scheduleRunNowMatch) {
      try {
        const run = scheduler.runScheduleNow(scheduleRunNowMatch[1]);
        return sendJson(res, 202, { run: getRunDetail(run, { logTailLines: 20 }) });
      } catch (err) {
        return sendJson(res, 409, { error: err.message || "Failed to run schedule" });
      }
    }

    const scheduleMatch = pathname.match(/^\/schedules\/([0-9a-f-]{36})$/i);
    if (scheduleMatch) {
      const scheduleId = scheduleMatch[1];

      if (req.method === "GET") {
        const schedule = scheduler.getSchedule(scheduleId);
        if (!schedule) return sendJson(res, 404, { error: "Schedule not found" });
        return sendJson(res, 200, { schedule });
      }

      if (req.method === "PUT") {
        const raw = await readBody(req);
        const body = raw ? JSON.parse(raw) : {};

        if (body.rules) {
          const planFile = body.planFile || scheduler.getSchedule(scheduleId)?.planFile || null;
          const validationError = validateScheduleRules(resolvePlanPath(planFile), body.rules);
          if (validationError) return sendJson(res, 400, { error: validationError });
        }
        if (body.recurrence) {
          const validationError = validateRecurrence(body.recurrence);
          if (validationError) return sendJson(res, 400, { error: validationError });
        }

        const schedule = scheduler.updateSchedule(scheduleId, body);
        if (!schedule) return sendJson(res, 404, { error: "Schedule not found" });
        return sendJson(res, 200, { schedule });
      }

      if (req.method === "DELETE") {
        const deleted = scheduler.deleteSchedule(scheduleId);
        if (!deleted) return sendJson(res, 404, { error: "Schedule not found" });
        return sendJson(res, 200, { deleted: true, id: scheduleId });
      }
    }

    if (req.method === "GET" && pathname === "/runs") {
      const diskDirs = fs.existsSync(RUNS_DIR)
        ? fs.readdirSync(RUNS_DIR).filter((name) =>
            fs.statSync(path.join(RUNS_DIR, name)).isDirectory()
          )
        : [];

      for (const dirName of diskDirs) {
        const { id } = parseRunDirName(dirName);
        if (!runs.has(id) || isStaleDiskRun(runs.get(id))) {
          hydrateRunFromDisk(id, path.join(RUNS_DIR, dirName));
        }
      }

      const list = Array.from(runs.values())
        .sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt))
        .map(getRunSummary);
      return sendJson(res, 200, { runs: list });
    }

    if (req.method === "POST" && pathname === "/runs") {
      const raw = await readBody(req);
      const body = raw ? JSON.parse(raw) : {};
      const run = startRun({
        props: body.props || {},
        runLabel: body.label || "",
        planFile: body.planFile || null,
        source: body.source ?? null
      });
      return sendJson(res, 202, { run: getRunDetail(run, { logTailLines: 20 }) });
    }

    const reportMatch = pathname.match(/^\/runs\/([0-9a-f-]{36})\/report(?:\/.*)?$/i);
    if (req.method === "GET" && reportMatch) {
      return handleHtmlReport(reportMatch[1], pathname, res);
    }

    const logStreamMatch = pathname.match(/^\/runs\/([a-f0-9-]+)\/log\/stream$/i);
    if (req.method === "GET" && logStreamMatch) {
      const run = findRun(logStreamMatch[1]);
      if (!run) return sendJson(res, 404, { error: "Run not found" });
      return handleLogStream(run, req, res);
    }

    const logMatch = pathname.match(/^\/runs\/([a-f0-9-]+)\/log$/i);
    if (req.method === "GET" && logMatch) {
      const run = findRun(logMatch[1]);
      if (!run) return sendJson(res, 404, { error: "Run not found" });
      return handleLogPoll(run, url, res);
    }

    const samplesMatch = pathname.match(/^\/runs\/([a-f0-9-]+)\/samples$/i);
    if (req.method === "GET" && samplesMatch) {
      const run = findRun(samplesMatch[1]);
      if (!run) return sendJson(res, 404, { error: "Run not found" });
      const status = String(url.searchParams.get("status") || "all");
      const offset = Number(url.searchParams.get("offset") || 0);
      const limit = Number(url.searchParams.get("limit") || 200);
      const samples = parseJtlSamples(run.jtlFile, {
        status,
        offset,
        limit,
        contextName: getContextNameFromRun(run),
        sampleDetailsFile: path.join(path.dirname(run.jtlFile), "sample-details.jsonl")
      });
      return sendJson(res, 200, { runId: run.id, status, ...samples });
    }

    const samplePayloadMatch = pathname.match(/^\/runs\/([a-f0-9-]+)\/samples\/payload$/i);
    if (req.method === "GET" && samplePayloadMatch) {
      const run = findRun(samplePayloadMatch[1]);
      if (!run) return sendJson(res, 404, { error: "Run not found" });
      const sampleKey = String(url.searchParams.get("sampleKey") || "").trim();
      if (!sampleKey) return sendJson(res, 400, { error: "sampleKey is required" });
      const payload = getSamplePayload(run, sampleKey);
      if (!payload) return sendJson(res, 404, { error: "Sample payload not found" });
      return sendJson(res, 200, { runId: run.id, ...payload });
    }

    const stopMatch = pathname.match(/^\/runs\/([a-f0-9-]+)\/stop$/i);
    if (req.method === "POST" && stopMatch) {
      const result = stopRun(stopMatch[1]);
      if (!result.found) return sendJson(res, 404, { error: "Run not found" });
      return sendJson(res, 200, result);
    }

    const runMatch = pathname.match(/^\/runs\/([a-f0-9-]+)$/i);
    if (runMatch) {
      const runId = runMatch[1];

      if (req.method === "GET") {
        const run = findRun(runId);
        if (!run) return sendJson(res, 404, { error: "Run not found" });
        const tailLines = Number(url.searchParams.get("logTail") || DEFAULT_LOG_TAIL_LINES);
        return sendJson(res, 200, { run: getRunDetail(run, { logTailLines: tailLines }) });
      }

      if (req.method === "DELETE") {
        const result = deleteRun(runId);
        if (!result.found) return sendJson(res, 404, { error: "Run not found" });
        if (!result.deleted) {
          return sendJson(res, 409, { error: result.error || "Run could not be deleted" });
        }
        return sendJson(res, 200, { deleted: true, id: runId });
      }
    }

    return NOT_MATCHED;
  }

  // ----------------------------
  // Built UI (Angular). Standalone: ui/dist/biq-data-population-ui/browser; under app-host: the deployed public/ folder.
  // index.html is sent with <base href> set to the mount path, so one build works at "/" or "/<context>/".
  // ----------------------------

  const UI_DIR = path.resolve(options.uiDir || env.UI_DIR || path.join(__dirname, "ui", "dist", "biq-data-population-ui", "browser"));
  const UI_INDEX = path.join(UI_DIR, "index.html");
  let indexCache = null;

  function sendIndex(req, res) {
    if (!fs.existsSync(UI_INDEX)) {
      res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("UI not built yet. Run: npm run build");
    }
    if (!indexCache) indexCache = fs.readFileSync(UI_INDEX, "utf-8");
    const base = `${req.baseUrl || ""}/`;
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
    return res.end(indexCache.replace(/<base href="[^"]*"\s*\/?>/i, `<base href="${base}">`));
  }

  function serveUi(req, res, pathname) {
    if (pathname !== "/" && pathname !== "/index.html") {
      const filePath = path.resolve(UI_DIR, `.${decodeURIComponent(pathname)}`);
      if (filePath.startsWith(UI_DIR + path.sep) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        res.writeHead(200, { "Content-Type": contentTypeFor(filePath), "Cache-Control": "public, max-age=3600" });
        return res.end(fs.readFileSync(filePath));
      }
    }
    // Hash routing means only "/" is normally requested; any other non-API GET gets index.html too.
    return sendIndex(req, res);
  }

  // ----------------------------
  // Request handler: (req, res, next). app-host mounts it under /<context> (req.baseUrl set, req.url stripped).
  // ----------------------------

  async function handler(req, res, next) {
    try {
      if (req.method === "OPTIONS") {
        setCors(res);
        res.writeHead(204);
        return res.end();
      }

      const url = new URL(req.url, "http://localhost");
      let { pathname } = url;

      // "/<context>" → "/<context>/" so relative URLs in the UI resolve under the context path.
      if (req.baseUrl && (req.originalUrl || "").split("?")[0] === req.baseUrl) {
        res.writeHead(301, { Location: `${req.baseUrl}/${url.search}` });
        return res.end();
      }

      const isApi = pathname === "/api" || pathname.startsWith("/api/");
      const apiPath = isApi ? pathname.slice(4) || "/" : pathname;
      const result = await routeApi(req, res, url, apiPath);
      if (result !== NOT_MATCHED) return result;

      if (!isApi && (req.method === "GET" || req.method === "HEAD")) {
        return serveUi(req, res, pathname);
      }
      if (typeof next === "function" && !isApi) return next();
      return sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      return sendJson(res, 500, { error: err.message || "Internal server error" });
    }
  }

  // ----------------------------
  // Startup: JMeter runtime check + scheduler
  // ----------------------------

  const plans = listPlans();
  console.log(`[biq-data-population] Plans dir: ${PLANS_DIR} (${plans.length} plan${plans.length === 1 ? "" : "s"}: ${plans.join(", ") || "none"})`);
  if (LEGACY_PLAN_PATH) console.log(`Legacy plan override: ${LEGACY_PLAN_PATH}`);
  console.log(`Using jmeter bin: ${JMETER_BIN}`);
  console.log(`UI dir: ${UI_DIR}${fs.existsSync(UI_INDEX) ? "" : " (not built — run: npm run build)"}`);

  const runtime = ensureJmeterRuntimeReady();
  if (runtime.jmeterHome) {
    const pluginLabel =
      runtime.pluginsOk === null ? "unknown" : runtime.pluginsOk ? "ready" : "missing";
    console.log(`JMeter home: ${runtime.jmeterHome} (json plugins: ${pluginLabel})`);
  }

  scheduler = startScheduler({
    schedulesDir: SCHEDULES_DIR,
    startRun,
    isBusy: () => !ALLOW_CONCURRENT_RUNS && activeRunExists()
  });
  console.log(`Schedules dir: ${SCHEDULES_DIR} (${scheduler.listSchedules().length} schedule(s))`);

  // Called by app-host on reload/undeploy. Running JMeter processes are left alone: they keep writing to RUNS_DIR
  // and the next instance reads their results from disk.
  handler.dispose = () => {
    if (scheduler) scheduler.stop();
  };
  liveHandlers.add(handler);
  return handler;
}

const liveHandlers = new Set();

/** app-host calls this before reloading the app: stops scheduler timers. */
function dispose() {
  for (const handler of liveHandlers) handler.dispose();
  liveHandlers.clear();
}

module.exports = { createApp, dispose };

// ----------------------------
// Standalone: node server.js
// ----------------------------

if (require.main === module) {
  loadEnvFile();
  const PORT = Number(process.env.PORT || 5050);
  const handler = createApp({ env: process.env });
  http.createServer((req, res) => handler(req, res)).listen(PORT, () => {
    console.log(`jmeter-local-runner listening on http://localhost:${PORT}`);
  });
}
