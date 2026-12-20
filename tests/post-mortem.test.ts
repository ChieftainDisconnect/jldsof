// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
import { generateText } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { buildPostMortemPrompt, POST_MORTEM_INSTRUCTIONS, writePostMortem, type PostMortemInput } from "@/lib/eval/post-mortem";

vi.mock("@ai-sdk/google", () => ({ google: () => "stub" }));
vi.mock("@ai-sdk/groq", () => ({ groq: () => "stub" }));
vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return { ...actual, generateText: vi.fn() };
});
vi.mock("@/lib/models/usage", { spy: true });

const generateTextMock = vi.mocked(generateText);

const INPUT: PostMortemInput = {
  coinName: "Solana",
  analysis: {
    trend: "bullish",
    confidence: 78,
    recentRange: null,
    summary: "Steady inflows and a rising weekly low.",
    catalysts: [],
    risks: ["A close below support would invalidate this."],
    newsSentiment: { score: 0.4, label: "positive", headlineCount: 9 },
  },
  priceAtAnalysis: 100,
  priceAtEvaluation: 88,
  priceChangePct: -12,
  heldDays: 3.1,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("buildPostMortemPrompt", () => {
  it("asks what the reasoning leaned on, not how it feels about being wrong", () => {
    // "Why were you wrong" invites a model to agree it was wrong and say
    // something agreeable. The evidence is the part that can be checked.
    const prompt = buildPostMortemPrompt(INPUT);

    // The question moved into the instructions channel, where the analysis
    // being reviewed cannot argue with it.
    expect(POST_MORTEM_INSTRUCTIONS).toContain("what the reasoning leaned on that did not hold");
    expect(prompt).not.toContain("what the reasoning leaned on");
    expect(POST_MORTEM_INSTRUCTIONS).toContain("Do not apologise");
  });

  it("gives the model the call, its reasoning and what happened", () => {
    const prompt = buildPostMortemPrompt(INPUT);

    expect(prompt).toContain("Solana bullish with confidence 78");
    expect(prompt).toContain("Steady inflows and a rising weekly low.");
    expect(prompt).toContain("-12.00%");
  });

  it("stays short even with a full analysis", () => {
    // A wrong call is worth one cheap reflection, not a report.
    expect(buildPostMortemPrompt(INPUT).length).toBeLessThan(1200);
  });

  it("copes with a call that named no risks", () => {
    const prompt = buildPostMortemPrompt({ ...INPUT, analysis: { ...INPUT.analysis, risks: [] } });

    expect(prompt).not.toContain("Risks they named");
  });
});

describe("writePostMortem", () => {
  it("returns the note it was given", async () => {
    generateTextMock.mockResolvedValue({
      text: "  The call leaned on inflows that reversed the next day.  ",
      usage: {},
    } as never);

    expect(await writePostMortem(INPUT)).toBe("The call leaned on inflows that reversed the next day.");
  });

  it("leaves room for the reasoning that is billed before the answer", async () => {
    // Capped at 120, gpt-oss spent the whole budget reasoning into a hidden
    // channel and returned an empty string. Measured: finish_reason "length"
    // with zero content at 120 and at 400 alike, until reasoning was turned down.
    generateTextMock.mockResolvedValue({ text: "note", usage: {} } as never);

    await writePostMortem(INPUT);

    const call = generateTextMock.mock.calls[0]?.[0];
    expect(call).toMatchObject({ maxOutputTokens: 400 });
    expect(call?.providerOptions).toEqual({ groq: { reasoningEffort: "low" } });
  });

  it("returns null rather than throwing when the model fails", async () => {
    // A missing reflection must never cost the verdict, which is the part that
    // actually matters.
    generateTextMock.mockRejectedValue(new Error("model down"));

    expect(await writePostMortem(INPUT)).toBeNull();
  });

  it("returns null for an empty answer", async () => {
    generateTextMock.mockResolvedValue({ text: "   ", usage: {} } as never);

    expect(await writePostMortem(INPUT)).toBeNull();
  });
});
