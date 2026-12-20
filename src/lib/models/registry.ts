// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
import { z } from "zod";

import { getEnv } from "@/lib/env";

/**
 * Which job a model is allowed to do. Roles rather than model names everywhere
 * else in the pipeline, so swapping a provider is a change in this file only.
 */
export type ModelRole = "intent" | "extraction" | "sentiment" | "synthesis";

export type ModelProvider = "google" | "groq";

export type ModelSpec = {
  readonly id: string;
  readonly provider: ModelProvider;
  readonly roles: readonly ModelRole[];
  /** Requests per day. Null means the model is not metered by us. */
  readonly dailyRequestLimit: number | null;
  /** Lower is tried first within a role. */
  readonly priority: number;
};

/**
 * The catalogue.
 *
 * Limits are written down rather than discovered because no provider exposes
 * "how much of my free tier is left" as an API. They are also the numbers most
 * likely to be wrong tomorrow, which is why they are overridable without a code
 * change: free tiers move, and a limit baked into a build is a limit nobody can
 * correct at three in the morning.
 *
 * Gemini meters its free tier at 20 requests per day per model, so a second and
 * third Flash are not redundancy for quality, they are two more days' worth of
 * allowance. Groq's free tier is generous enough that we do not meter it here
 * and rely on its 429 instead.
 */
const CATALOGUE: readonly ModelSpec[] = [
  {
    id: "gemini-3.6-flash",
    provider: "google",
    roles: ["synthesis"],
    dailyRequestLimit: 20,
    priority: 1,
  },
  {
    id: "gemini-3.5-flash",
    provider: "google",
    roles: ["synthesis"],
    dailyRequestLimit: 20,
    priority: 2,
  },
  {
    id: "gemini-3.5-flash-lite",
    provider: "google",
    roles: ["synthesis"],
    dailyRequestLimit: 20,
    priority: 3,
  },
  {
    // Last resort for synthesis. Weaker at judgement than the Gemini tier, and
    // still far better than telling somebody the app is out of quota.
    id: "openai/gpt-oss-120b",
    provider: "groq",
    roles: ["synthesis"],
    dailyRequestLimit: null,
    priority: 4,
  },
  {
    id: "openai/gpt-oss-20b",
    provider: "groq",
    // Sentiment lands here as a fallback, not as the instrument of record:
    // labelling headlines is the same cheap pattern work as extraction, and the
    // smaller model answers fastest, which is the whole point of the fallback.
    roles: ["intent", "extraction", "sentiment"],
    dailyRequestLimit: null,
    priority: 1,
  },
  {
    id: "openai/gpt-oss-120b",
    provider: "groq",
    roles: ["intent", "extraction", "sentiment"],
    dailyRequestLimit: null,
    priority: 2,
  },
];

/**
 * One env var carrying a JSON object of overrides, rather than one variable per
 * model: model ids contain slashes and dots, and mangling those into
 * MODEL_LIMIT_OPENAI_GPT_OSS_20B is worse than parsing a little JSON.
 *
 * Example: MODEL_DAILY_LIMITS={"gemini-3.6-flash":50}
 */
const LimitOverridesSchema = z.record(z.string(), z.number().int().nonnegative().nullable());

function limitOverrides(): Record<string, number | null> {
  let raw: string | undefined;
  try {
    raw = getEnv().MODEL_DAILY_LIMITS;
  } catch {
    return {};
  }
  if (!raw) return {};

  try {
    const parsed = LimitOverridesSchema.safeParse(JSON.parse(raw));
    if (parsed.success) return parsed.data;
    console.error("[sift] MODEL_DAILY_LIMITS is not a map of model to number, ignoring it.");
  } catch {
    console.error("[sift] MODEL_DAILY_LIMITS is not valid JSON, ignoring it.");
  }
  return {};
}

/** The catalogue with any configured limits applied, cheapest-first per role. */
export function models(): readonly ModelSpec[] {
  const overrides = limitOverrides();

  return CATALOGUE.map((model) =>
    model.id in overrides ? { ...model, dailyRequestLimit: overrides[model.id] ?? null } : model,
  );
}

/** Every model that can do a job, in the order they should be tried. */
export function modelsForRole(role: ModelRole): ModelSpec[] {
  return models()
    .filter((model) => model.roles.includes(role))
    .sort((a, b) => a.priority - b.priority);
}

export function findModel(id: string, role: ModelRole): ModelSpec | undefined {
  return modelsForRole(role).find((model) => model.id === id);
}
