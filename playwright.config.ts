// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
import { defineConfig, devices } from "@playwright/test";

/**
 * Windows reserves scattered hundred-port ranges for Hyper-V and moves them
 * between reboots, so a bind can start failing with EACCES on a port that
 * worked yesterday. `netsh interface ipv4 show excludedportrange protocol=tcp`
 * lists them. Overridable so recovering from that is a flag, not a hunt.
 */
const PORT = Number(process.env.SIFT_E2E_PORT ?? 4321);

/**
 * Browser smoke tests.
 *
 * Kept apart from the Vitest suites: these boot a real server and drive a real
 * browser, which is worth doing for the handful of flows where the wiring
 * between stream, state and DOM is the thing that can break.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  reporter: process.env.CI ? "line" : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    // Pinned, because the app now follows the system preference and Chromium's
    // default is light. Without this the suite would silently change theme with
    // whatever the runner happens to prefer.
    colorScheme: "dark",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // Production build rather than dev: `next dev` refuses to start a second
    // server in a directory that already has one, so a running dev server would
    // make these untestable. Building also means the smoke test covers what
    // actually ships.
    command: `pnpm exec next build && pnpm exec next start --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    // Never reused. Reusing whatever answers on this port would skip the build
    // and quietly test the previous one, which is a green suite that proves
    // nothing about the code in front of you.
    reuseExistingServer: false,
    timeout: 300_000,
  },
});
