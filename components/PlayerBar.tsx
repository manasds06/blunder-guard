"use client";

import type { ReactNode } from "react";

type Props = {
  name: string;
  subtitle: string;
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

/** One line above or below the board: who it is and what they are doing. */
export function PlayerBar({
  name,
  subtitle,
  active,
  thinking,
  note,
  statusText,
  statusTestId,
}: Props) {
  return (
    <div className="flex h-9 w-full items-center gap-2.5">
      {/* Filled while it is this player's turn */}
      <span
        className={`h-3 w-3 shrink-0 rounded-full border-2 border-[var(--fg)] transition-colors ${active ? "bg-[var(--fg)]" : ""}`}
        aria-hidden
      />
      <p className="min-w-0 flex-1 truncate">
        <span className="font-semibold">{name}</span>
        <span className="ml-2 text-[0.9375rem] text-[var(--muted)]">{subtitle}</span>
      </p>
      {note && (
        <div className="max-w-[8.5rem] shrink-0 text-right text-sm leading-tight sm:max-w-none">
          {note}
        </div>
      )}
      <div className="flex items-center gap-2">
        {thinking && (
          <span className="flex items-center gap-1" aria-label="thinking">
            <span className="h-1 w-1 animate-pulse rounded-full bg-[var(--fg)] [animation-delay:0ms]" />
            <span className="h-1 w-1 animate-pulse rounded-full bg-[var(--fg)] [animation-delay:150ms]" />
            <span className="h-1 w-1 animate-pulse rounded-full bg-[var(--fg)] [animation-delay:300ms]" />
          </span>
        )}
        {statusText && (
          <span
            className={`tabular text-[0.9375rem] ${
              active ? "font-semibold text-[var(--fg)]" : "text-[var(--muted)]"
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
