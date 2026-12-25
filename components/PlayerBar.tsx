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
  /** Makes the name a button that opens a pop-up */
  onOpen?: () => void;
  openLabel?: string;
  /** A control at the very end of the bar */
  end?: ReactNode;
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
  onOpen,
  openLabel,
  end,
}: Props) {
  const who = (
    <>
      {/* Filled while it is this player's turn */}
      <span
        className={`h-3 w-3 shrink-0 rounded-full border-2 border-[var(--fg)] transition-colors ${active ? "bg-[var(--fg)]" : ""}`}
        aria-hidden
      />
      <span className="min-w-0 truncate">
        <span className="font-semibold">{name}</span>
        <span className="ml-2 text-[0.9375rem] text-[var(--muted)]">{subtitle}</span>
      </span>
    </>
  );
  return (
    <div className="flex h-9 w-full items-center gap-2.5">
      {onOpen ? (
        <button
          type="button"
          aria-haspopup="dialog"
          title={openLabel}
          className="-ml-2 flex h-9 min-w-0 items-center gap-2.5 rounded-lg px-2 text-left hover:bg-[var(--hover)]"
          onClick={onOpen}
          data-testid="open-opponent"
        >
          {who}
          <svg viewBox="0 0 12 8" className="h-2 w-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="m1.500 1.500 4.500 4.500 4.500-4.500" />
          </svg>
          <span className="sr-only">{openLabel}</span>
        </button>
      ) : (
        <span className="flex min-w-0 items-center gap-2.5">{who}</span>
      )}
      <span className="flex-1" />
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
      {end}
    </div>
  );
}
