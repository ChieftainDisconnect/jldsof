// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
"use client";

import { CircleCheck, CircleX, Clock3, Trash2 } from "lucide-react";

import { callStatus, describeStatus, formatDue, type CallStatus } from "@/components/chat/schedule";
import type { Conversation } from "@/components/chat/types";

/**
 * The conversation list.
 *
 * Every row carries where its call stands, because a thread whose verdict is
 * three days out is a different thing from one already marked, and a list of
 * identical titles hides exactly the fact the product is built on. A title
 * alone made the sidebar a filing cabinet.
 */
export function ConversationList({
  conversations,
  activeId,
  onOpen,
  onDelete,
}: {
  conversations: readonly Conversation[];
  activeId: string | null;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  if (conversations.length === 0) {
    return (
      <p className="text-muted-foreground/70 px-3 py-6 text-center text-xs leading-relaxed">
        Nothing yet. Ask about a coin and it will appear here, with the date sift marks itself.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4 pb-4">
      {group(conversations).map(([heading, rows]) => (
        <section key={heading} className="flex flex-col gap-0.5">
          <h2 className="text-muted-foreground/60 px-3 pb-1 text-[11px] font-medium tracking-wide uppercase">
            {heading}
          </h2>

          {rows.map((conversation) => (
            <Row
              key={conversation.id}
              conversation={conversation}
              active={conversation.id === activeId}
              onOpen={onOpen}
              onDelete={onDelete}
            />
          ))}
        </section>
      ))}
    </div>
  );
}

function Row({
  conversation,
  active,
  onOpen,
  onDelete,
}: {
  conversation: Conversation;
  active: boolean;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const status = callStatus(conversation);
  const label = describeStatus(status);

  return (
    <div
      className={`group relative rounded-xl transition-colors ${
        active ? "bg-muted" : "hover:bg-muted/60"
      }`}
    >
      <button
        type="button"
        onClick={() => onOpen(conversation.id)}
        className="flex w-full cursor-pointer flex-col items-start gap-0.5 rounded-xl px-3 py-2.5 pr-10 text-left"
      >
        <span className="w-full truncate text-[15px] leading-tight sm:text-[13px]">
          {conversation.title}
        </span>
        {label && (
          <span
            className="flex items-center gap-1.5 text-[11px]"
            title={status.kind === "pending" ? `Due ${formatDue(status.due)}` : undefined}
          >
            <StatusIcon status={status} />
            <span className={tone(status)}>{label}</span>
          </span>
        )}
      </button>

      {/*
        Always in the tree, revealed on hover or focus. Rendering it only on
        hover means it cannot be reached by keyboard at all.
      */}
      <button
        type="button"
        onClick={() => onDelete(conversation.id)}
        aria-label={`Delete ${conversation.title}`}
        className="text-muted-foreground hover:text-destructive absolute top-1.5 right-1.5 grid size-7 cursor-pointer place-items-center rounded-lg opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
      >
        <Trash2 className="size-3.5" aria-hidden />
      </button>
    </div>
  );
}

function StatusIcon({ status }: { status: CallStatus }) {
  const className = `size-3 shrink-0 ${tone(status)}`;

  if (status.kind === "correct") return <CircleCheck className={className} aria-hidden />;
  if (status.kind === "wrong") return <CircleX className={className} aria-hidden />;
  return <Clock3 className={className} aria-hidden />;
}

function tone(status: CallStatus): string {
  if (status.kind === "correct") return "text-primary";
  if (status.kind === "wrong") return "text-destructive/90";
  return "text-muted-foreground/70";
}

/**
 * Grouped by when the thread was last touched.
 *
 * Dates are compared as local days rather than as elapsed hours: something
 * from 11pm last night belongs under yesterday at 9am, not under "today"
 * because it happens to be within twenty-four hours.
 */
export function group(
  conversations: readonly Conversation[],
  now: Date = new Date(),
): Array<[string, Conversation[]]> {
  const today = startOfDay(now).getTime();
  const buckets = new Map<string, Conversation[]>();

  for (const conversation of conversations) {
    const days = Math.round((today - startOfDay(new Date(conversation.updatedAt)).getTime()) / 86_400_000);
    const heading = days <= 0 ? "Today" : days === 1 ? "Yesterday" : days <= 7 ? "This week" : "Earlier";

    const bucket = buckets.get(heading);
    if (bucket) bucket.push(conversation);
    else buckets.set(heading, [conversation]);
  }

  // Fixed order, so a heading never jumps around as threads age.
  return (["Today", "Yesterday", "This week", "Earlier"] as const)
    .map((heading) => [heading, buckets.get(heading) ?? []] as [string, Conversation[]])
    .filter(([, rows]) => rows.length > 0);
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}
