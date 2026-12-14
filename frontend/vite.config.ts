import { defineConfig } from "vite";
import tailwind from "@tailwindcss/vite";
import process from "node:process";

const backend = "http://127.0.0.1:" + (process.env.DEVTRACE_API_PORT || "8000");
const base = process.env.DEVTRACE_BASE || "/";

export default defineConfig({
  base,
  plugins: [tailwind()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": backend,
      "/health/live": backend,
      "/docs": backend,
      "/openapi.json": backend,
    },
  },
  build: {
    outDir: "dist",
  },
});
