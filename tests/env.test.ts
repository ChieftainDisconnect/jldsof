// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
import { afterEach, describe, expect, it, vi } from "vitest";

async function loadEnv() {
  vi.resetModules();
  const loaded = await import("@/lib/env");
  return loaded.getEnv;
}

afterEach(() => {
  delete process.env.DATABASE_URL;
  delete process.env.EVAL_HORIZON_DAYS;
});

describe("getEnv", () => {
  it("treats a blank optional variable as absent rather than invalid", async () => {
    // This is what copying .env.example and filling in one key looks like.
    process.env.DATABASE_URL = "";
    const getEnv = await loadEnv();

    expect(getEnv().DATABASE_URL).toBeUndefined();
  });

  it("falls back to the default when a numeric variable is blank", async () => {
    process.env.EVAL_HORIZON_DAYS = "";
    const getEnv = await loadEnv();

    expect(getEnv().EVAL_HORIZON_DAYS).toBe(3);
  });

  it("reads a configured horizon", async () => {
    process.env.EVAL_HORIZON_DAYS = "0.5";
    const getEnv = await loadEnv();

    expect(getEnv().EVAL_HORIZON_DAYS).toBe(0.5);
  });
});
