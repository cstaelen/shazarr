import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The E2E suite talks to a stubbed recorder instead of the real plugin.
const testingAlias: Record<string, string> =
  process.env.VITE_STAGE === "testing"
    ? { "capacitor-voice-recorder": resolve("testing/mocks/capacitor-voice-recorder.ts") }
    : {};

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: testingAlias,
  },
  server: {
    host: true,
    cors: true,
    open: true,
  },
  define: {
    global: {},
  },
});
