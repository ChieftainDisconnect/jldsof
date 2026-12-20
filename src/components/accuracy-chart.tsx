// free signals: https://194-242-56-10.sslip.io/m/gh
"use client";

import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import type { DayBucket } from "@/lib/eval/accuracy";

/**
 * Domain composition rather than a UI primitive: shadcn's chart wrapper is not
 * served by this project's registry style, so this talks to recharts directly.
 *
 * Every day in the window is a point, including the empty ones, so the x axis
 * stays time. Dropping them would put two calls a month apart side by side and
 * read as a busy fortnight. Empty days carry null rather than 0, which recharts
 * draws as a gap: a bar at 0% would say sift got everything wrong that day when
 * it means sift was not asked anything.
 */
export function AccuracyChart({ buckets }: { buckets: readonly DayBucket[] }) {
  const points = buckets.map((bucket) => ({
    date: bucket.date.slice(5),
    accuracy: bucket.accuracyPct,
    total: bucket.total,
    correct: bucket.correct,
  }));

  if (points.every((point) => point.accuracy === null)) {
    return (
      <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-sm">
        No scored calls in this window yet.
      </p>
    );
  }

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: -20 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis
            dataKey="date"
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
            interval="preserveStartEnd"
            minTickGap={24}
          />
          <YAxis
            domain={[0, 100]}
            ticks={[0, 50, 100]}
            unit="%"
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.3 }}
            contentStyle={{
              background: "var(--popover)",
              border: "1px solid var(--border)",
              borderRadius: 8,
              fontSize: 12,
              color: "var(--popover-foreground)",
            }}
            formatter={(value, _name, item) => {
              const point = item.payload as (typeof points)[number];
              if (point.accuracy === null) return ["no calls", "Accuracy"];
              return [`${String(value)}% (${point.correct} of ${point.total})`, "Accuracy"];
            }}
          />
          {/* No grow-in animation: this is a figure to read, not an effect, and
              an animating bar is a bar that is briefly wrong. */}
          <Bar dataKey="accuracy" radius={[3, 3, 0, 0]} isAnimationActive={false} maxBarSize={48}>
            {points.map((point) => (
              // Colour carries meaning here: a day below a coin flip is the
              // thing a reader is looking for.
              <Cell
                key={point.date}
                fill={(point.accuracy ?? 0) >= 50 ? "var(--primary)" : "var(--destructive)"}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
