// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
"use client";

import { useEffect, useRef } from "react";

import { AnalysisCard } from "@/components/analysis-card";
import { dueAt, formatDue } from "@/components/chat/schedule";
import { StageProgress } from "@/components/chat/stage-progress";
import { useTypewriter } from "@/components/chat/use-typewriter";
import type { ChatMessage } from "@/components/chat/types";
import type { StageReport } from "@/lib/pipeline/run-pipeline";



export function Thread({
  messages,
  stages,
  notices,
  busy,
}: {
  messages: readonly ChatMessage[];
  stages: readonly StageReport[];
  notices: readonly string[];
  busy: boolean;
}) {
  return (
    <div className="flex flex-col gap-6">
      {messages.map((message) => (
        <Message key={message.id} message={message} />
      ))}

      {busy && (
        <div className="flex flex-col gap-2.5">
          <StageProgress stages={stages} />
          {notices.map((notice) => (
            <p key={notice} className="text-muted-foreground pl-1 text-xs">
              {notice}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function Message({ message }: { message: ChatMessage }) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <p
          className={`bg-muted/80 max-w-[85%] rounded-2xl rounded-br-md px-3.5 py-2.5 text-[15px] leading-relaxed sm:max-w-[80%] sm:py-2 sm:text-sm ${
            message.fresh ? "sift-pop" : ""
          }`}
        >
          {message.body}
        </p>
      </div>
    );
  }

  if (message.kind === "error") {
    return (
      <div
        className={`border-destructive/30 bg-destructive/5 text-foreground/90 rounded-xl border px-4 py-3 text-[15px] leading-relaxed sm:text-sm ${
          message.fresh ? "sift-rise" : ""
        }`}
      >
        {message.body}
      </div>
    );
  }

  if (message.kind === "analysis") return <AnalysisMessage message={message} />;

  return <p className={`text-[15px] sm:text-sm ${message.fresh ? "sift-rise" : ""}`}>{message.body}</p>;
}

/**
 * The sentence, then everything it introduces.
 *
 * The card is held back until the sentence has finished arriving. Rendering
 * both at once put a full-height card under a half-written line and scrolled
 * straight past the part that was moving, so the reveal was never seen.
 *
 * The chip is driven by the analysis id rather than by the card, so a row stored
 * before the evidence was kept still shows what became of its call. Losing the
 * verdict along with the card would drop the more important half.
 */
function AnalysisMessage({ message }: { message: ChatMessage }) {
  const { shown, done } = useTypewriter(message.body, message.fresh === true);
  const rest = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (done && message.fresh) rest.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [done, message.fresh]);

  return (
    <div className="flex flex-col gap-3">
      <p
        className={`border-rule border-l-2 pl-3.5 text-[15px] leading-relaxed sm:text-sm ${done ? "" : "sift-caret"}`}
      >
        {shown}
      </p>

      {done && (
        <div ref={rest} className={`flex flex-col gap-3 ${message.fresh ? "sift-rise" : ""}`}>
          {message.notices?.map((notice) => (
            <p key={notice} className="text-muted-foreground pl-4 text-xs">
              {notice}
            </p>
          ))}
          <SelfCheck message={message} />
          {message.result ? (
            <AnalysisCard result={message.result} />
          ) : (
            <p className="text-muted-foreground rounded-lg border border-dashed px-3 py-2 text-xs">
              This call was made before sift kept the evidence, so only the verdict remains.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * What became of this call, or when it will be judged.
 *
 * The chip is the point of the whole project made visible at the moment the
 * claim is made: sift commits to something falsifiable and then says, in the
 * same breath, when it will be checked.
 */
/**
 * What becomes of this call.
 *
 * One quiet line. The first version was a bordered pill holding a bold label
 * and a sentence explaining the feature, which is three levels of emphasis for
 * one fact and reads like a caption written to fill space. What the reader
 * needs is the state and the date; what sift does with them is explained once,
 * on the opening screen, rather than under every answer.
 */
function SelfCheck({ message }: { message: ChatMessage }) {
  if (message.verdict) {
    const { directionCorrect, priceChangePct } = message.verdict;
    const moved = priceChangePct >= 0 ? "rose" : "fell";
    const size = `${Math.abs(priceChangePct).toFixed(2)}%`;

    return (
      <Line
        icon={
          directionCorrect ? (
            <path d="M4 8.5l2.8 2.8L12 5.8" strokeLinecap="round" strokeLinejoin="round" />
          ) : (
            <path d="M5 5l6 6M11 5l-6 6" strokeLinecap="round" />
          )
        }
        tone={directionCorrect ? "text-foreground" : "text-destructive"}
      >
        <span className="font-medium">{directionCorrect ? "Correct" : "Wrong"}</span>
        <span className="text-muted-foreground">
          price {moved} {size}
        </span>
      </Line>
    );
  }

  if (!message.analysisId) {
    // Nothing was stored, so nothing will ever check it. Saying "scheduled"
    // would promise something that is not going to happen.
    return (
      <Line
        icon={<path d="M4.5 8h7" strokeLinecap="round" />}
        tone="text-muted-foreground"
      >
        <span className="text-muted-foreground">Not recorded, so never scored</span>
      </Line>
    );
  }

  return (
    <Line
      icon={
        <>
          <circle cx="8" cy="8" r="5.5" />
          <path d="M8 5.2V8l1.9 1.4" strokeLinecap="round" strokeLinejoin="round" />
        </>
      }
      tone="text-primary/80"
    >
      <span className="text-muted-foreground">Self-check</span>
      <span className="font-medium">{formatDue(dueAt(message.createdAt))}</span>
    </Line>
  );
}

function Line({
  icon,
  tone,
  children,
}: {
  icon: React.ReactNode;
  tone: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 pl-4 text-xs">
      <svg
        viewBox="0 0 16 16"
        className={`size-3.5 shrink-0 ${tone}`}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        aria-hidden
      >
        {icon}
      </svg>
      {children}
    </div>
  );
}


