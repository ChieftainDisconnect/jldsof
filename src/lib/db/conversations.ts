// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
import { asc, desc, eq, inArray } from "drizzle-orm";

import { getDatabase, type DatabaseError } from "@/lib/db/client";
import { analyses, conversations, evaluations, messages } from "@/lib/db/schema";
import type { Analysis } from "@/lib/pipeline/analysis-schema";
import type { AnalysisContext } from "@/lib/pipeline/analysis-context";
import type { ModelCall } from "@/lib/pipeline/cost";
import type { StageReport } from "@/lib/pipeline/run-pipeline";
import { err, ok, type Result } from "@/lib/result";

/** The sidebar shows recent threads, not every thread ever. */
const CONVERSATION_LIMIT = 40;

export type MessageKind = "text" | "analysis" | "error";

export type ThreadMessage = {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly kind: MessageKind;
  readonly body: string;
  readonly createdAt: Date;
  /** Present on an analysis message, so the client can render the card. */
  readonly analysisId: string | null;
  readonly coinId: string | null;
  readonly analysis: Analysis | null;
  readonly analysisCreatedAt: Date | null;
  readonly context: AnalysisContext | null;
  readonly stages: StageReport[] | null;
  readonly modelCalls: ModelCall[] | null;
  readonly totalTokens: number | null;
  readonly costUsd: number | null;
  /**
   * The eventual verdict, once the cron has scored it. Null means the call is
   * still waiting, which is the normal state for its first three days.
   */
  readonly verdict: { readonly directionCorrect: boolean; readonly priceChangePct: number } | null;
};

export type ConversationSummary = {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: Date;
  /** When the thread's most recent call was made, which is what the clock runs from. */
  readonly lastAnalysisAt: Date | null;
  /** Null while the call is still waiting to be scored, which is its first three days. */
  readonly directionCorrect: boolean | null;
};

export async function createConversation(title: string): Promise<Result<string, DatabaseError>> {
  const database = getDatabase();
  if (!database.ok) return err(database.error);

  try {
    const [row] = await database.data.insert(conversations).values({ title }).returning({ id: conversations.id });
    return row ? ok(row.id) : err({ kind: "query_failed", message: "Insert returned no row." });
  } catch (cause) {
    return err({ kind: "query_failed", message: describe(cause) });
  }
}

export async function appendMessage(message: {
  conversationId: string;
  role: "user" | "assistant";
  kind: MessageKind;
  body: string;
  analysisId?: string | null;
}): Promise<Result<string, DatabaseError>> {
  const database = getDatabase();
  if (!database.ok) return err(database.error);

  try {
    const [row] = await database.data
      .insert(messages)
      .values({ ...message, analysisId: message.analysisId ?? null })
      .returning({ id: messages.id });

    // Touched so the sidebar can order by recent activity rather than by when a
    // thread was first opened.
    await database.data
      .update(conversations)
      .set({ updatedAt: new Date() })
      .where(eq(conversations.id, message.conversationId));

    return row ? ok(row.id) : err({ kind: "query_failed", message: "Insert returned no row." });
  } catch (cause) {
    return err({ kind: "query_failed", message: describe(cause) });
  }
}

export async function listConversations(): Promise<Result<ConversationSummary[], DatabaseError>> {
  const database = getDatabase();
  if (!database.ok) return err(database.error);

  try {
    const rows = await database.data
      .select({ id: conversations.id, title: conversations.title, updatedAt: conversations.updatedAt })
      .from(conversations)
      .orderBy(desc(conversations.updatedAt))
      .limit(CONVERSATION_LIMIT);

    if (rows.length === 0) return ok([]);

    /*
     * The latest call in each of those threads, in one more round trip rather
     * than one per row. DISTINCT ON is doing the work: ordered by conversation
     * then by call date descending, Postgres keeps the first row of each group,
     * which is the most recent call.
     */
    const latest = await database.data
      .selectDistinctOn([messages.conversationId], {
        conversationId: messages.conversationId,
        analysedAt: analyses.createdAt,
        directionCorrect: evaluations.directionCorrect,
      })
      .from(messages)
      .innerJoin(analyses, eq(messages.analysisId, analyses.id))
      .leftJoin(evaluations, eq(evaluations.analysisId, analyses.id))
      .where(inArray(messages.conversationId, rows.map((row) => row.id)))
      .orderBy(messages.conversationId, desc(analyses.createdAt));

    const byConversation = new Map(latest.map((row) => [row.conversationId, row]));

    return ok(
      rows.map((row) => {
        const call = byConversation.get(row.id);
        return {
          ...row,
          lastAnalysisAt: call?.analysedAt ?? null,
          directionCorrect: call?.directionCorrect ?? null,
        };
      }),
    );
  } catch (cause) {
    return err({ kind: "query_failed", message: describe(cause) });
  }
}

/**
 * A whole thread, with each analysis message carrying its analysis.
 *
 * Joined rather than stored twice: the analysis already lives in `analyses`,
 * and copying it onto the message would give one run two records that could
 * drift apart.
 */
export async function readThread(conversationId: string): Promise<Result<ThreadMessage[], DatabaseError>> {
  const database = getDatabase();
  if (!database.ok) return err(database.error);

  try {
    const rows = await database.data
      .select({
        id: messages.id,
        role: messages.role,
        kind: messages.kind,
        body: messages.body,
        createdAt: messages.createdAt,
        analysisId: messages.analysisId,
        coinId: analyses.coinId,
        analysis: analyses.analysis,
        analysisCreatedAt: analyses.createdAt,
        context: analyses.context,
        stages: analyses.stages,
        modelCalls: analyses.modelCalls,
        totalTokens: analyses.totalTokens,
        costUsd: analyses.costUsd,
        directionCorrect: evaluations.directionCorrect,
        priceChangePct: evaluations.priceChangePct,
      })
      .from(messages)
      .leftJoin(analyses, eq(messages.analysisId, analyses.id))
      .leftJoin(evaluations, eq(evaluations.analysisId, analyses.id))
      .where(eq(messages.conversationId, conversationId))
      .orderBy(asc(messages.createdAt));

    return ok(
      rows.map(({ directionCorrect, priceChangePct, ...row }) => ({
        ...row,
        verdict:
          directionCorrect === null || priceChangePct === null
            ? null
            : { directionCorrect, priceChangePct },
      })),
    );
  } catch (cause) {
    return err({ kind: "query_failed", message: describe(cause) });
  }
}

/** The coin the thread last discussed, which is all the intent parser is given. */
export async function lastCoinInThread(conversationId: string): Promise<string | undefined> {
  const database = getDatabase();
  if (!database.ok) return undefined;

  try {
    const [row] = await database.data
      .select({ coinId: analyses.coinId })
      .from(messages)
      .innerJoin(analyses, eq(messages.analysisId, analyses.id))
      .where(eq(messages.conversationId, conversationId))
      .orderBy(desc(messages.createdAt))
      .limit(1);

    return row?.coinId;
  } catch {
    return undefined;
  }
}

export async function deleteConversation(id: string): Promise<Result<void, DatabaseError>> {
  const database = getDatabase();
  if (!database.ok) return err(database.error);

  try {
    await database.data.delete(conversations).where(eq(conversations.id, id));
    return ok(undefined);
  } catch (cause) {
    return err({ kind: "query_failed", message: describe(cause) });
  }
}

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Unknown database failure.";
}
