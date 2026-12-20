// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
import { getEnv, isDev } from "@/lib/env";
import type { Analysis } from "@/lib/pipeline/analysis-schema";
import { estimateCostUsd, type ModelCall } from "@/lib/pipeline/cost";
import { extractNewsFacts } from "@/lib/pipeline/extract-news";
import { selectNews, type NewsCoverage, type NewsSelection } from "@/lib/pipeline/news-selection";
import { computeRecentRange } from "@/lib/pipeline/price-range";
import { runSentimentStage } from "@/lib/pipeline/sentiment-stage";
import type { SentimentSummary } from "@/lib/pipeline/sentiment-summary";
import { synthesize, type SynthesisError } from "@/lib/pipeline/synthesize";
import {
  fetchMarketSnapshot,
  type MarketDataError,
  type MarketSnapshot,
  type StoredMarket,
} from "@/lib/providers/coingecko";
import type { Coin, CoinId } from "@/lib/providers/coins";
import type { NewsBatch, NewsError, NewsItem, NewsProvider } from "@/lib/providers/news";
import { cryptoCompareNewsProvider } from "@/lib/providers/news-cryptocompare";
import { rssNewsProvider } from "@/lib/providers/news-rss";
import { isSafeLink, sanitizeSource, sanitizeText } from "@/lib/security/untrusted";
import { err, ok, type Result } from "@/lib/result";

/** Enough context for the model without turning the prompt into a newspaper. */
const MAX_HEADLINES = 15;

/**
 * ok        the stage did its job
 * skipped   there was nothing for it to do, which is not a fault
 * degraded  the stage failed and the run continued with less evidence
 * failed    the stage failed and the run could not continue
 */
export type StageStatus = "ok" | "skipped" | "degraded" | "failed";

export type StageReport = {
  readonly name: string;
  readonly status: StageStatus;
  readonly ms: number;
  /**
   * Shown to whoever opens the debug panel and serialised into the response, so
   * it is always written here rather than passed through from a provider: an
   * upstream message can name a key, an endpoint or a prompt fragment.
   */
  readonly detail?: string;
  readonly tokens?: number;
};

/**
 * Told about each stage as it finishes, so a caller can show work happening
 * rather than a blank spinner for half a minute. Optional: nothing in the
 * pipeline depends on anyone listening.
 */
export type StageListener = (stage: StageReport) => void;

export type PipelineError =
  | { readonly stage: "market-data"; readonly cause: MarketDataError }
  | { readonly stage: "synthesis"; readonly cause: SynthesisError }
  /** Somebody pressed stop, or the reader went away. Not a fault. */
  | { readonly stage: "cancelled" };

export type PipelineResult = {
  readonly market: StoredMarket;
  readonly analysis: Analysis;
  readonly headlines: readonly NewsItem[];
  /** Whether those headlines are about this coin, about the market, or absent. */
  readonly newsCoverage: NewsCoverage;
  readonly newsBullets: readonly string[];
  readonly sentiment: SentimentSummary | null;
  /**
   * One entry per model call, because a run bills two different models at two
   * different rates. A single flat usage object would silently mean "synthesis
   * only" for some fields and "everything" for others, which is the kind of
   * figure that ends up in a README being wrong.
   */
  readonly calls: readonly ModelCall[];
  /**
   * Model switches worth telling the reader about, so a run that fell back to a
   * second-choice model does not look identical to one that did not.
   */
  readonly notices: readonly string[];
  readonly totalTokens: number | undefined;
  /** Null when any call could not be priced; see estimateCostUsd. */
  readonly costUsd: number | null;
  readonly stages: readonly StageReport[];
  readonly durationMs: number;
};

/**
 * The whole analysis, stage by stage. A plain async function on purpose: the
 * control flow is a straight line with two branches, and a graph library would
 * add a vocabulary to learn without removing a line.
 *
 * Only market data and synthesis can end the run. News, sentiment and extraction
 * each degrade to less evidence rather than to no answer.
 */
/**
 * The coin is resolved before this runs, not inside it. Resolution needs the
 * supported list and can fail in ways the pipeline has no answer for, so the
 * caller does that job and hands over something already known to be valid.
 */
export async function runPipeline(
  coin: Coin,
  onStage?: StageListener,
  signal?: AbortSignal,
): Promise<Result<PipelineResult, PipelineError>> {
  const startedAt = Date.now();
  const stages: StageReport[] = [];
  const coinId: CoinId = coin.id;

  // Recording and announcing are the same act, so a stage cannot be reported to
  // the reader and left out of the stored trace, or the reverse.
  const report = (stage: StageReport) => {
    stages.push(stage);
    onStage?.(stage);
  };

  // Stage 1: market data. No fallback, so a failure here ends the run.
  const marketStart = Date.now();
  const market = await fetchMarketSnapshot(coinId);
  if (!market.ok) {
    report({ name: "market-data", status: "failed", ms: since(marketStart), detail: market.error.kind });
    return err({ stage: "market-data", cause: market.error });
  }
  report({ name: "market-data", status: "ok", ms: since(marketStart) });

  if (signal?.aborted) return err({ stage: "cancelled" });

  // Stage 2: news.
  const newsStart = Date.now();
  const collected = await collectNews();
  const selection = selectNews(collected.items, coin, MAX_HEADLINES);
  const headlines = selection.items;
  report({
    name: "news",
    // Market-wide coverage is a real result, not a degradation: there simply was
    // no story about this coin today, which happens constantly outside the
    // majors and is not a fault of anything.
    status: selection.coverage === "none" ? (collected.errors.length > 0 ? "degraded" : "skipped") : "ok",
    ms: since(newsStart),
    detail: describeNews(selection, collected.errors, coin.name),
  });

  // Stages 3 and 4 both need only the headlines, so they run together. Their
  // reported times overlap and will not add up to the total, which is the point:
  // in sequence they put up to twenty seconds on a user-facing request.
  if (signal?.aborted) return err({ stage: "cancelled" });

  const [sentiment, extraction] = await Promise.all([
    runSentimentStage(headlines, undefined, signal),
    runExtractionStage(coin, headlines, signal),
  ]);
  report(sentiment.report);
  report(extraction.report);

  if (signal?.aborted) return err({ stage: "cancelled" });

  /*
   * Arithmetic over the hourly series, done before synthesis so the model reads
   * the bands as given facts rather than being asked to produce them. This is
   * what replaced the generated support and resistance prices.
   */
  const range = computeRecentRange(market.data.hourly);

  // Stage 5: synthesis. No fallback either.
  const synthesisStart = Date.now();
  const synthesised = await synthesize(
    {
      market: market.data,
      coverage: selection.coverage,
      bullets: extraction.bullets,
      headlines,
      sentiment: sentiment.summary,
      range,
    },
    signal,
  );
  if (!synthesised.ok) {
    if (synthesised.error.kind === "cancelled") return err({ stage: "cancelled" });

    report({ name: "synthesis", status: "failed", ms: since(synthesisStart) });
    // The stage trace is the only record of what the earlier stages did, and a
    // failed run is exactly when it is worth having.
    logTrace(coinId, stages, since(startedAt));
    return err({ stage: "synthesis", cause: synthesised.error });
  }
  report({
    name: "synthesis",
    status: "ok",
    ms: since(synthesisStart),
    tokens: synthesised.data.totalTokens,
  });

  const analysis: Analysis = {
    ...synthesised.data.synthesis,
    newsSentiment: sentiment.summary
      ? {
          score: sentiment.summary.score,
          label: sentiment.summary.label,
          headlineCount: sentiment.summary.headlineCount,
        }
      : null,
    recentRange: range,
  };

  const durationMs = since(startedAt);
  logTrace(coinId, stages, durationMs);

  const calls: ModelCall[] = [
    {
      stage: "synthesis",
      model: synthesised.data.model,
      inputTokens: synthesised.data.inputTokens,
      outputTokens: synthesised.data.outputTokens,
      totalTokens: synthesised.data.totalTokens,
    },
  ];
  if (extraction.call) calls.unshift(extraction.call);
  // The fallback classifier spends tokens. Leaving it out of `calls` would
  // report a cost with a paid call missing from it.
  if (sentiment.call) calls.unshift(sentiment.call);

  return ok({
    market: toStoredMarket(market.data),
    analysis,
    headlines,
    newsCoverage: selection.coverage,
    newsBullets: extraction.bullets,
    sentiment: sentiment.summary,
    calls,
    notices: [...sentiment.notices, ...extraction.notices, ...synthesised.data.notices],
    totalTokens: sum(...calls.map((call) => call.totalTokens)),
    costUsd: estimateCostUsd(calls),
    stages,
    durationMs,
  });
}

/**
 * The snapshot minus its working data.
 *
 * Written out field by field rather than destructured, so the discarded key
 * does not have to be bound to a variable nobody reads. A field added to the
 * snapshot has to be added here to be stored, which is the right way round:
 * storing something is a decision.
 */
function toStoredMarket(snapshot: MarketSnapshot): StoredMarket {
  return {
    coinId: snapshot.coinId,
    symbol: snapshot.symbol,
    name: snapshot.name,
    priceUsd: snapshot.priceUsd,
    change24hPct: snapshot.change24hPct,
    volume24hUsd: snapshot.volume24hUsd,
    marketCapUsd: snapshot.marketCapUsd,
    series7d: snapshot.series7d,
    fetchedAt: snapshot.fetchedAt,
  };
}

function logTrace(coinId: string, stages: readonly StageReport[], durationMs: number): void {
  if (!isDev) return;
  const trace = stages.map((stage) => `${stage.name}=${stage.status}/${stage.ms}ms`).join(" ");
  console.info(`[sift] ${coinId}: ${trace} total=${durationMs}ms`);
}

/** RSS always runs. CryptoCompare joins it only when it has been switched on. */
async function collectNews(): Promise<NewsBatch> {
  const providers: NewsProvider[] = [rssNewsProvider];
  try {
    if (getEnv().NEWS_CRYPTOCOMPARE_ENABLED) providers.push(cryptoCompareNewsProvider);
  } catch {
    // A broken environment surfaces in the stages that actually need a key.
  }

  // allSettled, not all. A provider is contracted to return its errors rather
  // than throw; this stage has to survive one that breaks its own contract
  // instead of turning a degradable failure into a dead request.
  const settled = await Promise.allSettled(providers.map((provider) => provider.fetchLatest()));

  const items: NewsItem[] = [];
  const errors: NewsError[] = [];

  settled.forEach((outcome, index) => {
    const name = providers[index]?.name ?? "news";
    if (outcome.status === "fulfilled") {
      items.push(...outcome.value.items);
      errors.push(...outcome.value.errors);
      return;
    }
    console.error(`[sift] news provider ${name} threw:`, outcome.reason);
    errors.push({ source: name, kind: "bad_response", message: `${name} failed unexpectedly.` });
  });

  return { items: items.map(clean).filter((item) => item !== null), errors };
}

/**
 * Every headline, cleaned once, at the only door it can come through.
 *
 * Sanitising at ingestion rather than at each prompt is the difference between
 * one place to get right and four places to remember. An item whose link is not
 * http(s) is dropped rather than cleaned: the card renders that link as an
 * href, so a javascript: URL there is cross-site scripting with no model
 * involved anywhere, and a news item without a usable link is worth nothing.
 */
function clean(item: NewsItem): NewsItem | null {
  const title = sanitizeText(item.title);
  if (!title || !isSafeLink(item.url)) return null;

  return { ...item, title, source: sanitizeSource(item.source) };
}

async function runExtractionStage(
  coin: Coin,
  headlines: readonly NewsItem[],
  signal?: AbortSignal,
): Promise<{
  report: StageReport;
  bullets: readonly string[];
  call: ModelCall | null;
  notices: readonly string[];
}> {
  const start = Date.now();

  if (headlines.length === 0) {
    return {
      report: {
        name: "extraction",
        status: "skipped",
        ms: since(start),
        detail: "No headlines to extract from.",
      },
      bullets: [],
      call: null,
      notices: [],
    };
  }

  const extracted = await extractNewsFacts(coin.name, headlines, signal);
  if (!extracted.ok) {
    // The provider's message can carry a key, an endpoint or a prompt fragment,
    // and this detail is serialised into a 200 response. It stays in the log.
    console.error(`[sift] extraction failed: ${extracted.error}`);
    return {
      report: {
        name: "extraction",
        status: "degraded",
        ms: since(start),
        // Synthesis falls back to the raw headlines, so this costs clarity
        // rather than evidence.
        detail: "The model did not return usable bullets; synthesis read the raw headlines.",
      },
      bullets: [],
      call: null,
      notices: [],
    };
  }

  return {
    notices: extracted.data.notices,
    report: {
      name: "extraction",
      status: "ok",
      ms: since(start),
      detail: extracted.data.cached ? "Reused cached bullets; no model call." : undefined,
      tokens: extracted.data.totalTokens,
    },
    bullets: extracted.data.bullets,
    // No call means no cost: a cache hit did not bill anything, and inventing a
    // priced call for it would report a saving as a charge.
    call: extracted.data.cached
      ? null
      : {
          stage: "extraction",
          model: extracted.data.model ?? "cache",
          inputTokens: extracted.data.inputTokens,
          outputTokens: extracted.data.outputTokens,
          totalTokens: extracted.data.totalTokens,
        },
  };
}

function describeNews(
  selection: NewsSelection,
  errors: ReadonlyArray<{ source: string }>,
  coinName: string,
): string {
  const parts: string[] = [];

  if (selection.coverage === "coin") {
    parts.push(`${selection.items.length} headlines about ${coinName}`);
  } else if (selection.coverage === "market") {
    parts.push(`no ${coinName} headlines today; using ${selection.items.length} market-wide`);
  } else {
    parts.push("no headlines available");
  }

  if (errors.length > 0) parts.push(`sources down: ${errors.map((error) => error.source).join(", ")}`);
  return parts.join("; ");
}

function since(start: number): number {
  return Date.now() - start;
}

function sum(...values: ReadonlyArray<number | undefined>): number | undefined {
  const known = values.filter((value): value is number => value !== undefined);
  return known.length === 0 ? undefined : known.reduce((total, value) => total + value, 0);
}
