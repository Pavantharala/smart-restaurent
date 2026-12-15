import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const REPORTS_DIR = path.resolve("Smart-Cafe-Test-Reports");
const FRONTEND_DIR = path.join(REPORTS_DIR, "Frontend");
const BACKEND_DIR = path.join(REPORTS_DIR, "Backend");
const QUALITY_DIR = path.join(REPORTS_DIR, "Quality");
const EVIDENCE_DIR = path.join(REPORTS_DIR, "Evidence");

for (const dir of [REPORTS_DIR, FRONTEND_DIR, BACKEND_DIR, QUALITY_DIR, EVIDENCE_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

function runCommand(cmd, args) {
  const res = spawnSync(cmd, args, {
    encoding: "utf8",
    shell: process.platform === "win32",
    stdio: ["inherit", "pipe", "pipe"],
  });
  const combined = `${res.stdout || ""}\n${res.stderr || ""}`.trim();
  return {
    ok: (res.status ?? 1) === 0,
    status: res.status ?? 1,
    output: combined,
  };
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function safeReadJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

const startedAt = new Date().toISOString();
const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";

console.log("=== [Stage 1/4] Code Quality (oxlint) & Production Server Build (tsc + vite) ===");
const lintRes = runCommand(npmCmd, ["run", "lint"]);
fs.writeFileSync(path.join(EVIDENCE_DIR, "lint-log.txt"), lintRes.output, "utf8");
console.log(lintRes.ok ? "Lint: PASSED (0 errors)" : "Lint: FAILED");

const buildRes = runCommand(npmCmd, ["run", "build"]);
fs.writeFileSync(path.join(EVIDENCE_DIR, "build-log.txt"), buildRes.output, "utf8");
console.log(buildRes.ok ? "TypeScript + Vite Build: PASSED" : "TypeScript + Vite Build: FAILED");

console.log("\n=== [Stage 2/4] Vitest Unit & React Testing Library Suite ===");
const vitestJsonPath = path.join(EVIDENCE_DIR, "vitest-results.json");
const vitestRes = runCommand(npxCmd, [
  "vitest",
  "run",
  "--reporter=json",
  `--outputFile=${vitestJsonPath}`,
]);
fs.writeFileSync(path.join(EVIDENCE_DIR, "vitest-log.txt"), vitestRes.output, "utf8");
console.log(vitestRes.ok ? "Vitest Suite: PASSED" : "Vitest Suite: FAILED");

console.log("\n=== [Stage 3/4] Firebase Auth + Firestore Emulator Backend & Playwright E2E + A11y + Perf ===");
const execScriptArg =
  process.platform === "win32"
    ? "\"node scripts/run-emulator-suites.mjs\""
    : "node scripts/run-emulator-suites.mjs";
const emulatorRes = runCommand(npxCmd, [
  "firebase",
  "emulators:exec",
  "--project",
  "demo-smart-cafe",
  "--only",
  "auth,firestore",
  execScriptArg,
]);
fs.writeFileSync(path.join(EVIDENCE_DIR, "emulator-runner-log.txt"), emulatorRes.output, "utf8");

console.log("\n=== [Stage 4/4] Generating Combined Smart Cafe HTML QA Reports ===");
const vitestData = safeReadJson(vitestJsonPath, null);
const playwrightData = safeReadJson(
  path.join(EVIDENCE_DIR, "playwright-results.json"),
  null,
);
const a11yData = safeReadJson(
  path.join(QUALITY_DIR, "accessibility-results.json"),
  [],
);
const perfData = safeReadJson(path.join(QUALITY_DIR, "perf-results.json"), []);
const rulesRaw = fs.existsSync(path.join(BACKEND_DIR, "firestore-rules-output.txt"))
  ? fs.readFileSync(path.join(BACKEND_DIR, "firestore-rules-output.txt"), "utf8")
  : "";

const vitestPassed = vitestData?.numPassedTests ?? 0;
const vitestFailed = vitestData?.numFailedTests ?? 0;
const vitestTotal = vitestData?.numTotalTests ?? 0;

let pwPassed = 0;
let pwFailed = 0;
let pwSkipped = 0;
const pwRows = [];

function walkPwSuites(suites, parentTitle = "") {
  for (const suite of suites || []) {
    const titlePrefix = parentTitle ? `${parentTitle} › ${suite.title}` : suite.title;
    for (const spec of suite.specs || []) {
      const ok = Boolean(spec.ok);
      const lastResult = spec.tests?.[0]?.results?.slice(-1)[0];
      const status = lastResult?.status || (ok ? "passed" : "failed");
      if (status === "passed") pwPassed += 1;
      else if (status === "skipped") pwSkipped += 1;
      else pwFailed += 1;
      pwRows.push({
        title: `${titlePrefix} › ${spec.title}`.replace(/^ › /, ""),
        status,
        durationMs: lastResult?.duration ?? 0,
      });
    }
    if (suite.suites) {
      walkPwSuites(suite.suites, titlePrefix);
    }
  }
}

if (playwrightData?.suites) {
  walkPwSuites(playwrightData.suites);
}

const rulesPassMatch = rulesRaw.match(/pass\s+(\d+)/i);
const rulesFailMatch = rulesRaw.match(/fail\s+(\d+)/i);
const rulesPassed = rulesPassMatch ? Number(rulesPassMatch[1]) : 0;
const rulesFailed = rulesFailMatch ? Number(rulesFailMatch[1]) : 0;

const a11yCriticalTotal = Array.isArray(a11yData)
  ? a11yData.reduce((s, r) => s + Number(r.criticalOrSerious || 0), 0)
  : 0;

const rulesHtml = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>Smart Cafe — Backend Firestore Rules Report</title>
<style>
  body { font-family: system-ui, sans-serif; background: #fff8f5; color: #201b17; margin: 0; padding: 32px; }
  .card { max-width: 960px; margin: 0 auto; background: #fff; border: 1px solid #d1c4be; border-radius: 16px; padding: 24px; }
  h1 { margin: 0 0 8px; }
  .pill { display: inline-block; padding: 4px 12px; border-radius: 999px; font-weight: 700; font-size: 13px; background: ${rulesFailed === 0 && rulesPassed > 0 ? "#e6f5ee" : "#fef2f2"}; color: ${rulesFailed === 0 && rulesPassed > 0 ? "#1b6b46" : "#ba1a1a"}; }
  pre { background: #1e1815; color: #f8fafc; padding: 16px; border-radius: 12px; overflow: auto; font-size: 12.5px; line-height: 1.5; }
</style></head>
<body><div class="card">
  <h1>Backend Firestore Security Rules &amp; RBAC Report</h1>
  <p><span class="pill">${rulesPassed} Passed · ${rulesFailed} Failed</span> · Generated ${escapeHtml(startedAt)}</p>
  <pre>${escapeHtml(rulesRaw || "No rules output captured.")}</pre>
</div></body></html>`;
fs.writeFileSync(path.join(BACKEND_DIR, "Firestore-rules.html"), rulesHtml, "utf8");

const qualityHtml = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>Smart Cafe — Quality, Accessibility & Performance</title>
<style>
  body { font-family: system-ui, sans-serif; background: #fff8f5; color: #201b17; margin: 0; padding: 32px; }
  .wrap { max-width: 960px; margin: 0 auto; display: grid; gap: 20px; }
  .card { background: #fff; border: 1px solid #d1c4be; border-radius: 16px; padding: 22px; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 14px; }
  th, td { text-align: left; padding: 10px; border-bottom: 1px solid #f1e6e0; }
  th { color: #6f5f56; font-size: 12px; text-transform: uppercase; }
</style></head>
<body><div class="wrap">
  <div class="card">
    <h1>Accessibility Audit (axe-core WCAG 2.0 A/AA)</h1>
    <table>
      <thead><tr><th>Route</th><th>Total Violations</th><th>Critical / Serious</th><th>Findings</th></tr></thead>
      <tbody>
        ${(Array.isArray(a11yData) ? a11yData : []).map((row) => `
          <tr>
            <td><strong>${escapeHtml(row.route)}</strong></td>
            <td>${row.violations}</td>
            <td>${row.criticalOrSerious}</td>
            <td>${escapeHtml((row.details || []).map((d) => `${d.id} (${d.impact})`).join(", ") || "None")}</td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  </div>
  <div class="card">
    <h1>Server Response &amp; Browser Load Timings</h1>
    <table>
      <thead><tr><th>Route</th><th>HTTP</th><th>TTFB (ms)</th><th>DOM Ready (ms)</th><th>Full Load (ms)</th><th>Failed Assets</th></tr></thead>
      <tbody>
        ${(Array.isArray(perfData) ? perfData : []).map((p) => `
          <tr>
            <td><strong>${escapeHtml(p.route)}</strong></td>
            <td>${p.httpStatus}</td>
            <td>${p.ttfbMs} ms</td>
            <td>${p.domContentLoadedMs} ms</td>
            <td>${p.loadMs} ms</td>
            <td>${p.failedRequests}</td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  </div>
</div></body></html>`;
fs.writeFileSync(path.join(QUALITY_DIR, "Quality-and-performance.html"), qualityHtml, "utf8");

const overallOk =
  lintRes.ok &&
  buildRes.ok &&
  vitestRes.ok &&
  rulesFailed === 0 &&
  pwFailed === 0 &&
  emulatorRes.ok;

const dashboardHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Complete Smart Cafe QA Report</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #fff8f5; color: #201b17; margin: 0; padding: 28px 18px 64px; }
  .shell { max-width: 1120px; margin: 0 auto; display: grid; gap: 20px; }
  .hero { background: #231a15; color: #fff; border-radius: 20px; padding: 26px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 14px; }
  .hero h1 { margin: 0; font-size: 26px; }
  .hero small { color: #fd934c; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; display: block; margin-bottom: 4px; }
  .badge { padding: 8px 16px; border-radius: 999px; font-weight: 700; font-size: 14px; background: ${overallOk ? "#1b6b46" : "#ba1a1a"}; color: #fff; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; }
  .kpi { background: #fff; border: 1px solid #d1c4be; border-radius: 16px; padding: 18px; }
  .kpi span { display: block; font-size: 12px; color: #6f5f56; font-weight: 600; text-transform: uppercase; }
  .kpi strong { display: block; font-size: 24px; margin: 6px 0 2px; }
  .card { background: #fff; border: 1px solid #d1c4be; border-radius: 18px; padding: 20px; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 13.5px; }
  th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #f1e6e0; }
  .ok { color: #1b6b46; font-weight: 700; }
  .bad { color: #ba1a1a; font-weight: 700; }
  .links { display: flex; flex-wrap: wrap; gap: 10px; }
  .links a { display: inline-block; padding: 9px 16px; border-radius: 999px; background: #fdf1eb; border: 1px solid #d1c4be; color: #231a15; text-decoration: none; font-weight: 600; font-size: 13px; }
</style>
</head>
<body>
<div class="shell">
  <header class="hero">
    <div>
      <small>Aroma Bakery / Smart Cafe · Automated QA Suite</small>
      <h1>Complete Smart Cafe Test Report</h1>
      <div style="opacity:.82; font-size:13px; margin-top:6px;">Generated ${escapeHtml(startedAt)} · Local Vite + Firebase Auth &amp; Firestore Emulators</div>
    </div>
    <div class="badge">${overallOk ? "ALL QA CHECKS PASSED" : "ATTENTION REQUIRED"}</div>
  </header>

  <section class="kpis">
    <div class="kpi">
      <span>Code &amp; Server Build</span>
      <strong class="${lintRes.ok && buildRes.ok ? "ok" : "bad"}">${lintRes.ok && buildRes.ok ? "PASS" : "FAIL"}</strong>
      <small>oxlint (${lintRes.ok ? "0 errors" : "failed"}) + tsc + vite build</small>
    </div>
    <div class="kpi">
      <span>Vitest &amp; React Testing Library</span>
      <strong class="${vitestFailed === 0 ? "ok" : "bad"}">${vitestPassed} / ${vitestTotal}</strong>
      <small>Unit &amp; UI component verification</small>
    </div>
    <div class="kpi">
      <span>Playwright E2E Browser Bots</span>
      <strong class="${pwFailed === 0 && pwPassed > 0 ? "ok" : "bad"}">${pwPassed} / ${pwPassed + pwFailed + pwSkipped}</strong>
      <small>Customer, Admin, Staff POS &amp; Kitchen flows</small>
    </div>
    <div class="kpi">
      <span>Backend Security &amp; Rules</span>
      <strong class="${rulesFailed === 0 && rulesPassed > 0 ? "ok" : "bad"}">${rulesPassed} / ${rulesPassed + rulesFailed}</strong>
      <small>Firebase Auth + Firestore RBAC emulator tests</small>
    </div>
    <div class="kpi">
      <span>Accessibility (axe WCAG)</span>
      <strong class="${a11yCriticalTotal === 0 ? "ok" : "bad"}">${a11yCriticalTotal} Critical</strong>
      <small>Across scanned routes</small>
    </div>
  </section>

  <section class="card">
    <h2>Detailed Sub-Reports</h2>
    <div class="links">
      <a href="./Frontend/playwright-report/index.html">Playwright Interactive HTML Report</a>
      <a href="./Backend/Firestore-rules.html">Backend Firestore Rules Report</a>
      <a href="./Quality/Quality-and-performance.html">Accessibility &amp; Performance Report</a>
    </div>
  </section>

  <section class="card">
    <h2>End-to-End Browser Test Cases (${pwRows.length})</h2>
    <table>
      <thead><tr><th>Test Case</th><th>Status</th><th>Duration</th></tr></thead>
      <tbody>
        ${pwRows.map((row) => `
          <tr>
            <td>${escapeHtml(row.title)}</td>
            <td class="${row.status === "passed" ? "ok" : "bad"}">${escapeHtml(row.status.toUpperCase())}</td>
            <td>${Math.round(row.durationMs)} ms</td>
          </tr>
        `).join("")}
      </tbody>
    </table>
  </section>
</div>
</body>
</html>`;

fs.writeFileSync(path.join(REPORTS_DIR, "Complete-Smart-Cafe-Report.html"), dashboardHtml, "utf8");

console.log("\n========================================================");
console.log(`Complete Report: ${path.join(REPORTS_DIR, "Complete-Smart-Cafe-Report.html")}`);
console.log(`Lint:     ${lintRes.ok ? "PASS" : "FAIL"}`);
console.log(`Build:    ${buildRes.ok ? "PASS" : "FAIL"}`);
console.log(`Vitest:   ${vitestPassed}/${vitestTotal} passed`);
console.log(`Rules:    ${rulesPassed}/${rulesPassed + rulesFailed} passed`);
console.log(`E2E Bot:  ${pwPassed} passed, ${pwFailed} failed, ${pwSkipped} skipped`);
console.log(`A11y:     ${a11yCriticalTotal} critical/serious violations`);
console.log("========================================================");

process.exit(overallOk ? 0 : 1);
