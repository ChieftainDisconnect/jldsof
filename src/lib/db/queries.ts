// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
import { and, desc, eq, gte, isNull, lt, sql } from "drizzle-orm";

import { getDatabase, type DatabaseError } from "@/lib/db/client";
import { analyses, evaluations, type AnalysisRow, type EvaluationRow } from "@/lib/db/schema";
import type { ScoredCall } from "@/lib/eval/accuracy";
import { evaluationCutoff } from "@/lib/eval/score";
import type { Analysis, Trend } from "@/lib/pipeline/analysis-schema";
import type { PipelineResult } from "@/lib/pipeline/run-pipeline";
import type { CoinId } from "@/lib/providers/coins";
import { err, ok, type Result } from "@/lib/result";

/** One cron invocation should finish inside a function timeout, so it works in batches. */
export const EVALUATION_BATCH_SIZE = 25;

/** A ceiling on the dashboard query, so a long track record cannot become a slow page. */
const SCORED_CALL_LIMIT = 2000;

export type HistoryEntry = {
  readonly id: string;
  readonly coinId: CoinId;
  readonly createdAt: Date;
  readonly trend: Trend;
  readonly confidence: number;
  readonly priceAtAnalysis: number;
  readonly costUsd: number | null;
  readonly evaluation: {
    readonly evaluatedAt: Date;
    readonly priceChangePct: number;
    readonly directionCorrect: boolean;
  } | null;
};

export type DueAnalysis = {
  readonly id: string;
  readonly coinId: CoinId;
  readonly createdAt: Date;
  readonly trend: Trend;
  readonly priceAtAnalysis: number;
  /** Carried so a wrong call can be reflected on without a second read. */
  readonly analysis: Analysis;
};

export async function storeAnalysis(result: PipelineResult): Promise<Result<string, DatabaseError>> {
  const database = getDatabase();
  if (!database.ok) return err(database.error);

  try {
    const [row] = await database.data
      .insert(analyses)
      .values({
        coinId: result.market.coinId,
        priceAtAnalysis: result.market.priceUsd,
        analysis: result.analysis,
        modelCalls: [...result.calls],
        stages: [...result.stages],
        context: {
          market: result.market,
          headlines: [...result.headlines],
          newsCoverage: result.newsCoverage,
          newsBullets: [...result.newsBullets],
          sentiment: result.sentiment,
          durationMs: result.durationMs,
        },
        totalTokens: result.totalTokens ?? null,
        costUsd: result.costUsd,
      })
      .returning({ id: analyses.id });

    return row ? ok(row.id) : err({ kind: "query_failed", message: "Insert returned no row." });
  } catch (cause) {
    return err({ kind: "query_failed", message: describe(cause) });
  }
}

/**
 * Analyses old enough to judge that nobody has judged yet.
 *
 * The left join plus `isNull` is what makes this idempotent: once an evaluation
 * exists the row stops being returned, so a cron that fires twice, or a manual
 * run alongside it, cannot score the same call again.
 */
export async function findAnalysesDueForEvaluation(
  horizonDays: number,
): Promise<Result<DueAnalysis[], DatabaseError>> {
  const database = getDatabase();
  if (!database.ok) return err(database.error);

  const cutoff = evaluationCutoff(horizonDays);

  try {
    const rows = await database.data
      .select({
        id: analyses.id,
        coinId: analyses.coinId,
        createdAt: analyses.createdAt,
        priceAtAnalysis: analyses.priceAtAnalysis,
        analysis: analyses.analysis,
      })
      .from(analyses)
      .leftJoin(evaluations, eq(evaluations.analysisId, analyses.id))
      .where(and(lt(analyses.createdAt, cutoff), isNull(evaluations.id)))
      .orderBy(analyses.createdAt)
      .limit(EVALUATION_BATCH_SIZE);

    return ok(
      rows.map((row) => ({
        id: row.id,
        coinId: row.coinId as CoinId,
        createdAt: row.createdAt,
        trend: row.analysis.trend,
        priceAtAnalysis: row.priceAtAnalysis,
        analysis: row.analysis,
      })),
    );
  } catch (cause) {
    return err({ kind: "query_failed", message: describe(cause) });
  }
}

export async function storeEvaluation(evaluation: {
  analysisId: string;
  priceAtEvaluation: number;
  priceChangePct: number;
  directionCorrect: boolean;
  notes?: string;
}): Promise<Result<boolean, DatabaseError>> {
  const database = getDatabase();
  if (!database.ok) return err(database.error);

  try {
    const rows = await database.data
      .insert(evaluations)
      .values(evaluation)
      // Belt and braces alongside the due-analyses query: two invocations racing
      // on the same row should leave one evaluation, not an error.
      .onConflictDoNothing({ target: evaluations.analysisId })
      .returning({ id: evaluations.id });

    return ok(rows.length > 0);
  } catch (cause) {
    return err({ kind: "query_failed", message: describe(cause) });
  }
}

/**
 * Attaches a post-mortem to an evaluation already written.
 *
 * Separate from storeEvaluation so a slow or failing reflection can never delay
 * or undo the verdict, which is the part that matters.
 */
export async function storeFailureNote(analysisId: string, note: string): Promise<void> {
  const database = getDatabase();
  if (!database.ok) return;

  try {
    await database.data
      .update(evaluations)
      .set({ failureNote: note })
      .where(eq(evaluations.analysisId, analysisId));
  } catch (cause) {
    console.error(`[sift] could not store a failure note: ${describe(cause)}`);
  }
}

export async function listHistory(limit = 50): Promise<Result<HistoryEntry[], DatabaseError>> {
  const database = getDatabase();
  if (!database.ok) return err(database.error);

  try {
    const rows = await database.data
      .select({ analysis: analyses, evaluation: evaluations })
      .from(analyses)
      .leftJoin(evaluations, eq(evaluations.analysisId, analyses.id))
      .orderBy(desc(analyses.createdAt))
      .limit(limit);

    return ok(rows.map(toHistoryEntry));
  } catch (cause) {
    return err({ kind: "query_failed", message: describe(cause) });
  }
}

/**
 * Scored calls since a cutoff, since an unevaluated analysis has no outcome.
 *
 * trend and confidence are pulled out of the JSONB in the query rather than in
 * JavaScript: the dashboard reads two fields, and shipping the whole analysis
 * document for every row would grow the payload with the track record.
 */
export async function listScoredCalls(since: Date): Promise<Result<ScoredCall[], DatabaseError>> {
  const database = getDatabase();
  if (!database.ok) return err(database.error);

  try {
    const rows = await database.data
      .select({
        coinId: analyses.coinId,
        createdAt: analyses.createdAt,
        trend: sql<Trend>`${analyses.analysis}->>'trend'`,
        confidence: sql<number>`(${analyses.analysis}->>'confidence')::int`,
        directionCorrect: evaluations.directionCorrect,
      })
      .from(evaluations)
      .innerJoin(analyses, eq(evaluations.analysisId, analyses.id))
      .where(gte(analyses.createdAt, since))
      .orderBy(desc(analyses.createdAt))
      .limit(SCORED_CALL_LIMIT);

    return ok(
      rows.map((row) => ({
        coinId: row.coinId as CoinId,
        trend: row.trend,
        confidence: row.confidence,
        directionCorrect: row.directionCorrect,
        createdAt: row.createdAt,
      })),
    );
  } catch (cause) {
    return err({ kind: "query_failed", message: describe(cause) });
  }
}

/** Counts every scored call ever, so the dashboard can tell "none yet" from "none lately". */
export async function countScoredCalls(): Promise<Result<number, DatabaseError>> {
  const database = getDatabase();
  if (!database.ok) return err(database.error);

  try {
    const [row] = await database.data.select({ value: sql<number>`count(*)::int` }).from(evaluations);
    return ok(row?.value ?? 0);
  } catch (cause) {
    return err({ kind: "query_failed", message: describe(cause) });
  }
}

export async function countAnalyses(): Promise<Result<number, DatabaseError>> {
  const database = getDatabase();
  if (!database.ok) return err(database.error);

  try {
    const [row] = await database.data.select({ value: sql<number>`count(*)::int` }).from(analyses);
    return ok(row?.value ?? 0);
  } catch (cause) {
    return err({ kind: "query_failed", message: describe(cause) });
  }
}

/**
 * The oldest analysis still waiting for a verdict. The dashboard uses it to say
 * when the first numbers will appear, instead of showing an empty chart with no
 * explanation.
 */
export async function oldestPendingAnalysis(): Promise<Result<Date | null, DatabaseError>> {
  const database = getDatabase();
  if (!database.ok) return err(database.error);

  try {
    const [row] = await database.data
      .select({ createdAt: analyses.createdAt })
      .from(analyses)
      .leftJoin(evaluations, eq(evaluations.analysisId, analyses.id))
      .where(isNull(evaluations.id))
      .orderBy(analyses.createdAt)
      .limit(1);

    return ok(row?.createdAt ?? null);
  } catch (cause) {
    return err({ kind: "query_failed", message: describe(cause) });
  }
}

function toHistoryEntry(row: { analysis: AnalysisRow; evaluation: EvaluationRow | null }): HistoryEntry {
  return {
    id: row.analysis.id,
    coinId: row.analysis.coinId as CoinId,
    createdAt: row.analysis.createdAt,
    trend: row.analysis.analysis.trend,
    confidence: row.analysis.analysis.confidence,
    priceAtAnalysis: row.analysis.priceAtAnalysis,
    costUsd: row.analysis.costUsd,
    evaluation: row.evaluation
      ? {
          evaluatedAt: row.evaluation.evaluatedAt,
          priceChangePct: row.evaluation.priceChangePct,
          directionCorrect: row.evaluation.directionCorrect,
        }
      : null,
  };
}

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Unknown database failure.";
}
