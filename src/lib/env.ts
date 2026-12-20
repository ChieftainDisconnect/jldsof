// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
import { z } from "zod";

/**
 * The only module in the app that reads `process.env`. Everything else asks
 * this one, so a missing or malformed variable fails in a single place with a
 * readable message instead of surfacing as `undefined` deep inside a provider.
 */
/**
 * A variable present but empty is the same as absent. Without this, copying
 * .env.example and filling in only the keys you have leaves `DATABASE_URL=` set
 * to "", which fails `.min(1)` and takes the whole app down over a variable
 * that is meant to be optional.
 */
const blankAsMissing = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const optionalSecret = z.preprocess(blankAsMissing, z.string().min(1).optional());

const optionalNumber = (fallback: number) =>
  z.preprocess(blankAsMissing, z.coerce.number().positive().default(fallback));

const EnvSchema = z.object({
  // Required: synthesis is the one stage with no fallback.
  GOOGLE_GENERATIVE_AI_API_KEY: z.string().min(1),

  // CoinGecko answers without a key; the demo key only raises the rate limit.
  COINGECKO_API_KEY: optionalSecret,

  // Optional by design. Each of these powers a stage that degrades rather than
  // fails, so a missing key costs detail in the analysis, not the analysis.
  GROQ_API_KEY: optionalSecret,
  HF_TOKEN: optionalSecret,
  CRYPTOCOMPARE_API_KEY: optionalSecret,

  /**
   * Overrides the synthesis model. Exists because the Gemini free tier meters
   * 20 requests per day per model, so running dry is an operational event with
   * an operational fix: point at another Flash for the rest of the day. Price it
   * in cost.ts or the run reports its cost as unknown.
   */
  SYNTHESIS_MODEL: optionalSecret,

  /**
   * Per-model daily request limits, as JSON: {"gemini-3.6-flash":50}. One
   * variable rather than one per model, because model ids carry slashes and
   * dots and mangling those into env names is worse than parsing a little JSON.
   * Free-tier limits move, and a limit baked into a build cannot be corrected.
   */
  MODEL_DAILY_LIMITS: optionalSecret,

  // Secondary news source, off unless explicitly switched on.
  NEWS_CRYPTOCOMPARE_ENABLED: z
    .string()
    .optional()
    .transform((value) => value === "true"),

  // Neon, pooled. Optional so the analyse route still works without a database:
  // a run that cannot be stored is worth less, but it is not worth nothing.
  DATABASE_URL: optionalSecret,

  // Guards the evaluation endpoint. Without it the endpoint refuses to run at
  // all, rather than defaulting to open.
  CRON_SECRET: optionalSecret,

  // How long to wait before judging a call, and how flat "flat" is.
  EVAL_HORIZON_DAYS: optionalNumber(3),
  EVAL_NEUTRAL_THRESHOLD_PCT: optionalNumber(2),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | undefined;

/**
 * Parsed on first use rather than at import time, so `next build` and unit
 * tests do not need a full set of secrets just to load a module.
 */
export function getEnv(): Env {
  if (cached) return cached;

  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    // Field names only. A value here would end up in a log or a stack trace.
    const fields = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`Environment is not configured correctly. Check: ${fields}`);
  }

  cached = parsed.data;
  return cached;
}

export const isDev = process.env.NODE_ENV !== "production";
