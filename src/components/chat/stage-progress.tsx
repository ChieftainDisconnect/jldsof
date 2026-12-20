// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
"use client";

import type { StageReport } from "@/lib/pipeline/run-pipeline";

/** The five stages, in the order the pipeline runs them, with what each is doing. */
const STAGES: ReadonlyArray<{ name: string; label: string }> = [
  { name: "market-data", label: "Reading market data" },
  { name: "news", label: "Gathering news" },
  { name: "sentiment", label: "Scoring sentiment" },
  { name: "extraction", label: "Condensing headlines" },
  { name: "synthesis", label: "Writing the analysis" },
];

/**
 * What the pipeline is doing, as it does it.
 *
 * Every row here is driven by a real stage event from the server. The obvious
 * alternative was a timed animation that looks like progress, and in a tool
 * whose whole subject is honest reporting, an invented progress bar is the
 * wrong lie to tell.
 */
export function StageProgress({ stages }: { stages: readonly StageReport[] }) {
  const done = new Map(stages.map((stage) => [stage.name, stage]));
  const current = STAGES.find((stage) => !done.has(stage.name));

  return (
    // No container. The list is a few lines of status, and a bordered panel
    // around it made a transient thing look like a permanent one.
    <ul className="flex flex-col gap-2.5 py-1 text-sm" aria-live="polite">
      {STAGES.map((stage) => {
        const report = done.get(stage.name);
        const isCurrent = current?.name === stage.name;

        return (
          <li
            key={stage.name}
            className={`flex items-center gap-2.5 ${report || isCurrent ? "sift-rise" : ""}`}
          >
            <Marker status={report?.status} active={isCurrent} />
            <span
              className={
                isCurrent
                  ? "sift-shimmer font-medium"
                  : report
                    ? "text-foreground/80"
                    : "text-muted-foreground/40"
              }
            >
              {stage.label}
            </span>
            {report && (
              /*
               * Beside the label rather than pushed to the far edge. A time
               * flung across the row belongs to whatever the eye lands on;
               * next to the words, it plainly belongs to that stage.
               */
              <span className="text-muted-foreground/70 text-xs tabular-nums">
                {formatDuration(report.ms)}
                {report.status !== "ok" && ` · ${report.status}`}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The state of one stage, at a glance.
 *
 * Four shapes rather than one dot in four colours: a stage that is running, one
 * that finished, one that finished without doing anything, and one that stopped
 * the run differ in kind, and a reader should not have to compare greys to tell
 * which is which.
 */
function Marker({ status, active }: { status?: StageReport["status"]; active: boolean }) {
  if (!status) {
    return active ? (
      <svg viewBox="0 0 16 16" className="text-primary size-4 shrink-0 motion-safe:animate-spin" role="img" aria-label="Working">
        <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="2" opacity="0.2" />
        {/* A quarter of the ring, so the rotation is legible. */}
        <path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ) : (
      <span className="grid size-4 shrink-0 place-items-center" aria-hidden>
        <span className="border-muted-foreground/30 size-2.5 rounded-full border" />
      </span>
    );
  }

  if (status === "failed") {
    return (
      <Icon label="Failed" className="text-destructive">
        <path d="M5 5l6 6M11 5l-6 6" strokeLinecap="round" />
      </Icon>
    );
  }

  // Degraded and skipped are not failures. A dash says "nothing came of this"
  // without the alarm a cross would carry.
  if (status === "degraded" || status === "skipped") {
    return (
      <Icon label={status === "skipped" ? "Skipped" : "Degraded"} className="text-muted-foreground">
        <path d="M4.5 8h7" strokeLinecap="round" />
      </Icon>
    );
  }

  return (
    <Icon label="Done" className="text-foreground">
      <path d="M4 8.5l2.8 2.8L12 5.8" strokeLinecap="round" strokeLinejoin="round" />
    </Icon>
  );
}

function Icon({
  children,
  label,
  className,
}: {
  children: React.ReactNode;
  label: string;
  className: string;
}) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={`size-4 shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      role="img"
      aria-label={label}
    >
      {children}
    </svg>
  );
}

function formatDuration(ms: number): string {
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}
