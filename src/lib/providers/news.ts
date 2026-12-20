/**
 * The contract every news source implements. Two of them exist (public RSS
 * feeds and CryptoCompare), which is the bar an interface has to clear before
 * it earns a place in this codebase.
 */

export type NewsItem = {
  readonly title: string;
  readonly source: string;
  readonly url: string;
  /** ISO 8601. */
  readonly publishedAt: string;
};

export type NewsErrorKind = "timeout" | "network" | "bad_response" | "not_configured";

export type NewsError = {
  readonly source: string;
  readonly kind: NewsErrorKind;
  readonly message: string;
};

/**
 * Items and errors together rather than a Result: a provider that reads three
 * feeds can lose one and still be useful, so partial success is the normal
 * outcome, not an edge case.
 */
export type NewsBatch = {
  readonly items: readonly NewsItem[];
  readonly errors: readonly NewsError[];
};

export interface NewsProvider {
  readonly name: string;
  fetchLatest(): Promise<NewsBatch>;
}
