// free signals: https://194-242-56-10.sslip.io/m/gh
"use client";

/**
 * Where to go next, reachable without the mouse.
 *
 * Translucent rather than opaque, so the thread stays faintly visible through
 * it. That is the whole reason it can sit over the conversation without feeling
 * like a modal: you can still see roughly where you are.
 *
 * Presentational on purpose. An earlier version listened on the window, which
 * meant Enter was handled twice: once to send the message and once to choose a
 * suggestion, so sending a request refilled the box with something nobody asked
 * for. Keys belong to the textarea, which is the thing actually focused.
 */
export function Suggestions({
  suggestions,
  active,
  onHover,
  onPick,
}: {
  suggestions: readonly string[];
  active: number;
  onHover: (index: number) => void;
  onPick: (suggestion: string) => void;
}) {
  return (
    <div className="absolute right-0 bottom-full left-0 mb-3 overflow-hidden rounded-[20px] border-border bg-tint border shadow-2xl shadow-black/20 backdrop-blur-2xl">
      {/* A phone has no arrow keys, no return key and no escape, so the hints
          are a desktop idea and a plain label takes their place. */}
      <p className="text-muted-foreground px-4 pt-3.5 pb-1 text-[13px] sm:hidden">Suggestions</p>

      <div className="hidden items-center gap-4 px-4 pt-3.5 pb-1 text-[13px] sm:flex">
        <span className="text-muted-foreground flex items-center gap-1.5">
          <Key>&uarr;</Key>
          <Key>&darr;</Key>
          <span className="ml-0.5">to navigate</span>
        </span>
        <span className="text-muted-foreground flex items-center gap-1.5">
          <Key>&crarr;</Key>
          <span className="ml-0.5">to select</span>
        </span>
        <span className="text-muted-foreground ml-auto flex items-center gap-1.5">
          <Key wide>esc</Key>
          <span className="ml-0.5">to close</span>
        </span>
      </div>

      <ul className="flex flex-col items-start gap-0.5 p-2.5">
        {suggestions.map((suggestion, index) => (
          <li key={suggestion} className="w-full">
            <button
              type="button"
              // Pointer down rather than click: the composer blurs on click and
              // would close this before the choice registered.
              onMouseDown={(event) => {
                event.preventDefault();
                onPick(suggestion);
              }}
              onMouseEnter={() => onHover(index)}
              /*
               * The highlight hugs its text instead of spanning the row. A
               * full-width bar reads as a table selection; a pill reads as the
               * one thing you are about to pick.
               */
              className={`flex max-w-full items-center gap-3.5 rounded-xl px-3 py-3 text-left text-[15px] transition-colors sm:py-2.5 ${
                index === active ? "bg-tint-strong text-foreground" : "text-foreground/85"
              }`}
            >
              <span
                className={`shrink-0 text-base leading-none ${
                  index === active ? "text-foreground" : "text-muted-foreground"
                }`}
                aria-hidden
              >
                &rarr;
              </span>
              <span className="truncate">{suggestion}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Filled rather than outlined, which is how a key looks when it is a key and not a border. */
function Key({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <kbd
      className={`text-foreground/70 grid h-5 place-items-center bg-tint-strong rounded-md font-sans text-[11px] leading-none ${
        wide ? "px-1.5" : "w-5"
      }`}
    >
      {children}
    </kbd>
  );
}
