// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
import type { NewsItem } from "@/lib/providers/news";
import type { Coin } from "@/lib/coins/resolve";

/** Two headlines counted as the same story once three quarters of their words match. */
const SIMILARITY_THRESHOLD = 0.75;

/**
 * Strips case, punctuation and accents so that "Bitcoin's ETF inflows" and
 * "Bitcoin ETF inflows" compare as the same words.
 */
export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    // Combining marks are stripped before punctuation, not with it. Replacing
    // them with a space would split "Zurich" from "Zürich" into two words and
    // defeat the very comparison this function exists for.
    .replace(/\p{M}+/gu, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Whether a headline is about this coin.
 *
 * Two rules, because a single one gets it wrong in opposite directions once the
 * list is a hundred coins rather than three.
 *
 * The name is matched as a phrase. Comparing single tokens meant "Bitcoin Cash"
 * could never match its own name, since no one word equals it, and the coin was
 * left relying on its ticker alone.
 *
 * The ticker is matched case-sensitively in upper case. Harmony's symbol is ONE,
 * so a lower-case token match made "Only one thing matters for ETFs" a Harmony
 * story. Tickers are written in capitals by convention and ordinary words are
 * not, which separates the two without keeping a list of English words that
 * happen to be symbols.
 */
export function isRelevant(title: string, coin: Coin): boolean {
  return mentionsName(title, coin.name) || mentionsTicker(title, coin.symbol);
}

/** Phrase containment over normalised words, so punctuation and case do not matter. */
function mentionsName(title: string, name: string): boolean {
  const needle = normalizeTitle(name);
  if (!needle) return false;

  const haystack = ` ${normalizeTitle(title)} `;
  return haystack.includes(` ${needle} `);
}

function mentionsTicker(title: string, symbol: string): boolean {
  const ticker = symbol.toUpperCase();
  if (!/^[A-Z0-9]{2,}$/.test(ticker)) return false;

  // A headline shouted entirely in capitals carries no signal about which of
  // its words is a ticker, so the name is the only evidence left.
  if (isAllCaps(title)) return false;

  // Optional $ prefix, and no letter or digit either side, so BTC does not
  // match inside BTCUSD.
  return new RegExp(String.raw`(?<![A-Za-z0-9])\$?${ticker}(?![A-Za-z0-9])`).test(title);
}

function isAllCaps(title: string): boolean {
  const letters = title.replace(/[^A-Za-z]/g, "");
  return letters.length > 0 && letters === letters.toUpperCase();
}

/**
 * The same story is syndicated across all three feeds with slightly different
 * wording, so exact matching is not enough. Jaccard over the word sets is crude
 * but it needs no dependency and it is easy to reason about when it misfires.
 *
 * ponytail: O(n squared) over the roughly forty headlines a run collects. If the
 * feed list ever grows past a few hundred, bucket by first word before comparing.
 */
export function dedupe(items: readonly NewsItem[]): NewsItem[] {
  const kept: Array<{ item: NewsItem; words: Set<string> }> = [];

  for (const item of items) {
    const words = new Set(normalizeTitle(item.title).split(" ").filter(Boolean));
    if (words.size === 0) continue;
    if (kept.some((seen) => similarity(words, seen.words) >= SIMILARITY_THRESHOLD)) continue;
    kept.push({ item, words });
  }

  return kept.map((entry) => entry.item);
}

/**
 * How much the news actually says about this particular coin.
 *
 * There is no free news source that covers a hundred assets individually. The
 * three feeds sift reads are general crypto press, and coin number seventy-eight
 * frequently has no story on a given day. That is a true and ordinary state, not
 * a fault, and the three levels exist so it can be reported as one.
 */
export type NewsCoverage = "coin" | "market" | "none";

export type NewsSelection = {
  readonly items: NewsItem[];
  readonly coverage: NewsCoverage;
};

/**
 * Filter, then sort, then dedupe, then cap. Sorting before dedupe is what makes
 * the newest copy of a syndicated story the one that survives.
 *
 * When nothing names the coin, the general feed is returned instead and marked
 * as market-wide. Synthesis is told which it got, so a call made on nobody's
 * news in particular carries lower confidence rather than the same confidence
 * with worse evidence behind it.
 */
export function selectNews(items: readonly NewsItem[], coin: Coin, limit: number): NewsSelection {
  const newestFirst = [...items].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));

  const aboutTheCoin = dedupe(newestFirst.filter((item) => isRelevant(item.title, coin))).slice(0, limit);
  if (aboutTheCoin.length > 0) return { items: aboutTheCoin, coverage: "coin" };

  const marketWide = dedupe(newestFirst).slice(0, limit);
  if (marketWide.length > 0) return { items: marketWide, coverage: "market" };

  return { items: [], coverage: "none" };
}

function similarity(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let shared = 0;
  for (const word of a) {
    if (b.has(word)) shared += 1;
  }
  const union = a.size + b.size - shared;
  return union === 0 ? 0 : shared / union;
}
