// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
import { timingSafeEqual } from "node:crypto";

import { NextResponse } from "next/server";

import {
  EVALUATION_BATCH_SIZE,
  findAnalysesDueForEvaluation,
  storeEvaluation,
  storeFailureNote,
} from "@/lib/db/queries";
import { getEnv } from "@/lib/env";
import { writePostMortem } from "@/lib/eval/post-mortem";
import { judge } from "@/lib/eval/score";
import { listSupportedCoins } from "@/lib/coins/supported";
import { fetchMarketSnapshot } from "@/lib/providers/coingecko";
import type { CoinId } from "@/lib/providers/coins";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * A backlog of twenty five rows, each needing at most one price lookup per coin,
 * finishes well inside this. Stated rather than inherited so the ceiling is
 * visible next to the loop it applies to.
 */
export const maxDuration = 120;

/**
 * The self-evaluation loop. Vercel Cron calls this daily; it finds analyses old
 * enough to judge, asks CoinGecko what the price actually did, and records the
 * verdict.
 *
 * Nothing here decides what "correct" means. That lives in src/lib/eval/score.ts
 * and is fixed in advance, because a scoring rule written after seeing the
 * results is not a measurement.
 */
export async function GET(request: Request): Promise<Response> {
  const env = readEnv();
  if (!env) {
    return NextResponse.json({ error: "sift is not configured correctly." }, { status: 500 });
  }

  if (!isAuthorized(request, env.CRON_SECRET)) {
    return NextResponse.json({ error: "Not authorized." }, { status: 401 });
  }

  const due = await findAnalysesDueForEvaluation(env.EVAL_HORIZON_DAYS);
  if (!due.ok) {
    console.error(`[sift] eval could not read due analyses: ${due.error.message}`);
    return NextResponse.json({ error: "Could not read the analyses." }, { status: 503 });
  }

  // One price lookup per coin, not per analysis: a backlog of thirty bitcoin
  // calls is still one question to CoinGecko. Failures are cached too, or a
  // single unreachable coin costs one slow request per row in the batch.
  const prices = new Map<CoinId, number | null>();
  const coinNames = await coinNameLookup();
  let scored = 0;
  let alreadyScored = 0;
  let skipped = 0;
  let reflected = 0;

  for (const analysis of due.data) {
    const price = await priceFor(analysis.coinId, prices);
    if (price === null) {
      // Leaving it unscored is the right failure: the row stays due and the next
      // run picks it up, whereas a guessed price would be recorded as fact.
      skipped += 1;
      continue;
    }

    const verdict = judge(analysis.trend, analysis.priceAtAnalysis, price, env.EVAL_NEUTRAL_THRESHOLD_PCT);
    if (!verdict) {
      console.error(`[sift] eval cannot score ${analysis.id}: prices are not comparable.`);
      skipped += 1;
      continue;
    }

    // The real gap, not the configured one. A row waits for the next cron tick
    // after it comes due, and waits longer after an outage, so recording the
    // target here would put a number in the permanent record that is not true.
    const heldDays = (Date.now() - analysis.createdAt.getTime()) / MS_PER_DAY;

    const stored = await storeEvaluation({
      analysisId: analysis.id,
      priceAtEvaluation: price,
      priceChangePct: verdict.priceChangePct,
      directionCorrect: verdict.directionCorrect,
      notes: `scored after ${heldDays.toFixed(2)}d (target ${env.EVAL_HORIZON_DAYS}d), neutral threshold ${env.EVAL_NEUTRAL_THRESHOLD_PCT}%`,
    });

    if (!stored.ok) {
      console.error(`[sift] eval could not store ${analysis.id}: ${stored.error.message}`);
      skipped += 1;
      continue;
    }

    // A no-op insert means another run got there first, which is the idempotency
    // working rather than a failure. Counted separately so the two are not
    // indistinguishable in the output.
    if (!stored.data) {
      alreadyScored += 1;
      continue;
    }

    scored += 1;

    // Only wrong calls, and only after the verdict is safely written. A
    // reflection is worth one cheap sentence; it is not worth risking the row
    // that records what actually happened.
    if (!verdict.directionCorrect) {
      const note = await writePostMortem({
        coinName: coinNames.get(analysis.coinId) ?? analysis.coinId,
        analysis: analysis.analysis,
        priceAtAnalysis: analysis.priceAtAnalysis,
        priceAtEvaluation: price,
        priceChangePct: verdict.priceChangePct,
        heldDays,
      });

      if (note) {
        await storeFailureNote(analysis.id, note);
        reflected += 1;
      }
    }
  }

  if (skipped > 0) {
    // Worth watching: the batch is the oldest rows first, so rows that can never
    // be priced would sit at the head of every run. Nothing here retires them,
    // and skipped === batch is the signal that something needs a human.
    console.error(`[sift] eval skipped ${skipped} of ${due.data.length} analyses in this batch.`);
  }

  return NextResponse.json({
    /** Capped at the batch size, so batch === batchLimit means there is more waiting. */
    batch: due.data.length,
    batchLimit: EVALUATION_BATCH_SIZE,
    scored,
    alreadyScored,
    skipped,
    reflected,
    horizonDays: env.EVAL_HORIZON_DAYS,
    neutralThresholdPct: env.EVAL_NEUTRAL_THRESHOLD_PCT,
  });
}

/** Names for the post-mortem prompt, so it reads "Solana" rather than "solana". */
async function coinNameLookup(): Promise<Map<string, string>> {
  const coins = await listSupportedCoins();
  return new Map(coins.ok ? coins.data.map((coin) => [coin.id, coin.name]) : []);
}

function readEnv() {
  try {
    const env = getEnv();
    // No secret means no endpoint. Defaulting to open would expose a route that
    // spends CoinGecko quota and writes to the track record.
    if (!env.CRON_SECRET) return null;
    return {
      CRON_SECRET: env.CRON_SECRET,
      EVAL_HORIZON_DAYS: env.EVAL_HORIZON_DAYS,
      EVAL_NEUTRAL_THRESHOLD_PCT: env.EVAL_NEUTRAL_THRESHOLD_PCT,
    };
  } catch {
    return null;
  }
}

/** Vercel Cron sends the secret as a bearer token. */
function isAuthorized(request: Request, secret: string): boolean {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return false;
  return safeEqual(header.slice("Bearer ".length), secret);
}

/**
 * Constant time: a plain === leaks the length of the matching prefix through
 * timing, which is enough to recover a secret one character at a time.
 */
function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

async function priceFor(coinId: CoinId, cache: Map<CoinId, number | null>): Promise<number | null> {
  const cached = cache.get(coinId);
  if (cached !== undefined) return cached;

  const snapshot = await fetchMarketSnapshot(coinId);
  if (!snapshot.ok) {
    console.error(`[sift] eval could not price ${coinId}: ${snapshot.error.kind}`);
    cache.set(coinId, null);
    return null;
  }

  cache.set(coinId, snapshot.data.priceUsd);
  return snapshot.data.priceUsd;
}
