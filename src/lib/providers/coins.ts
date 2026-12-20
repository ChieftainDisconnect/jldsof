// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
/**
 * The coin vocabulary the rest of the app speaks.
 *
 * Phase 5 replaced a hardcoded three-coin allowlist with the top hundred by
 * market cap, refreshed daily. That moves validation from the type system to
 * runtime: a CoinId is now any string that the supported list recognises, and
 * `src/lib/coins/supported.ts` is the only thing that can say whether it does.
 *
 * The allowlist existed to stop the analyse endpoint being an open proxy for
 * arbitrary CoinGecko queries. That job did not go away, it moved: the stored
 * list is the guard now, and nothing reaches a provider without passing it.
 */
export type { Coin } from "@/lib/coins/resolve";

/** A CoinGecko coin id. Valid only once the supported list has recognised it. */
export type CoinId = string;
