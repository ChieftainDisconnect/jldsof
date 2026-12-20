import { describe, expect, it } from "vitest";

import { group } from "@/components/chat/conversation-list";
import { callStatus, describeStatus, dueAt } from "@/components/chat/schedule";
import type { Conversation } from "@/components/chat/types";

const NOW = new Date("2026-09-10T12:00:00.000Z");

function thread(over: Partial<Conversation> = {}): Conversation {
  return {
    id: "c1",
    title: "Solana analysis",
    updatedAt: NOW.toISOString(),
    lastAnalysisAt: null,
    directionCorrect: null,
    ...over,
  };
}

describe("callStatus", () => {
  it("says nothing about a thread that never made a call", () => {
    expect(callStatus(thread(), NOW)).toEqual({ kind: "none" });
    expect(describeStatus(callStatus(thread(), NOW))).toBeNull();
  });

  it("counts down to the self-check", () => {
    // Made a day ago, so the due date is two calendar days from today.
    const status = callStatus(thread({ lastAnalysisAt: "2026-09-09T12:00:00.000Z" }), NOW);
    expect(status.kind).toBe("pending");
    expect(describeStatus(status)).toBe("Scores in 2 days");
  });

  it("counts calendar days, not elapsed hours", () => {
    // Due tomorrow by the calendar, and 25 hours away by the clock. Rounding
    // the hours up would call that two days.
    expect(describeStatus(callStatus(thread({ lastAnalysisAt: "2026-09-08T13:00:00.000Z" }), NOW))).toBe(
      "Scores tomorrow",
    );

    // Due later today, which rounding hours up would call tomorrow.
    expect(describeStatus(callStatus(thread({ lastAnalysisAt: "2026-09-07T20:00:00.000Z" }), NOW))).toBe(
      "Scores today",
    );
  });

  it("does not claim a passed date is still to come", () => {
    // The cron runs on a schedule and can be behind. A row that says "in 0
    // days" while the date has gone is the kind of small lie that makes the
    // rest of the numbers hard to believe.
    const status = callStatus(thread({ lastAnalysisAt: "2026-09-01T12:00:00.000Z" }), NOW);
    expect(status.kind).toBe("overdue");
    expect(describeStatus(status)).toBe("Scoring now");
  });

  it("reports the verdict once there is one, and stops counting", () => {
    const scored = thread({ lastAnalysisAt: "2026-09-01T12:00:00.000Z", directionCorrect: true });
    expect(describeStatus(callStatus(scored, NOW))).toBe("Called it");

    const missed = thread({ lastAnalysisAt: "2026-09-01T12:00:00.000Z", directionCorrect: false });
    expect(describeStatus(callStatus(missed, NOW))).toBe("Got it wrong");
  });

  it("puts the due date three days out", () => {
    expect(dueAt("2026-09-01T12:00:00.000Z").toISOString()).toBe("2026-09-04T12:00:00.000Z");
  });
});

describe("group", () => {
  it("buckets by calendar day, not by elapsed hours", () => {
    // 11pm last night is yesterday at 9am, even though it is inside 24 hours.
    const lastNight = new Date(NOW);
    lastNight.setDate(lastNight.getDate() - 1);
    lastNight.setHours(23, 0, 0, 0);

    const grouped = group(
      [
        thread({ id: "a", updatedAt: NOW.toISOString() }),
        thread({ id: "b", updatedAt: lastNight.toISOString() }),
      ],
      NOW,
    );

    expect(grouped.map(([heading]) => heading)).toEqual(["Today", "Yesterday"]);
  });

  it("keeps the headings in a fixed order and drops empty ones", () => {
    const old = new Date(NOW);
    old.setDate(old.getDate() - 40);

    const grouped = group(
      [thread({ id: "a", updatedAt: old.toISOString() }), thread({ id: "b", updatedAt: NOW.toISOString() })],
      NOW,
    );

    expect(grouped.map(([heading]) => heading)).toEqual(["Today", "Earlier"]);
  });

  it("has nothing to say about an empty list", () => {
    expect(group([], NOW)).toEqual([]);
  });
});
