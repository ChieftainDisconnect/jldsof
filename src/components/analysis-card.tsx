// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
"use client";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import type { Analysis, SentimentLabel, Trend } from "@/lib/pipeline/analysis-schema";
import type { PipelineResult, StageReport } from "@/lib/pipeline/run-pipeline";
import { formatPrice } from "@/lib/money";

/** Bearish reads as destructive because that is what the token means here, not as decoration. */
const TREND_VARIANT: Record<Trend, "default" | "destructive" | "outline"> = {
  bullish: "default",
  bearish: "destructive",
  neutral: "outline",
};

/**
 * Sentiment is evidence, not the verdict. The accent belongs to the call itself
 * and to the self-check promise; a third blue competing with them made the card
 * read as three headlines instead of one.
 */
const SENTIMENT_VARIANT: Record<SentimentLabel, "secondary" | "destructive" | "outline"> = {
  positive: "secondary",
  negative: "destructive",
  neutral: "outline",
};

export function AnalysisCard({ result }: { result: PipelineResult }) {
  const { market, analysis } = result;
  const change = `${market.change24hPct >= 0 ? "+" : ""}${market.change24hPct.toFixed(2)}%`;
  // Three different situations used to render as one word. Only the last is a
  // fault: no news about this coin today is ordinary, market-wide news is a
  // weaker but real answer, and a classifier that did not respond is broken.
  const sentimentStage = result.stages.find((stage) => stage.name === "sentiment");
  const classifierFailed = sentimentStage?.status === "degraded";

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {market.name} <span className="text-muted-foreground font-normal">{market.symbol}</span>
        </CardTitle>
        <CardDescription>
          {formatPrice(market.priceUsd)} &middot; {change} over 24h
        </CardDescription>
        <CardAction>
          <Badge variant={TREND_VARIANT[analysis.trend]} className="capitalize">
            {analysis.trend}
          </Badge>
        </CardAction>
      </CardHeader>

      <CardContent className="flex flex-col gap-6">
        <Progress value={analysis.confidence}>
          <ProgressLabel className="text-muted-foreground text-sm">Confidence</ProgressLabel>
          <ProgressValue className="text-sm tabular-nums" />
        </Progress>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="text-muted-foreground">News</span>
          <NewsState
            coverage={result.newsCoverage}
            coinName={market.name}
            sentiment={analysis.newsSentiment}
            classifierFailed={classifierFailed}
          />
        </div>

        <TradedRange range={analysis.recentRange} />

        <p className="text-sm leading-relaxed">{analysis.summary}</p>

        <Bullets title="Catalysts" items={analysis.catalysts} empty="Nothing in the news points either way." />
        <Bullets title="Risks" items={analysis.risks} />

        {result.headlines.length > 0 && (
          <section className="flex flex-col gap-2">
            <SectionTitle>Headlines used</SectionTitle>
            <ul className="flex flex-col gap-1 text-sm">
              {result.headlines.slice(0, 5).map((item, index) => (
                // Index, not url: dedupe collapses on title similarity, so two
                // rewrites of one story can share a link and survive together.
                <li key={index} className="truncate">
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-foreground text-muted-foreground"
                  >
                    <span className="text-xs">{item.source}</span> &middot; {item.title}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        <Separator />

        <Collapsible className="flex flex-col gap-3">
          <CollapsibleTrigger className="text-muted-foreground hover:text-foreground w-fit text-xs">
            Pipeline detail
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-4">
            <StageTable stages={result.stages} totalMs={result.durationMs} />
            <p className="text-muted-foreground text-xs">
              {result.calls.map((call) => call.model).join(" → ")} &middot;{" "}
              {result.totalTokens ?? "?"} tokens &middot; {formatCost(result.costUsd)}
            </p>
            <pre className="bg-muted/40 overflow-x-auto rounded-lg p-3 font-mono text-xs">
              {JSON.stringify(result, null, 2)}
            </pre>
          </CollapsibleContent>
        </Collapsible>
      </CardContent>
    </Card>
  );
}

/**
 * What the news actually said, and how much of it was about this coin.
 *
 * The old card printed "Unavailable" whether the classifier had fallen over or
 * whether there simply was no story about this asset today. The second is the
 * ordinary case outside the majors, and calling it a failure was the card
 * telling a small lie about the system's health.
 */
function NewsState({
  coverage,
  coinName,
  sentiment,
  classifierFailed,
}: {
  coverage: PipelineResult["newsCoverage"];
  coinName: string;
  sentiment: PipelineResult["analysis"]["newsSentiment"];
  classifierFailed: boolean;
}) {
  if (coverage === "none") {
    return (
      <>
        <Badge variant="outline">No news</Badge>
        <span className="text-muted-foreground text-xs">
          nothing was published in the window, so this is a market-data call
        </span>
      </>
    );
  }

  const scope =
    coverage === "coin" ? (
      <Badge variant="secondary">About {coinName}</Badge>
    ) : (
      <Badge variant="outline">Market-wide only</Badge>
    );

  const note =
    coverage === "coin"
      ? null
      : `nothing today mentions ${coinName} by name, so this is general market context`;

  if (classifierFailed) {
    return (
      <>
        {scope}
        <Badge variant="outline">Sentiment unavailable</Badge>
        <span className="text-muted-foreground text-xs">the classifier did not answer for this run</span>
      </>
    );
  }

  return (
    <>
      {scope}
      {sentiment && (
        <Badge variant={SENTIMENT_VARIANT[sentiment.label]} className="capitalize">
          {sentiment.label} {sentiment.score.toFixed(2)}
        </Badge>
      )}
      <span className="text-muted-foreground text-xs">
        {note ??
          (sentiment
            ? `across ${sentiment.headlineCount} ${sentiment.headlineCount === 1 ? "headline" : "headlines"}, scored by FinBERT`
            : "")}
      </span>
    </>
  );
}

function StageTable({ stages, totalMs }: { stages: readonly StageReport[]; totalMs: number }) {
  return (
    <table className="w-full text-left text-xs tabular-nums">
      <thead className="text-muted-foreground">
        <tr>
          <th className="py-1 font-medium">Stage</th>
          <th className="py-1 font-medium">Status</th>
          <th className="py-1 text-right font-medium">Time</th>
          <th className="py-1 text-right font-medium">Tokens</th>
        </tr>
      </thead>
      <tbody>
        {stages.map((stage) => (
          <tr key={stage.name} className="border-border/60 border-t">
            <td className="py-1">{stage.name}</td>
            <td className="py-1">
              <span className={stage.status === "ok" ? "" : "text-muted-foreground"}>{stage.status}</span>
              {stage.detail && <span className="text-muted-foreground"> &middot; {stage.detail}</span>}
            </td>
            <td className="py-1 text-right">{stage.ms}ms</td>
            <td className="text-muted-foreground py-1 text-right">{stage.tokens ?? ""}</td>
          </tr>
        ))}
        <tr className="border-border border-t font-medium">
          <td className="py-1">total</td>
          <td />
          <td className="py-1 text-right">{totalMs}ms</td>
          <td />
        </tr>
      </tbody>
    </table>
  );
}

function Bullets({ title, items, empty }: { title: string; items: readonly string[]; empty?: string }) {
  if (items.length === 0 && !empty) return null;

  return (
    <section className="flex flex-col gap-2">
      <SectionTitle>{title}</SectionTitle>
      {items.length === 0 ? (
        <p className="text-muted-foreground text-sm">{empty}</p>
      ) : (
        <ul className="text-muted-foreground flex list-disc flex-col gap-1 pl-4 text-sm">
          {items.map((item, index) => (
            // Index keys: the model can repeat a line, and the list never reorders.
            <li key={index}>{item}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Where the price has been, not where somebody thinks it will stop.
 *
 * This used to be two columns headed Support and Resistance, filled with prices
 * the model produced from seven weekly points. It is measured now, and the
 * wording says what the measurement is: hours spent inside a band.
 */
function TradedRange({ range }: { range: Analysis["recentRange"] }) {
  // Null on a run with too little history, and on rows stored before this was
  // measured. Those rows carry the old generated levels, which are not worth
  // resurrecting under an honest heading.
  if (!range) return null;

  return (
    <section className="flex flex-col gap-2">
      <SectionTitle>Where it has traded</SectionTitle>
      <p className="text-sm tabular-nums">
        {formatPrice(range.low)} to {formatPrice(range.high)}
        <span className="text-muted-foreground"> over {range.windowHours} hours</span>
      </p>

      {range.zones.length > 0 && (
        <ul className="text-muted-foreground flex flex-col gap-1 text-sm">
          {range.zones.map((zone, index) => (
            <li key={index} className="tabular-nums">
              {zone.hours}h between {formatPrice(zone.low)} and {formatPrice(zone.high)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{children}</h3>
  );
}

/**
 * Fractions of a cent, so the usual currency formatter rounds every run to
 * $0.00. Four decimals keeps the figure meaningful without pretending to more
 * precision than the token counts support.
 */
function formatCost(costUsd: number | null): string {
  return costUsd === null ? "cost unknown" : `$${costUsd.toFixed(4)}`;
}
