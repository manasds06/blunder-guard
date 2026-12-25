"use client";

import type { ReactNode } from "react";

type Props = {
  name: string;
  subtitle: string;
  /** Avatar hue; null renders a neutral "you" avatar */
  hue: number | null;
  initial: string;
  /** Highlights the bar when it's this player's turn */
  active: boolean;
  /** Shows an animated thinking indicator */
  thinking?: boolean;
  /** Short message between the name and the status */
  note?: ReactNode;
  /** Right-aligned status text */
  statusText?: string;
  statusTestId?: string;
};

/** Player capsule above/below the board — chess.com-style, in our design language. */
export function PlayerBar({
  name,
  subtitle,
  hue,
  initial,
  active,
  thinking,
  note,
  statusText,
  statusTestId,
}: Props) {
  return (
    <div
      className={`flex w-full items-center gap-3 rounded-[3px] border px-3 py-2 transition-colors ${
        active
          ? "border-[var(--fg)] bg-[var(--panel)]"
          : "border-[var(--border)] bg-[var(--panel-2)]"
      }`}
    >
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[3px] tabular text-sm font-semibold"
        style={
          hue != null
            ? { background: `hsl(${hue} 42% 32%)`, color: "var(--bg)" }
            : {
                background: "var(--panel-2)",
                color: "var(--fg)",
                border: "1px solid var(--border-strong)",
              }
        }
        aria-hidden
      >
        {initial}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium leading-tight">{name}</p>
        <p className="truncate tabular text-[0.875rem] text-[var(--muted)]">
          {subtitle}
        </p>
      </div>
      {note && (
        <div className="max-w-[8.5rem] shrink-0 text-right text-sm leading-tight sm:max-w-none">
          {note}
        </div>
      )}
      <div className="flex items-center gap-2">
        {thinking && (
          <span className="flex items-center gap-1" aria-label="thinking">
            <span className="h-1 w-1 animate-pulse rounded-full bg-[var(--accent)] [animation-delay:0ms]" />
            <span className="h-1 w-1 animate-pulse rounded-full bg-[var(--accent)] [animation-delay:150ms]" />
            <span className="h-1 w-1 animate-pulse rounded-full bg-[var(--accent)] [animation-delay:300ms]" />
          </span>
        )}
        {statusText && (
          <span
            className={`tabular text-[0.9375rem] ${
              active ? "text-[var(--accent)]" : "text-[var(--muted)]"
            }`}
            data-testid={statusTestId}
          >
            {statusText}
          </span>
        )}
      </div>
    </div>
  );
}
