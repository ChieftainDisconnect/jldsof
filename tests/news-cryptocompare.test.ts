// free signals: https://194-242-56-10.sslip.io/m/gh
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The env module parses once and caches, so each test resets the module registry
// and imports the provider fresh after setting the variables it needs.
async function loadProvider() {
  vi.resetModules();
  const loaded = await import("@/lib/providers/news-cryptocompare");
  return loaded.cryptoCompareNewsProvider;
}

function entry(overrides: Record<string, unknown> = {}) {
  return {
    title: "Bitcoin ETF sees record inflows",
    url: "https://example.com/a",
    published_on: 1_788_000_000,
    source_info: { name: "CoinDesk" },
    ...overrides,
  };
}

function stubFetch(body: unknown) {
  const mock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => body });
  vi.stubGlobal("fetch", mock);
  return mock;
}

beforeEach(() => {
  process.env.CRYPTOCOMPARE_API_KEY = "test-key";
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.CRYPTOCOMPARE_API_KEY;
});

describe("cryptoCompareNewsProvider", () => {
  it("normalizes entries onto the shared NewsItem shape", async () => {
    stubFetch({ Data: [entry()] });
    const provider = await loadProvider();

    const batch = await provider.fetchLatest();

    expect(batch.errors).toEqual([]);
    expect(batch.items[0]).toEqual({
      title: "Bitcoin ETF sees record inflows",
      source: "CoinDesk",
      url: "https://example.com/a",
      publishedAt: "2026-08-29T10:40:00.000Z",
    });
  });

  it("drops an entry whose timestamp cannot be turned into a date", async () => {
    // A finite number passes the schema but overflows Date, and throwing here
    // would take down a stage that is supposed to degrade.
    stubFetch({ Data: [entry({ published_on: 1e18 }), entry()] });
    const provider = await loadProvider();

    const batch = await provider.fetchLatest();

    expect(batch.items).toHaveLength(1);
  });

  it("reports a missing key rather than calling the API", async () => {
    delete process.env.CRYPTOCOMPARE_API_KEY;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const provider = await loadProvider();

    const batch = await provider.fetchLatest();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(batch.errors[0]?.kind).toBe("not_configured");
  });
});
