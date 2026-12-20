import { NextResponse } from "next/server";

import { modelsForRole, type ModelRole } from "@/lib/models/registry";
import { readUsage } from "@/lib/models/usage";

const ROLES: readonly ModelRole[] = ["intent", "extraction", "synthesis"];

/**
 * What each role would run right now, and what today has cost.
 *
 * Usage comes from the recorded counts rather than the catalogue's hopes, so
 * the panel shows what actually happened.
 */
export async function GET(): Promise<Response> {
  const usage = await readUsage();

  return NextResponse.json({
    roles: ROLES.map((role) => ({
      role,
      models: modelsForRole(role).map((model) => {
        const used = usage.get(model.id);
        return {
          id: model.id,
          provider: model.provider,
          dailyRequestLimit: model.dailyRequestLimit,
          requests: used?.requests ?? 0,
          inputTokens: used?.inputTokens ?? 0,
          outputTokens: used?.outputTokens ?? 0,
          spent: model.dailyRequestLimit !== null && (used?.requests ?? 0) >= model.dailyRequestLimit,
        };
      }),
    })),
  });
}
