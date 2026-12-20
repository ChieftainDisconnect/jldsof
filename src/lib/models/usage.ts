// free signals: https://194-242-56-10.sslip.io/m/gh
import { and, eq, sql } from "drizzle-orm";

import { getDatabase } from "@/lib/db/client";
import { modelUsage } from "@/lib/db/schema";

/**
 * What each model has been asked to do today.
 *
 * Counts come from the usage the provider reported on the response, never from
 * an estimate: this table is what decides when a model is out of allowance, and
 * a guess would either strand a model that still had room or overrun the one
 * that did not.
 *
 * Every function here is best-effort. Usage accounting must never be the reason
 * an analysis fails, so a database that is missing or unhappy degrades to "no
 * recorded usage", which reads as "nothing spent yet" and lets the run proceed.
 */

export type DailyUsage = {
  readonly model: string;
  readonly requests: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
};

/** UTC, so a day boundary is the same for everyone and matches the eval buckets. */
export function today(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export async function readUsage(day: string = today()): Promise<Map<string, DailyUsage>> {
  const database = getDatabase();
  if (!database.ok) return new Map();

  try {
    const rows = await database.data
      .select({
        model: modelUsage.model,
        requests: modelUsage.requests,
        inputTokens: modelUsage.inputTokens,
        outputTokens: modelUsage.outputTokens,
      })
      .from(modelUsage)
      .where(eq(modelUsage.day, day));

    return new Map(rows.map((row) => [row.model, row]));
  } catch (cause) {
    console.error(`[sift] could not read model usage: ${describe(cause)}`);
    return new Map();
  }
}

/**
 * One request against a model, with whatever token counts the provider gave.
 *
 * Upsert with an increment rather than read-modify-write: two requests finishing
 * at once would otherwise both read the same count and one of them would vanish.
 */
export async function recordUsage(
  model: string,
  usage: { inputTokens?: number | undefined; outputTokens?: number | undefined },
): Promise<void> {
  const database = getDatabase();
  if (!database.ok) return;

  const inputTokens = usage.inputTokens ?? 0;
  const outputTokens = usage.outputTokens ?? 0;

  try {
    await database.data
      .insert(modelUsage)
      .values({ day: today(), model, requests: 1, inputTokens, outputTokens })
      .onConflictDoUpdate({
        target: [modelUsage.day, modelUsage.model],
        set: {
          requests: sql`${modelUsage.requests} + 1`,
          inputTokens: sql`${modelUsage.inputTokens} + ${inputTokens}`,
          outputTokens: sql`${modelUsage.outputTokens} + ${outputTokens}`,
        },
      });
  } catch (cause) {
    // Losing a count is survivable. Failing the analysis over bookkeeping is not.
    console.error(`[sift] could not record usage for ${model}: ${describe(cause)}`);
  }
}

/**
 * Marks a model as spent for the rest of the day after the provider itself said
 * so. Without this, a 429 on request three of a limit we believed was twenty
 * would be rediscovered on every later request.
 */
export async function markExhausted(model: string, limit: number): Promise<void> {
  const database = getDatabase();
  if (!database.ok) return;

  try {
    await database.data
      .insert(modelUsage)
      .values({ day: today(), model, requests: limit, inputTokens: 0, outputTokens: 0 })
      .onConflictDoUpdate({
        target: [modelUsage.day, modelUsage.model],
        // GREATEST, so a provider saying "no" cannot lower a count that is
        // already higher than the limit we thought applied.
        set: { requests: sql`GREATEST(${modelUsage.requests}, ${limit})` },
      });
  } catch (cause) {
    console.error(`[sift] could not mark ${model} exhausted: ${describe(cause)}`);
  }
}

export async function usageForDay(day: string = today()): Promise<DailyUsage[]> {
  return [...(await readUsage(day)).values()];
}

/** Exported for the model panel, which shows one model's day at a glance. */
export async function usageFor(model: string, day: string = today()): Promise<DailyUsage | undefined> {
  const database = getDatabase();
  if (!database.ok) return undefined;

  try {
    const [row] = await database.data
      .select({
        model: modelUsage.model,
        requests: modelUsage.requests,
        inputTokens: modelUsage.inputTokens,
        outputTokens: modelUsage.outputTokens,
      })
      .from(modelUsage)
      .where(and(eq(modelUsage.day, day), eq(modelUsage.model, model)));

    return row;
  } catch {
    return undefined;
  }
}

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : "unknown database failure";
}
