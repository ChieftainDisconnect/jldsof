/**
 * When a call gets marked, and how it went.
 *
 * The self-check is the whole point of sift, so where a call stands should be
 * legible without opening the thread it lives in. Pure, so the wording can be
 * tested without a database or a clock.
 */

/** Mirrored from EVAL_HORIZON_DAYS, which the cron reads on the server. */
export const HORIZON_DAYS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

const DATE = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });

export type CallStatus =
  | { readonly kind: "none" }
  | { readonly kind: "pending"; readonly due: Date; readonly daysLeft: number }
  | { readonly kind: "overdue"; readonly due: Date }
  | { readonly kind: "correct" }
  | { readonly kind: "wrong" };

export function dueAt(analysedAt: string | Date): Date {
  const start = typeof analysedAt === "string" ? new Date(analysedAt) : analysedAt;
  return new Date(start.getTime() + HORIZON_DAYS * DAY_MS);
}

export function formatDue(due: Date): string {
  return DATE.format(due);
}

/**
 * Where a thread's most recent call stands.
 *
 * "Overdue" is its own state rather than being folded into pending. The cron
 * runs on a schedule and can be behind, and a date that has quietly passed
 * while the row still says "in 0 days" is the kind of small lie that makes
 * somebody stop believing the rest of the numbers.
 */
export function callStatus(
  thread: { readonly lastAnalysisAt: string | null; readonly directionCorrect: boolean | null },
  now: Date = new Date(),
): CallStatus {
  if (thread.directionCorrect !== null) {
    return { kind: thread.directionCorrect ? "correct" : "wrong" };
  }

  if (!thread.lastAnalysisAt) return { kind: "none" };

  const due = dueAt(thread.lastAnalysisAt);
  if (due.getTime() <= now.getTime()) return { kind: "overdue", due };

  /*
   * Counted in calendar days rather than in elapsed hours. Twenty-five hours
   * out is not "in two days" and eight hours out is not "tomorrow"; both are
   * what rounding elapsed time gives you, and neither is what the words mean.
   */
  return {
    kind: "pending",
    due,
    daysLeft: Math.round((startOfDay(due).getTime() - startOfDay(now).getTime()) / DAY_MS),
  };
}

/** The status as a handful of words. */
export function describeStatus(status: CallStatus): string | null {
  switch (status.kind) {
    case "none":
      return null;
    case "correct":
      return "Called it";
    case "wrong":
      return "Got it wrong";
    case "overdue":
      return "Scoring now";
    case "pending":
      if (status.daysLeft <= 0) return "Scores today";
      return status.daysLeft === 1 ? "Scores tomorrow" : `Scores in ${status.daysLeft} days`;
  }
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}
