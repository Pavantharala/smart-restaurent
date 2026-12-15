import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const evidenceDir = path.resolve("Smart-Cafe-Test-Reports/Evidence");
const backendDir = path.resolve("Smart-Cafe-Test-Reports/Backend");
fs.mkdirSync(evidenceDir, { recursive: true });
fs.mkdirSync(backendDir, { recursive: true });

console.log("\n[QA Emulator Runner] 1/2 Running Firestore Rules Unit Tests...");
const rulesRun = spawnSync(
  "node",
  ["--test", "tests/firestore.rules.test.mjs"],
  {
    encoding: "utf8",
    stdio: ["inherit", "pipe", "pipe"],
  },
);

const rulesLog = `${rulesRun.stdout || ""}\n${rulesRun.stderr || ""}`.trim();
process.stdout.write(rulesRun.stdout || "");
process.stderr.write(rulesRun.stderr || "");
fs.writeFileSync(
  path.join(backendDir, "firestore-rules-output.txt"),
  rulesLog,
  "utf8",
);

console.log("\n[QA Emulator Runner] 2/2 Running Playwright Full-Stack E2E & Accessibility Bots...");
const pwCmd = process.platform === "win32" ? "npx.cmd" : "npx";
const e2eRun = spawnSync(pwCmd, ["playwright", "test"], {
  encoding: "utf8",
  stdio: "inherit",
  shell: process.platform === "win32",
});

const combinedExit =
  (rulesRun.status ?? 1) !== 0 ? (rulesRun.status ?? 1) : (e2eRun.status ?? 1);

process.exit(combinedExit);
