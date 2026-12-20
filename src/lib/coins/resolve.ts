// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
/**
 * Turning what somebody typed into a coin.
 *
 * Pure and database-free on purpose: the matching rules are the part worth
 * testing exhaustively, and they should not need a Postgres connection to
 * exercise. The caller supplies the list.
 */

export type Coin = {
  readonly id: string;
  readonly symbol: string;
  readonly name: string;
  readonly marketCapRank: number;
};

export type CoinQuery = {
  /** What the user meant to analyse. */
  readonly base: string;
  /** The currency they quoted it in, if they named one. Null when they did not. */
  readonly quote: string | null;
};

/**
 * Quote currencies that are close enough to a dollar for a directional call.
 *
 * sift analyses in USD. Someone asking for SOL/USDT wants the same answer, and
 * the reply says which currency was actually used rather than pretending USDT
 * and USD are the same thing.
 */
const DOLLAR_QUOTES = new Set(["usd", "usdt", "usdc", "dai", "busd", "tusd", "usde", "fdusd"]);

export function isDollarQuote(quote: string | null): boolean {
  return quote === null || DOLLAR_QUOTES.has(quote);
}

/**
 * Splits "sol usdt", "SOL/USDT" and "sol-usdt" into a base and a quote.
 *
 * A single token is never treated as a quote, or asking about USDT itself would
 * resolve to nothing. "solusdt" with no separator is handled by the resolver,
 * which can check whether the remainder is a real coin before believing a split.
 */
export function parseCoinQuery(input: string): CoinQuery {
  const tokens = input
    .toLowerCase()
    .split(/[\s/\-_,]+/)
    .map((token) => token.trim())
    .filter(Boolean);

  if (tokens.length === 0) return { base: "", quote: null };
  if (tokens.length === 1) return { base: tokens[0] ?? "", quote: null };

  const last = tokens.at(-1) ?? "";
  if (DOLLAR_QUOTES.has(last)) {
    return { base: tokens.slice(0, -1).join(" "), quote: last };
  }

  return { base: tokens.join(" "), quote: null };
}

/**
 * Finds the coin somebody meant, or nothing.
 *
 * Match order is exactness first: id, then symbol, then name. Anything looser
 * would let "eth" pull in a token whose name merely contains it, and a wrong
 * coin analysed confidently is worse than an honest "I do not know that one".
 *
 * Where several coins share a symbol, market cap rank breaks the tie. Someone
 * typing BTC means the one everybody means.
 */
export function resolveCoin(input: string, coins: readonly Coin[]): Coin | undefined {
  const { base } = parseCoinQuery(input);
  if (!base) return undefined;

  const direct = matchExact(base, coins);
  if (direct) return direct;

  // "solusdt" with no separator: only believe the split if what remains is a
  // real coin, so a name that happens to end in "usd" is not mangled.
  for (const quote of DOLLAR_QUOTES) {
    if (base.length > quote.length && base.endsWith(quote)) {
      const stripped = matchExact(base.slice(0, -quote.length), coins);
      if (stripped) return stripped;
    }
  }

  return undefined;
}

function matchExact(query: string, coins: readonly Coin[]): Coin | undefined {
  const needle = normalize(query);
  if (!needle) return undefined;

  const byId = coins.filter((coin) => normalize(coin.id) === needle);
  const bySymbol = coins.filter((coin) => normalize(coin.symbol) === needle);
  const byName = coins.filter((coin) => normalize(coin.name) === needle);

  return best(byId) ?? best(bySymbol) ?? best(byName);
}

function best(candidates: readonly Coin[]): Coin | undefined {
  if (candidates.length === 0) return undefined;
  return [...candidates].sort((a, b) => a.marketCapRank - b.marketCapRank)[0];
}

/** Lowercase alphanumerics, so "Bitcoin Cash", "bitcoin-cash" and "bitcoincash" agree. */
function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}
