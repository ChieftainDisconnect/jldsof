// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
"use client";

import { toast } from "@embertoast/react";
import { Download, Link2, PanelLeftClose, PanelLeftOpen, SquarePen } from "lucide-react";

import { exportFilename, toMarkdown } from "@/components/chat/export";
import type { ChatMessage } from "@/components/chat/types";
import { ThemeToggle } from "@/components/theme-toggle";

/**
 * One shape for everything in the bar, so nothing sits a pixel off its
 * neighbour. Larger on a phone: 32px is a comfortable mouse target and a poor
 * thumb one.
 */
const CONTROL =
  "text-muted-foreground hover:text-foreground hover:bg-muted grid size-9 shrink-0 place-items-center rounded-lg transition-colors disabled:pointer-events-none disabled:opacity-30 sm:size-8";

/**
 * The header.
 *
 * Only actions that do something. A share control that cannot share, or a
 * settings icon with no settings behind it, is decoration wearing the costume
 * of a feature, and there are enough of those in this category already.
 */
export function ChatHeader({
  title,
  coin,
  messages,
  conversationId,
  openWide,
  openNarrow,
  onToggleSidebar,
  onNew,
}: {
  title: string;
  coin: string | null;
  messages: readonly ChatMessage[];
  conversationId: string | null;
  /** Whether the panel is showing on a wide screen. */
  openWide: boolean;
  /** And on a narrow one, where the default is the other way round. */
  openNarrow: boolean;
  onToggleSidebar: () => void;
  onNew: () => void;
}) {
  const hasThread = messages.length > 0;

  async function share() {
    if (!conversationId) return;

    const url = `${window.location.origin}/?c=${conversationId}`;
    try {
      await navigator.clipboard.writeText(url);
      // What sharing means, said at the moment of sharing. Somebody about to
      // paste this into a channel should not have to guess whether it is private.
      toast.success("Anyone with it can read this thread.", { title: "Link copied" });
    } catch {
      toast.error("Your browser refused clipboard access.", { title: "Could not copy the link" });
    }
  }

  function exportThread() {
    const markdown = toMarkdown(title, messages);
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    const filename = exportFilename(title);
    link.download = filename;
    link.click();
    toast.success(filename, { title: "Exported" });

    // Revoked on the next tick, not this one: some browsers have not started
    // reading the blob by the time click() returns.
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return (
    <header className="border-border/70 flex items-center gap-2 border-b px-3 py-2.5">
      {/*
        Two buttons, one shown at a time by CSS. The panel starts out on a wide
        screen and away on a narrow one, and which of those applies is not known
        while rendering on the server. Reading it into state would mean a label
        that says "hide" over a panel nobody can see until the first paint
        corrects it, and a screen reader would have already read the wrong one.
      */}
      <PanelButton open={openNarrow} onClick={onToggleSidebar} className="lg:hidden" />
      <PanelButton open={openWide} onClick={onToggleSidebar} className="hidden lg:grid" />

      <span className="truncate text-[15px] font-medium sm:text-sm">{title}</span>
      {coin && (
        <span className="border-border text-muted-foreground hidden shrink-0 rounded-full border px-2 py-0.5 text-[11px] sm:inline">
          {coin}
        </span>
      )}

      <div className="ml-auto flex items-center gap-1">
        <button
          type="button"
          onClick={() => void share()}
          disabled={!conversationId}
          aria-label="Copy a link to this conversation"
          title="Copy a link to this conversation"
          className={CONTROL}
        >
          <Link2 className="size-4" aria-hidden />
        </button>

        <button
          type="button"
          onClick={exportThread}
          disabled={!hasThread}
          aria-label="Export this conversation as Markdown"
          title="Export this conversation as Markdown"
          className={CONTROL}
        >
          <Download className="size-4" aria-hidden />
        </button>

        <button
          type="button"
          onClick={onNew}
          aria-label="New analysis"
          title="New analysis"
          className={CONTROL}
        >
          <SquarePen className="size-4" aria-hidden />
        </button>

        <ThemeToggle className={CONTROL} />
      </div>
    </header>
  );
}

function PanelButton({
  open,
  onClick,
  className,
}: {
  open: boolean;
  onClick: () => void;
  className: string;
}) {
  const Icon = open ? PanelLeftClose : PanelLeftOpen;
  const label = open ? "Hide conversations" : "Show conversations";

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`${CONTROL} ${className}`}
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}
