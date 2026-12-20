// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
"use client";

import { useEffect, useState } from "react";

/**
 * Reveals text a few characters at a time.
 *
 * This is a presentation flourish, not a claim about the system. The analysis
 * has already arrived in full by the time it is rendered, and the stage list
 * above it is what reports actual work. Revealing the sentence simply makes the
 * answer feel handed over rather than pasted in.
 *
 * The whole reveal is capped, so a long summary does not become a wait: longer
 * text is revealed in bigger steps rather than over a longer time.
 */
const TOTAL_MS = 420;
const FRAME_MS = 16;

export function useTypewriter(text: string, enabled: boolean): { shown: string; done: boolean } {
  const [count, setCount] = useState(enabled ? 0 : text.length);

  // Resetting during render rather than in an effect. Doing it in an effect
  // means a synchronous setState that renders the old text once before the new
  // one, which React rightly complains about.
  const [renderedText, setRenderedText] = useState(text);
  if (renderedText !== text) {
    setRenderedText(text);
    setCount(enabled ? 0 : text.length);
  }

  useEffect(() => {
    if (!enabled || count >= text.length) return;

    // Somebody who has asked for less motion gets the whole thing on the first
    // tick. Expressed as a step size so no state is set from the effect body.
    const reduced =
      typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const steps = Math.max(1, Math.round(TOTAL_MS / FRAME_MS));
    const perStep = reduced ? text.length : Math.max(1, Math.ceil(text.length / steps));

    const timer = setInterval(() => {
      setCount((current) => Math.min(current + perStep, text.length));
    }, FRAME_MS);

    return () => clearInterval(timer);
    // count is deliberately absent: the interval advances it, and depending on
    // it would tear the timer down and rebuild it on every frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, enabled]);

  return { shown: text.slice(0, count), done: count >= text.length };
}
