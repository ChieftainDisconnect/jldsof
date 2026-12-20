// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
"use client";

import { toast } from "@embertoast/react";
import { ArrowUpRight, SquarePen, Target } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { ChatHeader } from "@/components/chat/chat-header";
import { Composer } from "@/components/chat/composer";
import { ConversationList } from "@/components/chat/conversation-list";
import { Thread } from "@/components/chat/thread";
import { readChatStream, toChatMessage, type ChatMessage, type Conversation } from "@/components/chat/types";
import { Orb } from "@/components/ui/orb";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { StageReport } from "@/lib/pipeline/run-pipeline";

const OPENING_EXAMPLES = ["bitcoin", "sol usdt", "how is chainlink looking?"];

/**
 * Suggested next moves, derived rather than generated.
 *
 * A model call to produce three lines of chrome would cost more than the
 * feature is worth. The last coin discussed is known, so the follow-ups are
 * built from it and from the majors somebody is most likely to compare against.
 */
function suggestionsFor(lastCoin: string | null): string[] {
  if (!lastCoin) return OPENING_EXAMPLES;

  const alternatives = ["bitcoin", "ethereum", "solana"].filter(
    (coin) => coin.toLowerCase() !== lastCoin.toLowerCase(),
  );

  return [`How does ${alternatives[0]} compare?`, `What about ${alternatives[1]}?`, "Analyse it again"];
}

export function ChatShell({ initialConversations }: { initialConversations: readonly Conversation[] }) {
  const [conversations, setConversations] = useState<readonly Conversation[]>(initialConversations);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<readonly ChatMessage[]>([]);
  const [stages, setStages] = useState<readonly StageReport[]>([]);
  const [notices, setNotices] = useState<readonly string[]>([]);
  const [lastCoin, setLastCoin] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  /*
   * Three states, not two.
   *
   * The sidebar wants to start open on a wide screen and closed on a narrow
   * one, and which one this is cannot be known while rendering on the server.
   * "auto" leaves that to CSS until somebody presses the button, at which point
   * the width is a fact we can read.
   */
  const [sidebar, setSidebar] = useState<"auto" | "open" | "closed">("auto");

  const sidebarOpen = sidebar !== "closed";

  const bottom = useRef<HTMLDivElement>(null);
  /** Held so a run in flight can be called off. */
  const inFlight = useRef<AbortController | null>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, stages]);

  /**
   * Fetches a thread and shows it.
   *
   * Nothing is set before the first await, so this is safe to call from an
   * effect: a state update in the body of one renders twice for no reason, and
   * React says so.
   */
  const loadThread = useCallback(async (id: string) => {
    const response = await fetch(`/api/conversations/${id}`);
    if (!response.ok) return;

    const data = (await response.json()) as { messages: Parameters<typeof toChatMessage>[0][] };
    const thread = data.messages.map(toChatMessage);

    setActiveId(id);
    setMessages(thread);
    setStages([]);
    setNotices([]);
    setLastCoin(thread.findLast((message) => message.result)?.result?.market.name ?? null);
    // The thread becomes the address, so a refresh keeps your place and the
    // link in the header is a link to something.
    window.history.replaceState(null, "", `/?c=${id}`);
  }, []);

  /** A click highlights the row at once and then waits for the thread. */
  const openConversation = useCallback(
    async (id: string) => {
      setActiveId(id);
      await loadThread(id);
    },
    [loadThread],
  );

  // A conversation named in the URL opens on arrival, which is what makes a
  // shared link worth sharing.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("c");
    // The rule reads loadThread as a synchronous setState because it contains
    // one. It does not run one: every update in there is behind two awaits, so
    // nothing is set during this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (wanted) void loadThread(wanted);
  }, [loadThread]);

  async function removeConversation(id: string) {
    // Removed from the list first: the row is gone either way, and waiting on a
    // round trip to redraw makes a deliberate action feel broken.
    const title = conversations.find((conversation) => conversation.id === id)?.title;
    setConversations((current) => current.filter((conversation) => conversation.id !== id));
    if (id === activeId) startNew();

    await fetch(`/api/conversations/${id}`, { method: "DELETE" }).catch(() => undefined);
    // No undo offered, because there would be nothing behind it: the row is gone
    // from the database by now. Saying so beats a button that would have to lie.
    toast(title ? `Deleted ${title}` : "Conversation deleted");
  }

  /**
   * Calls off the run.
   *
   * Aborting the fetch is what tells the server, whose stream cancel handler
   * stops the pipeline before it spends anything further. Nothing is recorded:
   * a half-finished run is not a call sift should be scored on.
   */
  function stop() {
    inFlight.current?.abort();
    inFlight.current = null;
  }

  function toggleSidebar() {
    setSidebar((current) => {
      if (current !== "auto") return current === "open" ? "closed" : "open";
      // From the default, the button does whatever the reader can currently see:
      // closes the panel on a wide screen, opens it on a narrow one.
      return window.matchMedia("(min-width: 1024px)").matches ? "closed" : "open";
    });
  }

  function startNew() {
    setActiveId(null);
    setMessages([]);
    setStages([]);
    setNotices([]);
    setLastCoin(null);
    window.history.replaceState(null, "", "/");
  }

  async function send(text?: string) {
    const message = (text ?? draft).trim();
    if (!message || busy) return;

    setDraft("");
    setBusy(true);
    setStages([]);
    setNotices([]);
    setMessages((current) => [
      ...current,
      {
        id: `local-${Date.now()}`,
        role: "user",
        kind: "text",
        body: message,
        analysisId: null,
        result: null,
        createdAt: new Date().toISOString(),
        verdict: null,
        fresh: true,
      },
    ]);

    const controller = new AbortController();
    inFlight.current = controller;

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, conversationId: activeId ?? undefined }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        appendAssistant(setMessages, "error", body?.error ?? "That did not work. Try again.");
        return;
      }

      const runNotices: string[] = [];
      /*
       * Tracked in a local rather than read from state. The analysis event can
       * arrive in the same pass that created the thread, and the id set by that
       * earlier event is not visible from here yet.
       */
      let threadId = activeId;

      for await (const event of readChatStream(response)) {
        if (event.type === "conversation") {
          threadId = event.id;
          setActiveId(event.id);
          window.history.replaceState(null, "", `/?c=${event.id}`);
          setConversations((current) => [
            {
              id: event.id,
              title: event.title,
              updatedAt: new Date().toISOString(),
              lastAnalysisAt: null,
              directionCorrect: null,
            },
            ...current.filter((conversation) => conversation.id !== event.id),
          ]);
        } else if (event.type === "stage") {
          setStages((current) => [...current, event.stage]);
        } else if (event.type === "notice") {
          runNotices.push(event.text);
          setNotices([...runNotices]);
        } else if (event.type === "message") {
          appendAssistant(setMessages, event.kind, event.body);
        } else {
          setLastCoin(event.result.market.name);
          // The sidebar starts counting down to the self-check straight away
          // rather than waiting for the next page load to notice.
          setConversations((current) =>
            current.map((conversation) =>
              conversation.id === threadId
                ? { ...conversation, lastAnalysisAt: new Date().toISOString() }
                : conversation,
            ),
          );
          setMessages((current) => [
            ...current,
            {
              id: event.analysisId ?? `local-${Date.now()}`,
              role: "assistant",
              kind: "analysis",
              body: event.body,
              analysisId: event.analysisId,
              result: event.result,
              createdAt: new Date().toISOString(),
              verdict: null,
              fresh: true,
              // Carried onto the message so a fallback stays visible after the
              // run ends. Attached to the progress list, it vanished with it.
              notices: [...runNotices],
            },
          ]);
        }
      }
    } catch {
      // An abort is the reader's own doing and needs no explanation from us.
      if (!controller.signal.aborted) {
        appendAssistant(setMessages, "error", "The connection dropped. Try that again.");
      }
    } finally {
      if (inFlight.current === controller) inFlight.current = null;
      setBusy(false);
      setStages([]);
    }
  }

  const activeTitle = conversations.find((conversation) => conversation.id === activeId)?.title;

  return (
    <div className="flex h-dvh">
      {/*
        Full bleed. The sidebar carries the lighter surface so the two regions
        separate without a frame around the whole application.
      */}
      <div className="relative flex w-full">
        {/*
          Below lg the panel floats over the thread, so opening it does not
          squeeze the conversation into a column nobody can read.

          It slides rather than blinking in and out. `hidden` cannot animate, so
          the panel stays in the tree and collapses to nothing: width on a wide
          screen, where the thread should reclaim the space, and a slide off the
          edge on a narrow one, where it was floating over the thread anyway.
          The transition names `translate`, not `transform`: Tailwind v4 compiles
          translate-x-* to the standalone translate property, so a list naming
          only transform animates the width on a wide screen and lets the panel
          jump on a narrow one.

          Collapsed, it is `invisible` as well as narrow. Below lg it is only
          slid off the edge, and an element parked off screen is still focusable:
          a tab would walk into a panel nobody can see. Visibility transitions
          discretely and in the right direction on its own, so the slide out is
          still watchable.
        */}
        <aside
          inert={!sidebarOpen}
          className={`border-border/70 bg-surface z-20 flex max-h-full w-60 shrink-0 flex-col overflow-hidden border-r transition-[width,translate,visibility] duration-300 [transition-timing-function:cubic-bezier(0.32,0.72,0,1)] max-lg:absolute max-lg:inset-y-0 max-lg:shadow-2xl motion-reduce:transition-none ${
            sidebar === "open"
              ? "visible translate-x-0"
              : sidebar === "auto"
                ? "invisible -translate-x-full lg:visible lg:translate-x-0"
                : "invisible -translate-x-full lg:w-0 lg:translate-x-0 lg:border-r-0"
          }`}
        >
          {/*
            One fixed-width column inside a panel that collapses around it. The
            contents keep their width and fade as the panel closes, so the list
            slides away rather than reflowing into a sliver on its way out.
          */}
          <div
            className={`flex w-60 shrink-0 flex-col ${sidebarOpen ? "opacity-100" : "opacity-0"} h-full transition-opacity duration-200 ease-out motion-reduce:transition-none`}
          >
            <div className="flex items-center px-4 py-3.5">
              <Link href="/" className="text-sm font-semibold tracking-tight">
                sift
              </Link>
            </div>

            <div className="px-2 pb-2">
              <button
                type="button"
                onClick={startNew}
                disabled={busy}
                className="border-border hover:border-primary/50 hover:bg-muted flex w-full items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-[13px] font-medium transition-colors disabled:opacity-40 sm:py-2"
              >
                <SquarePen className="text-primary size-4 shrink-0" aria-hidden />
                New analysis
              </button>
            </div>

            <ScrollArea className="min-h-0 flex-1 px-2">
              <nav aria-label="Conversations">
                <ConversationList
                  conversations={conversations}
                  activeId={activeId}
                  onOpen={(id) => void openConversation(id)}
                  onDelete={(id) => void removeConversation(id)}
                />
              </nav>
            </ScrollArea>

            <div className="border-border/70 border-t px-3 py-3">
              <Link
                href="/track-record"
                className="border-border hover:border-primary/50 hover:bg-muted flex items-center gap-2 rounded-xl border px-3 py-2.5 text-[13px] font-medium transition-colors sm:py-2"
              >
                <Target className="text-primary size-4 shrink-0" aria-hidden />
                Track record
                <ArrowUpRight className="text-muted-foreground ml-auto size-3.5" aria-hidden />
              </Link>
            </div>
          </div>

        </aside>

        {/*
          Always in the tree so it can fade. Inert while it is invisible, since
          a transparent button covering the whole screen is still a button.
        */}
        <button
          type="button"
          inert={sidebar !== "open"}
          /* Named apart from the header's toggle, which the open panel covers
             on a phone: two controls that do the same thing still need to be
             tellable apart by anyone listening rather than looking. */
          aria-label="Close the conversation panel"
          onClick={() => setSidebar("closed")}
          className={`bg-scrim absolute inset-0 z-10 transition-opacity duration-300 lg:hidden motion-reduce:transition-none ${
            sidebar === "open" ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        />

        <div className="flex min-w-0 min-h-0 flex-1 flex-col">
          <ChatHeader
            title={activeTitle ?? "New analysis"}
            coin={lastCoin}
            messages={messages}
            conversationId={activeId}
            openWide={sidebar !== "closed"}
            openNarrow={sidebar === "open"}
            onToggleSidebar={toggleSidebar}
            onNew={startNew}
          />

          {/*
            The thread dissolves into the chrome at both ends rather than being
            sliced off by it. Both fades are decoration over a scrolling region,
            so neither may take a click.
          */}
          <div className="relative min-h-0 flex-1">
            <ScrollArea className="h-full">
              {/* Fills the viewport so the opening screen can centre itself in
                  it rather than in an arbitrary slice of it. */}
              <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col px-4 py-6">
                {messages.length === 0 && !busy ? (
                  <Welcome onPick={(example) => void send(example)} />
                ) : (
                  <Thread messages={messages} stages={stages} notices={notices} busy={busy} />
                )}
                <div ref={bottom} />
              </div>
            </ScrollArea>
            <div className="sift-edge-top" aria-hidden />
            <div className="sift-edge-bottom" aria-hidden />
          </div>

          {/* No padding above: the bottom fade ends where this begins, and a
              gap between the two shows as a band of unfaded text. */}
          <div className="px-4 pb-4">
            <Composer
              value={draft}
              onChange={setDraft}
              onSend={() => void send()}
              onStop={stop}
              busy={busy}
              followingOn={lastCoin}
              onClearFollowingOn={() => setLastCoin(null)}
              suggestions={suggestionsFor(lastCoin)}
              onPickSuggestion={(suggestion) => setDraft(suggestion)}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function Welcome({ onPick }: { onPick: (example: string) => void }) {
  return (
    /*
     * Centred, and vertically too. The old opening was a left-aligned heading
     * and a paragraph explaining the product, which read as a landing page
     * bolted to the top of a chat. The claim is the same; it is two lines now,
     * and the orb does the work the paragraph was doing.
     */
    <div className="flex flex-1 flex-col items-center justify-center gap-7 pb-6 text-center">
      <Orb className="sift-arrive" />

      <h1 className="text-2xl leading-snug font-semibold tracking-tight text-balance sm:text-[32px]">
        <span className="sift-rise block" style={{ animationDelay: "160ms" }}>
          Name a coin.
        </span>
        <span className="text-primary sift-rise block" style={{ animationDelay: "260ms" }}>
          I&apos;ll make the call, then score it.
        </span>
      </h1>

      <div className="sift-rise flex flex-wrap justify-center gap-2" style={{ animationDelay: "380ms" }}>
        {OPENING_EXAMPLES.map((example) => (
          <button
            key={example}
            type="button"
            onClick={() => onPick(example)}
            className="border-border text-muted-foreground hover:text-foreground hover:border-primary/40 hover:bg-muted/50 rounded-full border px-3.5 py-2 text-[15px] transition-colors sm:px-3 sm:py-1.5 sm:text-[13px]"
          >
            {example}
          </button>
        ))}
      </div>
    </div>
  );
}

function appendAssistant(
  setMessages: React.Dispatch<React.SetStateAction<readonly ChatMessage[]>>,
  kind: "text" | "error",
  body: string,
): void {
  setMessages((current) => [
    ...current,
    {
      id: `local-${Date.now()}-${current.length}`,
      role: "assistant",
      kind,
      body,
      analysisId: null,
      result: null,
      createdAt: new Date().toISOString(),
      verdict: null,
      fresh: true,
    },
  ]);
}
