// free signals: https://194-242-56-10.sslip.io/m/gh
"use client";

import { Moon, Sun } from "lucide-react";

const STORAGE_KEY = "sift-theme";

/**
 * The theme, applied before the first paint.
 *
 * Inline and synchronous in the head: a theme restored from an effect arrives
 * one frame after the page does, and that frame is a white flash in a dark room.
 * The class is on the html element already, so this only ever corrects it.
 */
export const THEME_SCRIPT = `try{var t=localStorage.getItem(${JSON.stringify(STORAGE_KEY)});if(!t)t=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";document.documentElement.classList.toggle("dark",t!=="light")}catch(e){}`;

/**
 * Light and dark, switched by hand.
 *
 * Both icons are rendered and CSS picks one. Reading the current theme into
 * React state instead would mean the server rendering a guess and the client
 * correcting it, which is a hydration mismatch for the sake of one glyph.
 */
export function ThemeToggle({ className = "" }: { className?: string }) {
  function toggle() {
    const dark = document.documentElement.classList.toggle("dark");
    try {
      localStorage.setItem(STORAGE_KEY, dark ? "dark" : "light");
    } catch {
      // Private windows refuse to store this. The theme still switches; it
      // simply will not be remembered, which is not worth a warning.
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Switch theme"
      title="Switch theme"
      className={className}
    >
      <Sun className="size-4 dark:hidden" aria-hidden />
      <Moon className="hidden size-4 dark:block" aria-hidden />
    </button>
  );
}
