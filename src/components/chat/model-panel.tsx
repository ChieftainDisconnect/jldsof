// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
"use client";

import { useEffect, useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

type ModelRow = {
  id: string;
  provider: string;
  dailyRequestLimit: number | null;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  spent: boolean;
};

type RoleRow = { role: string; models: ModelRow[] };

/**
 * What is running each stage today, and how much of its allowance is left.
 *
 * A panel rather than a settings page: the useful question is "why did that run
 * on the second-choice model", and the answer is a list of what is spent.
 */
export function ModelPanel() {
  const [roles, setRoles] = useState<RoleRow[] | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;

    // Fetched on open rather than on mount: these numbers only matter when
    // somebody is looking at them, and they change on every analysis.
    let cancelled = false;
    void fetch("/api/models")
      .then((response) => (response.ok ? response.json() : { roles: [] }))
      .then((data: { roles: RoleRow[] }) => {
        if (!cancelled) setRoles(data.roles);
      })
      .catch(() => {
        if (!cancelled) setRoles([]);
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            className="text-foreground/80 hover:text-foreground flex items-center gap-2 rounded-full bg-tint px-3 py-1.5 text-[13px] transition-colors hover:bg-tint-strong"
          >
            <Spark />
            Models
          </button>
        }
      />
      <PopoverContent align="end" className="w-80">
        <div className="flex flex-col gap-4">
          <div>
            <h2 className="text-sm font-medium">Today&apos;s models</h2>
            <p className="text-muted-foreground text-xs">
              The first model with allowance left runs the stage. Free tiers meter per model per day.
            </p>
          </div>

          {roles === null ? (
            <p className="text-muted-foreground text-xs">Reading usage…</p>
          ) : roles.length === 0 ? (
            <p className="text-muted-foreground text-xs">Usage is unavailable right now.</p>
          ) : (
            roles.map((role) => (
              <section key={role.role} className="flex flex-col gap-1.5">
                <h3 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
                  {role.role}
                </h3>
                {role.models.map((model) => (
                  <Row key={`${role.role}-${model.id}`} model={model} />
                ))}
              </section>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * A four-point spark: the shorthand the whole category uses for a model. Drawn
 * rather than imported, because the pill covers several providers and wearing
 * one of their logos would name the wrong thing.
 *
 * The four points sit at the edge midpoints and every arm is the same length,
 * so the shape is identical under a quarter turn. The first attempt reached
 * from y 0.5 to 11 but only x 4.6 to 11.4, which is why it read as stretched,
 * and a second smaller spark pulled the whole mark off centre.
 */
function Spark() {
  return (
    <svg viewBox="0 0 16 16" className="text-foreground/70 size-3.5" fill="currentColor" aria-hidden>
      <path d="M8 1C8.6 5 11 7.4 15 8C11 8.6 8.6 11 8 15C7.4 11 5 8.6 1 8C5 7.4 7.4 5 8 1Z" />
    </svg>
  );
}

function Row({ model }: { model: ModelRow }) {
  const allowance = model.dailyRequestLimit === null ? "unmetered" : `${model.requests}/${model.dailyRequestLimit}`;
  const tokens = model.inputTokens + model.outputTokens;

  return (
    <div className="flex items-baseline justify-between gap-3 text-xs">
      <span className={`truncate font-mono ${model.spent ? "text-muted-foreground line-through" : ""}`}>
        {model.id}
      </span>
      <span className="text-muted-foreground shrink-0 tabular-nums">
        {allowance}
        {tokens > 0 && ` · ${tokens.toLocaleString("en-GB")} tok`}
      </span>
    </div>
  );
}
