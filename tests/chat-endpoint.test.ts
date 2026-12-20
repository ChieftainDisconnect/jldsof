import { describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/chat/route";
import { ANALYZE_LIMIT } from "@/lib/rate-limit";

// Nothing here should reach a provider. A test that does is a test that spends
// money, and one that quietly stops testing the endpoint.
vi.mock("@/lib/coins/supported", () => ({
  listSupportedCoins: vi.fn(async () => ({ ok: false, error: { kind: "unavailable", message: "no" } })),
  resolveSupportedCoin: vi.fn(),
}));

function post(body: unknown, headers: Record<string, string> = {}): Request {
  const text = JSON.stringify(body);
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "content-length": String(new TextEncoder().encode(text).length),
      "x-forwarded-for": `10.0.0.${Math.floor(Math.random() * 250) + 1}`,
      ...headers,
    },
    body: text,
  });
}

describe("POST /api/chat", () => {
  it("refuses a body too large to be a question about a coin", async () => {
    const response = await POST(post({ message: "btc" }, { "content-length": "5000000" }));

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "That request is too large." });
  });

  it("refuses a message longer than the schema allows", async () => {
    const response = await POST(post({ message: "a".repeat(501) }));

    expect(response.status).toBe(400);
  });

  it("refuses a body that is not the shape it expects", async () => {
    expect((await POST(post({ message: 42 }))).status).toBe(400);
    expect((await POST(post({ conversationId: "not-a-uuid", message: "btc" }))).status).toBe(400);
    expect((await POST(post({}))).status).toBe(400);
  });

  it("rate limits the chat path, not just some other endpoint", async () => {
    const caller = { "x-forwarded-for": "203.0.113.9" };

    for (let i = 0; i < ANALYZE_LIMIT; i += 1) {
      const allowed = await POST(post({ message: "btc" }, caller));
      expect(allowed.status).not.toBe(429);
    }

    const blocked = await POST(post({ message: "btc" }, caller));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
  });

  it("refuses an oversized body that declares no length at all", async () => {
    // The chunked case: no content-length to check, so the guard has to come
    // from counting bytes off the stream rather than from trusting a header.
    const huge = "x".repeat(20_000);
    const request = new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.7" },
      body: JSON.stringify({ message: huge }),
    });

    const response = await POST(request);
    expect(response.status).toBe(413);
  });

  it("says nothing about prompts, models or providers when it refuses", async () => {
    const responses = await Promise.all([
      POST(post({ message: "a".repeat(501) })),
      POST(post({}, {})),
      POST(post({ message: "btc" }, { "content-length": "5000000" })),
    ]);

    for (const response of responses) {
      const body = JSON.stringify(await response.json()).toLowerCase();
      for (const leak of ["prompt", "instruction", "schema", "gemini", "groq", "model", "token", "system"]) {
        expect(body, leak).not.toContain(leak);
      }
    }
  });
});
