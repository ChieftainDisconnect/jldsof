// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
import { beforeEach } from "vitest";

import { cacheClear } from "@/lib/cache";
import { rateLimitClear } from "@/lib/rate-limit";

// The env module refuses to load without a Gemini key. Tests never reach the
// network, so a placeholder satisfies the schema. Every optional key is cleared
// so a developer's real .env.local cannot change what a test does.
process.env.GOOGLE_GENERATIVE_AI_API_KEY ??= "test-key";
delete process.env.COINGECKO_API_KEY;
delete process.env.GROQ_API_KEY;
delete process.env.HF_TOKEN;
delete process.env.CRYPTOCOMPARE_API_KEY;
delete process.env.NEWS_CRYPTOCOMPARE_ENABLED;
delete process.env.DATABASE_URL;
delete process.env.CRON_SECRET;

// The cache and the rate limiter are process-wide singletons. Without this, one
// test's successful fetch is served to the next test that expected a failure.
beforeEach(() => {
  cacheClear();
  rateLimitClear();
});
