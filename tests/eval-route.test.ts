import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The endpoint writes to the track record and spends CoinGecko quota, so the
 * guard in front of it is worth testing on its own.
 */
async function loadRoute() {
  vi.resetModules();
  const loaded = await import("@/app/api/eval/run/route");
  return loaded.GET;
}

function request(headers: Record<string, string> = {}) {
  return new Request("https://sift.test/api/eval/run", { headers });
}

beforeEach(() => {
  process.env.CRON_SECRET = "correct-horse-battery-staple";
});

afterEach(() => {
  delete process.env.CRON_SECRET;
  delete process.env.DATABASE_URL;
});

describe("GET /api/eval/run", () => {
  it("refuses to run at all when no secret is configured", async () => {
    // Defaulting to open would expose a write endpoint by forgetting a variable.
    delete process.env.CRON_SECRET;
    const GET = await loadRoute();

    const response = await GET(request({ authorization: "Bearer anything" }));

    expect(response.status).toBe(500);
  });

  it("rejects a request with no authorization header", async () => {
    const GET = await loadRoute();

    expect((await GET(request())).status).toBe(401);
  });

  it("rejects a wrong secret", async () => {
    const GET = await loadRoute();

    const response = await GET(request({ authorization: "Bearer wrong" }));

    expect(response.status).toBe(401);
  });

  it("rejects a secret that is not sent as a bearer token", async () => {
    const GET = await loadRoute();

    const response = await GET(request({ authorization: "correct-horse-battery-staple" }));

    expect(response.status).toBe(401);
  });

  it("accepts the right secret, then fails on the database rather than on auth", async () => {
    const GET = await loadRoute();

    const response = await GET(request({ authorization: "Bearer correct-horse-battery-staple" }));

    // 503, not 401: the guard let it through and the missing database stopped it.
    expect(response.status).toBe(503);
  });
});
