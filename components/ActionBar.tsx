"use client";

import type { GameStatus } from "@/hooks/useChessGame";

type Props = {
  status: GameStatus;
  hintsRemaining: number;
  onNewGame: () => void;
  onResign: () => void;
  onTakeback: () => void;
  onHint: () => void;
};

/** Horizontal toolbar under the board — primary game actions always in reach. */
export function ActionBar({
  status,
  hintsRemaining,
  onNewGame,
  onResign,
  onTakeback,
  onHint,
}: Props) {
  const playing = status === "playing" || status === "thinking";

  return (
    <div className="grid w-full grid-cols-4 gap-2">
      <button
        type="button"
        className="btn whitespace-nowrap px-1 btn-primary"
        onClick={onNewGame}
        data-testid="new-game"
      >
        New game
      </button>
      <button
        type="button"
        className="btn whitespace-nowrap px-1 btn-ghost"
        onClick={onHint}
        disabled={!playing || hintsRemaining <= 0}
        data-testid="hint"
      >
        Hint
        <span className="tabular text-[0.875rem] text-[var(--muted)]">
          {hintsRemaining}
        </span>
      </button>
      <button
        type="button"
        className="btn whitespace-nowrap px-1 btn-ghost"
        onClick={onTakeback}
        disabled={!playing}
        data-testid="takeback"
      >
        Takeback
      </button>
      <button
        type="button"
        className="btn whitespace-nowrap px-1 btn-ghost "
        onClick={onResign}
        disabled={!playing}
      >
        Resign
      </button>
    </div>
  );
}
