// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";

import { getEnv } from "@/lib/env";
import * as schema from "@/lib/db/schema";
import { err, ok, type Result } from "@/lib/result";

export type Database = NeonHttpDatabase<typeof schema>;

export type DatabaseError = {
  readonly kind: "not_configured" | "query_failed";
  readonly message: string;
};

let cached: Database | undefined;

/**
 * Returns a Result rather than throwing, because "no database configured" is a
 * state sift is designed to survive: the analyse route still answers, it just
 * cannot remember what it said.
 *
 * The neon-http driver speaks over fetch rather than holding a socket, which is
 * what makes it usable from a serverless function that may be frozen between
 * requests.
 */
export function getDatabase(): Result<Database, DatabaseError> {
  if (cached) return ok(cached);

  let url: string | undefined;
  try {
    url = getEnv().DATABASE_URL;
  } catch {
    return err({ kind: "not_configured", message: "Environment is not configured correctly." });
  }

  if (!url) {
    return err({ kind: "not_configured", message: "DATABASE_URL is not set." });
  }

  cached = drizzle(url, { schema });
  return ok(cached);
}
