import { defineConfig } from "@playwright/test";
import process from "node:process";
const python =
  process.platform === "win32"
    ? ".venv\\Scripts\\python.exe"
    : ".venv/bin/python";
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  fullyParallel: false,
  timeout: 60000,
  use: {
    baseURL: "http://127.0.0.1:14173",
    channel: process.env.DEVTRACE_BROWSER_CHANNEL,
    viewport: { width: 1350, height: 880 },
  },
  webServer: [
    {
      command: python + " -m tests.browser_server",
      cwd: "../backend",
      url: "http://127.0.0.1:18481/health/live",
      reuseExistingServer: false,
      env: { DEVTRACE_ORIGIN: "http://127.0.0.1:14173" },
    },
    {
      command: "npm run dev -- --port 14173",
      url: "http://127.0.0.1:14173",
      reuseExistingServer: false,
      env: { DEVTRACE_API_PORT: "18481" },
    },
  ],
});
