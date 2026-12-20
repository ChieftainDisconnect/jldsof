import { ArrowLeft, Target } from "lucide-react";
import Link from "next/link";

import { AccuracyChart } from "@/components/accuracy-chart";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { countAnalyses, countScoredCalls, listScoredCalls, oldestPendingAnalysis } from "@/lib/db/queries";
import { getEnv } from "@/lib/env";
import { bucketByDay, summarizeAccuracy, windowStart, type Tally } from "@/lib/eval/accuracy";
import { listSupportedCoins } from "@/lib/coins/supported";

// The numbers change whenever the cron runs, so nothing here may be prerendered.
export const dynamic = "force-dynamic";

const WINDOW_DAYS = 30;

const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });

export default async function TrackRecordPage() {
  // The query is scoped to the window the page draws, so the bars, the headline
  // and the breakdowns are all computed from exactly the same rows.
  const since = windowStart(WINDOW_DAYS);

  const [scored, total, scoredEver, pendingSince] = await Promise.all([
    listScoredCalls(since),
    countAnalyses(),
    countScoredCalls(),
    oldestPendingAnalysis(),
  ]);
  const horizonDays = readHorizonDays();

  if (!scored.ok) {
    return (
      <Shell>
        <Empty>
          {scored.error.kind === "not_configured"
            ? "No database is configured, so there is no track record to show yet."
            : "The track record could not be read right now."}
        </Empty>
      </Shell>
    );
  }

  const summary = summarizeAccuracy(scored.data);
  const buckets = bucketByDay(scored.data, WINDOW_DAYS);
  const everScored = scoredEver.ok ? scoredEver.data : summary.overall.total;

  // Fetched only when there is something to label. The coin list refreshes
  // itself from CoinGecko when stale, and a page with no rows to name should
  // not reach across the network to find that out.
  const coins = summary.overall.total > 0 ? await listSupportedCoins() : null;
  const symbols = new Map(coins?.ok ? coins.data.map((coin) => [coin.id, coin.symbol.toUpperCase()]) : []);

  return (
    <Shell>
      {summary.overall.total === 0 ? (
        <NotYet
          analysisCount={total.ok ? total.data : 0}
          scoredEver={everScored}
          pendingSince={pendingSince.ok ? pendingSince.data : null}
          horizonDays={horizonDays}
          windowDays={WINDOW_DAYS}
        />
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardDescription>Directional accuracy, last {WINDOW_DAYS} days</CardDescription>
              <CardTitle className="text-4xl tabular-nums">{summary.overall.accuracyPct}%</CardTitle>
              <CardDescription>
                {summary.overall.correct} correct out of {summary.overall.total} scored{" "}
                {summary.overall.total === 1 ? "call" : "calls"}. A coin flip scores 50%.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              <AccuracyChart buckets={buckets} />
              <Separator />
              <Confidence
                whenCorrect={summary.averageConfidence.whenCorrect}
                whenIncorrect={summary.averageConfidence.whenIncorrect}
              />
            </CardContent>
          </Card>

          <div className="grid gap-6 sm:grid-cols-2">
            <Breakdown
              title="By coin"
              rows={summary.byCoin.map((row) => ({
                label: symbols.get(row.coinId) ?? row.coinId,
                ...row,
              }))}
            />
            <Breakdown
              title="By call"
              rows={summary.byTrend.map((row) => ({ label: row.trend, ...row }))}
            />
          </div>
        </>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 px-6 py-16">
      <header className="flex flex-col gap-5">
        {/*
          Above the heading rather than under the paragraph, and shaped like the
          buttons in the sidebar it came from. The way out of a page belongs
          where somebody looks first, not at the end of the text they came to
          read.
        */}
        <Link
          href="/"
          className="border-border hover:border-primary/50 hover:bg-muted flex w-fit items-center gap-2 rounded-xl border px-3 py-2 text-[13px] font-medium transition-colors"
        >
          <ArrowLeft className="text-primary size-4 shrink-0" aria-hidden />
          Back to the chat
        </Link>

        <div className="flex flex-col gap-2">
          <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
            <Target className="text-primary size-6" aria-hidden />
            Track record
          </h1>
          <p className="text-muted-foreground text-sm">
            Every call sift makes is stored and scored against what the price actually did. This is
            the result, including the parts that are unflattering.
          </p>
        </div>
      </header>

      <main className="flex flex-1 flex-col gap-6">{children}</main>

      <footer className="text-muted-foreground border-t pt-6 text-xs">
        Research analysis, not financial advice. sift does not produce trading signals.
      </footer>
    </div>
  );
}

/**
 * The honest empty state. A dashboard that shows nothing and explains nothing
 * reads as broken; this says how many calls exist and when the first verdict
 * is due.
 */
function NotYet({
  analysisCount,
  scoredEver,
  pendingSince,
  horizonDays,
  windowDays,
}: {
  analysisCount: number;
  scoredEver: number;
  pendingSince: Date | null;
  horizonDays: number;
  windowDays: number;
}) {
  const due = pendingSince ? new Date(pendingSince.getTime() + horizonDays * 24 * 60 * 60 * 1000) : null;
  const overdue = isOverdue(due);

  // Scored calls that exist but all fall outside the window is a different
  // situation from never having scored anything, and says so.
  const quiet = scoredEver > 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{quiet ? `No scored calls in the last ${windowDays} days` : "No scored calls yet"}</CardTitle>
        <CardDescription>
          sift has made {analysisCount} {analysisCount === 1 ? "call" : "calls"} in total
          {quiet ? `, ${scoredEver} of them scored` : ""}.{" "}
          {quiet
            ? "None of them fall inside this window."
            : overdue
              ? "The first verdict is already due, which means the evaluation job has not run."
              : due
                ? `The first verdict lands on ${when.format(due)}, ${horizonDays} days after the call was made.`
                : `Verdicts appear ${horizonDays} days after a call is made.`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground text-sm">
          Nothing is estimated in the meantime. An accuracy figure before there are outcomes to count
          would be a guess dressed as a measurement.
        </p>
      </CardContent>
    </Card>
  );
}

/**
 * A verdict date already in the past means the evaluation job has not run, not
 * that the reader should keep waiting for a day that has been and gone. Kept
 * out of the component body because reading the clock during render is not pure.
 */
function isOverdue(due: Date | null): boolean {
  return due !== null && due.getTime() <= Date.now();
}

function Confidence({ whenCorrect, whenIncorrect }: { whenCorrect: number | null; whenIncorrect: number | null }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
        Average confidence
      </h2>
      <div className="flex flex-wrap gap-6 text-sm">
        <span>
          When right: <span className="tabular-nums">{whenCorrect ?? "n/a"}</span>
        </span>
        <span>
          When wrong: <span className="tabular-nums">{whenIncorrect ?? "n/a"}</span>
        </span>
      </div>
      <p className="text-muted-foreground text-xs">
        Two numbers close together mean the confidence score carries no information, which is worth
        knowing about your own agent.
      </p>
    </section>
  );
}

function Breakdown({ title, rows }: { title: string; rows: ReadonlyArray<{ label: string } & Tally> }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{title === "By coin" ? "Coin" : "Call"}</TableHead>
              <TableHead className="text-right">Scored</TableHead>
              <TableHead className="text-right">Accuracy</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.label}>
                <TableCell className="capitalize">{row.label}</TableCell>
                <TableCell className="text-right tabular-nums">{row.total}</TableCell>
                <TableCell className="text-right">
                  <Badge variant={(row.accuracyPct ?? 0) >= 50 ? "default" : "destructive"}>
                    {row.accuracyPct}%
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-muted-foreground rounded-xl border p-6 text-sm">{children}</p>;
}

function readHorizonDays(): number {
  try {
    return getEnv().EVAL_HORIZON_DAYS;
  } catch {
    return 3;
  }
}
