// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import type { Analysis } from "@/lib/pipeline/analysis-schema";
import type { AnalysisContext } from "@/lib/pipeline/analysis-context";
import type { ModelCall } from "@/lib/pipeline/cost";
import type { StageReport } from "@/lib/pipeline/run-pipeline";

/**
 * One row per completed pipeline run. The analysis is stored whole as JSONB
 * rather than shredded into columns: it is written once and read back whole,
 * and the schema it has to match already lives in Zod. Only the fields the
 * evaluation loop has to filter and score on are promoted to real columns.
 */
export const analyses = pgTable(
  "analyses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    coinId: text("coin_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** The ground truth every later evaluation is measured against. */
    priceAtAnalysis: doublePrecision("price_at_analysis").notNull(),
    analysis: jsonb("analysis").$type<Analysis>().notNull(),
    /** Which models ran and what each one cost, so an old row stays explicable. */
    modelCalls: jsonb("model_calls").$type<ModelCall[]>().notNull(),
    stages: jsonb("stages").$type<StageReport[]>().notNull(),
    /**
     * Everything else the card needs to redraw: the market snapshot, the
     * headlines the run read, the coverage level and the sentiment.
     *
     * Added rather than folded into one big blob so no field lives in two
     * places. `analysis`, `stages` and `modelCalls` each still have exactly one
     * home, and a row written before this column existed simply renders a
     * reduced card instead of a wrong one.
     */
    context: jsonb("context").$type<AnalysisContext>(),
    totalTokens: integer("total_tokens"),
    costUsd: doublePrecision("cost_usd"),
  },
  (table) => [index("analyses_coin_created_idx").on(table.coinId, table.createdAt)],
);

/**
 * One row per scored analysis, at most. The unique constraint on analysisId is
 * what makes the cron job safe to run twice: the second insert conflicts rather
 * than double-counting a call in the accuracy figures.
 */
export const evaluations = pgTable("evaluations", {
  id: uuid("id").primaryKey().defaultRandom(),
  analysisId: uuid("analysis_id")
    .notNull()
    .unique()
    .references(() => analyses.id, { onDelete: "cascade" }),
  evaluatedAt: timestamp("evaluated_at", { withTimezone: true }).notNull().defaultNow(),
  priceAtEvaluation: doublePrecision("price_at_evaluation").notNull(),
  priceChangePct: doublePrecision("price_change_pct").notNull(),
  directionCorrect: boolean("direction_correct").notNull(),
  notes: text("notes"),
  /**
   * Two or three sentences on what a wrong call missed, written by the cheapest
   * capable model when the verdict lands. Deliberately never read back: feeding
   * these into future analyses is a later phase, and doing it now would make the
   * accuracy figure stop measuring one system.
   */
  failureNote: text("failure_note"),
});

/** One chat thread. Titles are derived from the resolved coin, never generated. */
export const conversations = pgTable("conversations", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A message in a thread. `kind` decides how the client renders it, and an
 * analysis message carries only the id: the analysis itself already lives in
 * `analyses` and copying it here would give the same run two records that could
 * drift apart.
 */
export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: text("role").$type<"user" | "assistant">().notNull(),
    kind: text("kind").$type<"text" | "analysis" | "error">().notNull(),
    body: text("body").notNull(),
    analysisId: uuid("analysis_id").references(() => analyses.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("messages_conversation_idx").on(table.conversationId, table.createdAt)],
);

/**
 * The coins sift will analyse, refreshed daily from CoinGecko.
 *
 * A table rather than the in-memory cache because this list is also the guard
 * that stops the analyse endpoint being an open proxy. A cold start while
 * CoinGecko is down would leave an in-memory cache empty and every request
 * refused; a table keeps the last known good list.
 */
export const supportedCoins = pgTable("supported_coins", {
  id: text("id").primaryKey(),
  symbol: text("symbol").notNull(),
  name: text("name").notNull(),
  marketCapRank: integer("market_cap_rank").notNull(),
  refreshedAt: timestamp("refreshed_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * What each model was actually asked to do today, counted from the usage the
 * provider reported rather than from an estimate. The registry reads this to
 * decide when a model has spent its daily allowance.
 */
export const modelUsage = pgTable(
  "model_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // A plain string both ways. Postgres stores the right day either way, but a
    // driver handing back a JS Date builds it at local midnight, so east of
    // London the value reads as the previous day the moment anyone formats it.
    day: date("day", { mode: "string" }).notNull(),
    model: text("model").notNull(),
    requests: integer("requests").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
  },
  (table) => [unique("model_usage_day_model_unique").on(table.day, table.model)],
);

export type ConversationRow = typeof conversations.$inferSelect;
export type MessageRow = typeof messages.$inferSelect;
export type SupportedCoinRow = typeof supportedCoins.$inferSelect;
export type ModelUsageRow = typeof modelUsage.$inferSelect;
export type AnalysisRow = typeof analyses.$inferSelect;
export type NewAnalysisRow = typeof analyses.$inferInsert;
export type EvaluationRow = typeof evaluations.$inferSelect;
