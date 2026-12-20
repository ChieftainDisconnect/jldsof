// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
import { z } from "zod";

import { getEnv } from "@/lib/env";
import type { NewsBatch, NewsItem, NewsProvider } from "@/lib/providers/news";

const API_URL = "https://min-api.cryptocompare.com/data/v2/news/?lang=EN";
const REQUEST_TIMEOUT_MS = 8_000;
const SOURCE = "CryptoCompare";

const ResponseSchema = z.object({
  Data: z.array(
    z.object({
      title: z.string(),
      url: z.string(),
      /** Unix seconds. */
      published_on: z.number(),
      source_info: z.object({ name: z.string() }).optional(),
    }),
  ),
});

/**
 * The second implementation of NewsProvider, and the reason that interface
 * exists at all. Off unless NEWS_CRYPTOCOMPARE_ENABLED is "true": the RSS feeds
 * already cover the same ground for free, so this is a fallback, not a default.
 */
export const cryptoCompareNewsProvider: NewsProvider = {
  name: "cryptocompare",
  async fetchLatest(): Promise<NewsBatch> {
    let apiKey: string | undefined;
    try {
      apiKey = getEnv().CRYPTOCOMPARE_API_KEY;
    } catch {
      return failure("not_configured", "Environment is not configured correctly.");
    }

    if (!apiKey) {
      return failure("not_configured", "CRYPTOCOMPARE_API_KEY is not set.");
    }

    let response: Response;
    try {
      response = await fetch(API_URL, {
        headers: { authorization: `Apikey ${apiKey}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        cache: "no-store",
      });
    } catch (cause) {
      const timedOut = cause instanceof Error && cause.name === "TimeoutError";
      return failure(timedOut ? "timeout" : "network", "CryptoCompare did not respond.");
    }

    if (!response.ok) {
      return failure("bad_response", `CryptoCompare responded with ${response.status}.`);
    }

    const body: unknown = await response.json().catch(() => null);
    const parsed = ResponseSchema.safeParse(body);
    if (!parsed.success) {
      return failure("bad_response", "CryptoCompare response did not match the expected shape.");
    }

    const items: NewsItem[] = [];
    for (const entry of parsed.data.Data) {
      // zod accepts any finite number, and toISOString throws on a date outside
      // the representable range. Dropping the entry keeps a bad timestamp from
      // ending the whole request.
      const publishedAt = toIsoString(entry.published_on * 1000);
      if (!publishedAt) continue;

      items.push({
        title: entry.title,
        source: entry.source_info?.name ?? SOURCE,
        url: entry.url,
        publishedAt,
      });
    }

    return { items, errors: [] };
  },
};

function toIsoString(epochMs: number): string | undefined {
  const date = new Date(epochMs);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function failure(kind: "timeout" | "network" | "bad_response" | "not_configured", message: string): NewsBatch {
  return { items: [], errors: [{ source: SOURCE, kind, message }] };
}
