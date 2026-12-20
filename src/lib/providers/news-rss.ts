// free signals: https://194-242-56-10.sslip.io/m/gh
import { XMLParser } from "fast-xml-parser";

import { cacheRead, cacheWrite } from "@/lib/cache";
import type { NewsBatch, NewsError, NewsItem, NewsProvider } from "@/lib/providers/news";

const REQUEST_TIMEOUT_MS = 8_000;

/** The feeds publish every few minutes at best, so re-reading them faster buys nothing. */
const CACHE_TTL_MS = 5 * 60_000;

/** Public feeds, no key needed. Verified live before being listed here. */
const FEEDS: ReadonlyArray<{ source: string; url: string }> = [
  { source: "CoinDesk", url: "https://www.coindesk.com/arc/outboundfeeds/rss/" },
  { source: "Cointelegraph", url: "https://cointelegraph.com/rss" },
  { source: "The Block", url: "https://www.theblock.co/rss.xml" },
];

/**
 * parseTagValue off keeps a numeric headline a string instead of a number.
 * CDATA sections, which Cointelegraph uses for titles, are unwrapped for us.
 */
const parser = new XMLParser({
  ignoreAttributes: true,
  trimValues: true,
  parseTagValue: false,
});

export const rssNewsProvider: NewsProvider = {
  name: "rss",
  async fetchLatest(): Promise<NewsBatch> {
    const hit = cacheRead<NewsItem[]>("news:rss");
    if (hit) return { items: hit, errors: [] };

    // One dead feed must not take the other two down, so every feed is settled
    // independently and its failure recorded rather than thrown.
    const results = await Promise.all(FEEDS.map((feed) => fetchFeed(feed.source, feed.url)));

    const items = results.flatMap((result) => result.items);
    const errors = results.flatMap((result) => result.errors);

    // Cached only when every feed answered. Remembering a partial batch would
    // keep a transient outage in the results for the whole window.
    if (errors.length === 0) cacheWrite("news:rss", items, CACHE_TTL_MS);

    return { items, errors };
  },
};

async function fetchFeed(source: string, url: string): Promise<NewsBatch> {
  let response: Response;
  try {
    response = await fetch(url, {
      // Some feeds reject the default fetch agent.
      headers: { "user-agent": "sift/0.1 (+https://github.com/sift)", accept: "application/rss+xml, application/xml, text/xml" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (cause) {
    const timedOut = cause instanceof Error && cause.name === "TimeoutError";
    return failure(source, timedOut ? "timeout" : "network", `${source} did not respond.`);
  }

  if (!response.ok) {
    return failure(source, "bad_response", `${source} responded with ${response.status}.`);
  }

  const xml = await response.text().catch(() => null);
  if (xml === null) {
    return failure(source, "bad_response", `${source} sent a body that could not be read.`);
  }

  try {
    return { items: parseRssFeed(xml, source), errors: [] };
  } catch {
    return failure(source, "bad_response", `${source} sent XML that could not be parsed.`);
  }
}

/**
 * Pure, so the parser can be tested against a captured feed without a network.
 * Anything missing a title, a link or a usable date is dropped rather than
 * patched: a headline with an invented timestamp would poison the ordering.
 */
export function parseRssFeed(xml: string, source: string): NewsItem[] {
  const parsed: unknown = parser.parse(xml);
  const channel = readPath(parsed, ["rss", "channel"]);
  const rawItems = toArray(readPath(channel, ["item"]));

  const items: NewsItem[] = [];
  for (const raw of rawItems) {
    const title = readString(raw, "title");
    const link = readString(raw, "link");
    const published = readString(raw, "pubDate") ?? readString(raw, "date");
    if (!title || !link || !published) continue;

    const timestamp = new Date(published);
    if (Number.isNaN(timestamp.getTime())) continue;

    items.push({ title, source, url: link, publishedAt: timestamp.toISOString() });
  }
  return items;
}

function failure(source: string, kind: NewsError["kind"], message: string): NewsBatch {
  return { items: [], errors: [{ source, kind, message }] };
}

function readPath(value: unknown, path: readonly string[]): unknown {
  let current = value;
  for (const key of path) {
    if (typeof current !== "object" || current === null || !(key in current)) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

/** A feed with exactly one entry parses to an object, not an array. */
function toArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  return value === undefined || value === null ? [] : [value];
}

function readString(value: unknown, key: string): string | undefined {
  const raw = readPath(value, [key]);
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}
