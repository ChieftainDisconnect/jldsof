"use client";

import { useEffect, useRef, useState } from "react";

import { ModelPanel } from "@/components/chat/model-panel";
import { Suggestions } from "@/components/chat/suggestions";

/**
 * The composer.
 *
 * Everything the reader can do sits in one bordered block: what the next
 * request will carry, the request itself, and the machinery running it. The
 * border lights up on focus, which is the only place in the interface that
 * animates on its own.
 */
export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  busy,
  followingOn,
  onClearFollowingOn,
  suggestions,
  onPickSuggestion,
}: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  busy: boolean;
  /** The coin sift will assume you mean if you do not name one. */
  followingOn: string | null;
  onClearFollowingOn: () => void;
  suggestions: readonly string[];
  onPickSuggestion: (suggestion: string) => void;
}) {
  const [focused, setFocused] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);

  // Grows with the text to a few lines, then scrolls. A request is a sentence,
  // not an essay, so the ceiling is low on purpose.
  useEffect(() => {
    const element = input.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 140)}px`;
  }, [value]);

  const canSend = value.trim().length > 0 && !busy;
  const suggestionsOpen = showSuggestions && suggestions.length > 0 && value.trim().length === 0;

  /**
   * Sending closes the palette.
   *
   * Focus stays in the box after a send, so without this the suggestions
   * reopened the instant the draft cleared and sat on top of the answer that
   * had just arrived. It comes back when the box is focused afresh.
   */
  function submit() {
    setShowSuggestions(false);
    onSend();
  }

  function pick(suggestion: string) {
    setShowSuggestions(false);
    setActiveSuggestion(0);
    onPickSuggestion(suggestion);
  }

  /**
   * One place decides what a key means, and it is the element with focus.
   * The palette only gets a key when it is actually open.
   */
  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape") {
      setShowSuggestions(false);
      return;
    }

    if (suggestionsOpen && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : suggestions.length - 1;
      setActiveSuggestion((current) => (current + step) % suggestions.length);
      return;
    }

    if (event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();

    // Typing ahead during a run is fine; sending on top of one is not.
    if (busy) return;

    if (suggestionsOpen) {
      const choice = suggestions[activeSuggestion];
      if (choice) pick(choice);
      return;
    }

    if (canSend) submit();
  }

  return (
    <div className="relative mx-auto w-full max-w-2xl">
      {suggestionsOpen && (
        <Suggestions
          suggestions={suggestions}
          active={activeSuggestion}
          onHover={setActiveSuggestion}
          onPick={pick}
        />
      )}

      <div
        className={`bg-surface-raised overflow-hidden rounded-[20px] border transition-colors ${
          focused ? "border-primary/70 ring-primary/15 ring-4" : "border-border"
        }`}
      >
        {followingOn && (
          /*
           * A tinted band rather than a bordered strip. What the next request
           * carries is the first thing worth seeing, so it gets the accent and
           * the full width instead of a caption's worth of attention.
           */
          <div className="bg-primary/15 flex items-center gap-3 px-4 py-3 text-[14px]">
            <span className="text-primary/90 shrink-0 text-base leading-none" aria-hidden>
              &#8618;
            </span>
            <span className="text-foreground/90 min-w-0 flex-1 truncate">
              Following on from <span className="font-medium">{followingOn}</span>
            </span>
            <button
              type="button"
              onClick={onClearFollowingOn}
              aria-label="Stop following on"
              className="text-foreground/60 hover:text-foreground grid size-5 shrink-0 place-items-center rounded text-base leading-none"
            >
              &times;
            </button>
          </div>
        )}

        <textarea
          ref={input}
          rows={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => {
            setFocused(true);
            setShowSuggestions(true);
          }}
          onBlur={() => setFocused(false)}
          onKeyDown={onKeyDown}
          placeholder="Ask about any coin in the top 100"
          aria-label="Ask for an analysis"
          /* 16px on a phone is not a style choice: Safari zooms the whole page
             in on focus when a field's text is smaller than that. */
          className="placeholder:text-muted-foreground/60 caret-primary sift-no-scrollbar w-full resize-none bg-transparent px-4 pt-4 pb-2 text-base leading-relaxed outline-none disabled:opacity-60 sm:text-[15px]"
        />

        <div className="flex items-center justify-between gap-2 px-3 pt-1 pb-3">
          <ModelPanel />

          <button
            type="button"
            onClick={busy ? onStop : submit}
            disabled={!busy && !canSend}
            aria-label={busy ? "Stop" : "Send"}
            /* Springs back under the finger, and the arrow lifts on hover. */
            className="bg-primary text-primary-foreground focus-visible:ring-ring group grid size-10 place-items-center rounded-full sm:size-9 transition-[transform,opacity] duration-150 ease-out focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent focus-visible:outline-none active:scale-90 disabled:opacity-25 disabled:active:scale-100"
          >
            {busy ? (
              // A filled square, which is what stop looks like everywhere.
              <svg viewBox="0 0 16 16" className="size-[14px]" fill="currentColor" aria-hidden>
                <rect x="3" y="3" width="10" height="10" rx="2.5" />
              </svg>
            ) : (
              <svg
                viewBox="0 0 16 16"
                className="size-[18px] transition-transform duration-150 ease-out group-enabled:group-hover:-translate-y-0.5"
                fill="none"
                aria-hidden
              >
                <path
                  d="M8 13V3M8 3L3.5 7.5M8 3l4.5 4.5"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/*
        Stated here rather than left to be discovered. Somebody who assumes the
        thread is remembered would be wrong about what they are reading.
      */}
      <p className="text-muted-foreground/60 mt-2.5 text-center text-[11px]">
        Each request is analysed on its own. sift carries the last coin you named, not the conversation.
      </p>
    </div>
  );
}
