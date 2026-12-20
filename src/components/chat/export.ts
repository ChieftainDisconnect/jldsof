// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
import { dueAt, formatDue } from "@/components/chat/schedule";
import type { ChatMessage } from "@/components/chat/types";
import { formatPrice } from "@/lib/money";

/**
 * A conversation as Markdown.
 *
 * Pure, so the shape of an export can be checked without a browser. The point
 * of exporting an analysis is to keep the evidence, not the prose, so every
 * number the call rested on comes with it: the price at the time, what the news
 * covered, the levels, and when sift will mark its own homework.
 */
const DATE = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });

export function toMarkdown(title: string, messages: readonly ChatMessage[], now = new Date()): string {
  const lines: string[] = [`# ${title}`, "", `Exported from sift on ${DATE.format(now)}.`, ""];

  for (const message of messages) {
    if (message.role === "user") {
      lines.push("---", "", `**You**`, "", message.body, "");
      continue;
    }

    lines.push(`**sift**`, "", message.body, "");

    const result = message.result;
    if (!result) continue;

    const { analysis, market } = result;

    lines.push(
      `- Call: ${analysis.trend}, confidence ${analysis.confidence}`,
      `- Price when called: ${formatPrice(market.priceUsd)} (${formatChange(market.change24hPct)} over 24h)`,
      `- News: ${describeCoverage(result.newsCoverage, market.name)}`,
    );

    if (analysis.newsSentiment) {
      lines.push(
        `- Sentiment: ${analysis.newsSentiment.label} ${analysis.newsSentiment.score.toFixed(2)} across ${analysis.newsSentiment.headlineCount} headlines`,
      );
    }

    if (analysis.recentRange) {
      const { low, high, windowHours, zones } = analysis.recentRange;
      lines.push(`- Traded between ${formatPrice(low)} and ${formatPrice(high)} over ${windowHours} hours`);
      lines.push(
        ...zones.map(
          (zone) => `  - ${zone.hours}h between ${formatPrice(zone.low)} and ${formatPrice(zone.high)}`,
        ),
      );
    }

    lines.push("", analysis.summary, "");

    if (analysis.catalysts.length > 0) {
      lines.push("**Catalysts**", "", ...analysis.catalysts.map((item) => `- ${item}`), "");
    }
    if (analysis.risks.length > 0) {
      lines.push("**Risks**", "", ...analysis.risks.map((item) => `- ${item}`), "");
    }

    if (result.headlines.length > 0) {
      lines.push(
        "**Headlines used**",
        "",
        ...result.headlines.map((item) => `- [${item.title}](${item.url}) (${item.source})`),
        "",
      );
    }

    lines.push(verdictLine(message), "");
  }

  lines.push("---", "", "Research analysis, not financial advice. sift does not produce trading signals.");
  return lines.join("\n");
}

export function exportFilename(title: string, now = new Date()): string {
  const slug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 50) || "conversation";

  return `sift-${slug}-${now.toISOString().slice(0, 10)}.md`;
}

function verdictLine(message: ChatMessage): string {
  if (message.verdict) {
    const { directionCorrect, priceChangePct } = message.verdict;
    const moved = priceChangePct >= 0 ? "rose" : "fell";
    return `> Scored ${directionCorrect ? "correct" : "wrong"}: price ${moved} ${Math.abs(priceChangePct).toFixed(2)}%.`;
  }

  if (!message.analysisId) return "> Not recorded, so it will never be scored.";

  return `> Self-check due ${formatDue(dueAt(message.createdAt))}.`;
}

function describeCoverage(coverage: string, coinName: string): string {
  if (coverage === "coin") return `headlines about ${coinName}`;
  if (coverage === "market") return `nothing about ${coinName}, market-wide news only`;
  return "none available";
}

function formatChange(pct: number): string {
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`;
}
