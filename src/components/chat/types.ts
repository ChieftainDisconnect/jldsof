import type { AnalysisContext } from "@/lib/pipeline/analysis-context";
import type { Analysis } from "@/lib/pipeline/analysis-schema";
import type { ModelCall } from "@/lib/pipeline/cost";
import type { PipelineResult, StageReport } from "@/lib/pipeline/run-pipeline";

/**
 * What the thread shows.
 *
 * A message from the server and a message just produced by a stream have to
 * render identically, so both are normalised into this before they reach a
 * component. Otherwise a reloaded thread and a live one would drift into two
 * slightly different renderings of the same thing.
 */
export type ChatMessage = {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly kind: "text" | "analysis" | "error";
  readonly body: string;
  readonly analysisId: string | null;
  /** Everything the card needs, or null when the row predates the context column. */
  readonly result: PipelineResult | null;
  readonly createdAt: string;
  readonly verdict: { readonly directionCorrect: boolean; readonly priceChangePct: number } | null;
  /** Model switches that happened during this run, kept with the answer they affected. */
  readonly notices?: readonly string[];
  /**
   * True only for a message that arrived during this session. A thread reopened
   * from the database renders at once; typing an old conversation back out
   * would be pantomime.
   */
  readonly fresh?: boolean;
};

export type Conversation = {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: string;
  /** When this thread's latest call was made, or null if it has made none. */
  readonly lastAnalysisAt: string | null;
  /** The verdict on that call, once there is one. */
  readonly directionCorrect: boolean | null;
};

/** One line of the chat stream. Mirrors the union the route writes. */
export type ChatEvent =
  | { type: "conversation"; id: string; title: string }
  | { type: "stage"; stage: StageReport }
  | { type: "notice"; text: string }
  | { type: "message"; kind: "text" | "error"; body: string }
  | { type: "analysis"; body: string; analysisId: string | null; result: PipelineResult };

type StoredMessage = {
  id: string;
  role: "user" | "assistant";
  kind: "text" | "analysis" | "error";
  body: string;
  createdAt: string;
  analysisId: string | null;
  coinId: string | null;
  analysis: Analysis | null;
  context: AnalysisContext | null;
  stages: StageReport[] | null;
  modelCalls: ModelCall[] | null;
  totalTokens: number | null;
  costUsd: number | null;
  verdict: { directionCorrect: boolean; priceChangePct: number } | null;
};

/**
 * Rebuilds a card from a stored row.
 *
 * Returns null when anything the card needs is missing, so a row written before
 * the context column existed shows its text without a broken card underneath.
 */
export function toChatMessage(stored: StoredMessage): ChatMessage {
  const result =
    stored.analysis && stored.context
      ? ({
          market: stored.context.market,
          analysis: stored.analysis,
          headlines: stored.context.headlines,
          newsCoverage: stored.context.newsCoverage,
          newsBullets: stored.context.newsBullets,
          sentiment: stored.context.sentiment,
          calls: stored.modelCalls ?? [],
          notices: [],
          totalTokens: stored.totalTokens ?? undefined,
          costUsd: stored.costUsd,
          stages: stored.stages ?? [],
          durationMs: stored.context.durationMs,
        } satisfies PipelineResult)
      : null;

  return {
    id: stored.id,
    role: stored.role,
    kind: stored.kind,
    body: stored.body,
    analysisId: stored.analysisId,
    result,
    createdAt: stored.createdAt,
    verdict: stored.verdict,
  };
}

/**
 * One line, or nothing.
 *
 * A single unreadable line should cost that line, not the rest of the analysis:
 * throwing here would abandon a stream whose remaining events are fine.
 */
function parseEvent(line: string): ChatEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  try {
    return JSON.parse(trimmed) as ChatEvent;
  } catch {
    console.error("[sift] skipped an unreadable chat event");
    return null;
  }
}

/**
 * Reads the newline-delimited stream.
 *
 * Buffered because a chunk boundary lands wherever the network decides, which
 * is regularly in the middle of a JSON object.
 */
export async function* readChatStream(response: Response): AsyncGenerator<ChatEvent> {
  const reader = response.body?.getReader();
  if (!reader) return;

  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const event = parseEvent(line);
      if (event) yield event;
    }
  }

  const last = parseEvent(buffer);
  if (last) yield last;
}
