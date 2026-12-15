import { defineConfig } from "@playwright/test";
import process from "node:process";

export default defineConfig({
  testDir: "./pages-tests",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:14175/DevTrace/",
    channel: process.env.DEVTRACE_BROWSER_CHANNEL,
  },
  webServer: {
    command:
      "npm exec -- vite preview --base /DevTrace/ --host 127.0.0.1 --port 14175 --strictPort",
    url: "http://127.0.0.1:14175/DevTrace/",
    reuseExistingServer: false,
  },
});
