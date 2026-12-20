import { generateObject } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Coin } from "@/lib/coins/resolve";
import { buildIntentPrompt, parseIntent } from "@/lib/pipeline/intent";

vi.mock("@ai-sdk/google", () => ({ google: () => "stub" }));
vi.mock("@ai-sdk/groq", () => ({ groq: () => "stub" }));
vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return { ...actual, generateObject: vi.fn() };
});
vi.mock("@/lib/models/usage", { spy: true });

const generateObjectMock = vi.mocked(generateObject);

const COINS: Coin[] = [
  { id: "bitcoin", symbol: "btc", name: "Bitcoin", marketCapRank: 1 },
  { id: "ethereum", symbol: "eth", name: "Ethereum", marketCapRank: 2 },
  { id: "solana", symbol: "sol", name: "Solana", marketCapRank: 6 },
];

function modelReturns(kind: "analyze" | "other", query = "") {
  generateObjectMock.mockResolvedValue({ object: { kind, query }, usage: {} } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("parseIntent", () => {
  it("skips the model entirely when the message is already a coin", async () => {
    // The commonest input to a tool like this is the bare thing you want, and
    // spending a model call to discover that "btc" means BTC is waste.
    for (const message of ["btc", "solana", "sol usdt", "  ETH  "]) {
      const result = await parseIntent(message, COINS);
      expect(result.intent).toEqual({ kind: "analyze", query: message.trim() });
    }

    expect(generateObjectMock).not.toHaveBeenCalled();
  });

  it("asks the model when the coin is wrapped in a sentence", async () => {
    modelReturns("analyze", "sol usdt");

    const result = await parseIntent("hey, I need analysis of sol usdt", COINS);

    expect(generateObjectMock).toHaveBeenCalledTimes(1);
    expect(result.intent).toEqual({ kind: "analyze", query: "sol usdt" });
  });

  it("routes chit-chat away rather than analysing something at random", async () => {
    modelReturns("other");

    const result = await parseIntent("hello, who built you?", COINS);

    expect(result.intent).toEqual({ kind: "other" });
  });

  it("treats an analyze verdict with no asset as chit-chat", async () => {
    // A model that says "analyze" but names nothing has not identified anything,
    // and guessing a coin from that would be inventing a request.
    modelReturns("analyze", "   ");

    expect((await parseIntent("analyse something for me", COINS)).intent).toEqual({ kind: "other" });
  });

  it("falls back to the raw message when the parser itself fails", async () => {
    // The coin list gets the final say anyway, so a broken parser should not
    // swallow a request that would have resolved.
    generateObjectMock.mockRejectedValue(new Error("intent model down"));

    const result = await parseIntent("please look at bitcoin", COINS);

    expect(result.intent).toEqual({ kind: "analyze", query: "please look at bitcoin" });
  });

  it("treats an empty message as nothing to do", async () => {
    expect((await parseIntent("   ", COINS)).intent).toEqual({ kind: "other" });
    expect(generateObjectMock).not.toHaveBeenCalled();
  });
});

describe("buildIntentPrompt", () => {
  it("carries only the message, never the thread", async () => {
    // Replaying a conversation into every request would grow the bill with the
    // conversation while adding nothing: the pipeline needs one coin.
    const prompt = buildIntentPrompt("what about eth?");

    expect(prompt).toContain("what about eth?");
    expect(prompt.length).toBeLessThan(900);
  });

  it("mentions the previous coin so a follow-up can refer to it", () => {
    const prompt = buildIntentPrompt("what about that one again", COINS[2]);

    expect(prompt).toContain("Solana");
    expect(prompt).toContain("SOL");
  });
});
