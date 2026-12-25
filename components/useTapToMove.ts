"use client";

import { useMemo, useState } from "react";
import type { SquareHandlerArgs } from "react-chessboard";
import { legalTargets } from "@/lib/chess/moves";

/**
 * Tap a piece, then tap where it goes. Works beside dragging, and is the
 * easier way to move on a phone. Shows the legal squares for the tapped piece.
 */
export function useTapToMove(opts: {
  fen: string;
  enabled: boolean;
  onMove: (from: string, to: string) => void;
}) {
  const { fen, enabled, onMove } = opts;
  const [picked, setPicked] = useState<{ square: string; fen: string } | null>(null);
  // A selection belongs to one position; once the board changes it is void
  const from = enabled && picked?.fen === fen ? picked.square : null;
  const targets = useMemo(() => (from ? legalTargets(fen, from) : []), [fen, from]);

  const styles = useMemo(() => {
    const out: Record<string, React.CSSProperties> = {};
    if (!from) return out;
    out[from] = { boxShadow: "inset 0 0 0 3px rgba(223,169,63,0.9)" };
    for (const t of targets) {
      out[t] = { backgroundImage: "radial-gradient(circle, rgba(223,169,63,0.75) 20%, transparent 22%)" };
    }
    return out;
  }, [from, targets]);

  function onSquareClick({ square }: SquareHandlerArgs) {
    if (!enabled) return;
    if (from && targets.includes(square)) {
      setPicked(null);
      onMove(from, square);
    } else if (square !== from && legalTargets(fen, square).length > 0) {
      setPicked({ square, fen });
    } else {
      setPicked(null);
    }
  }

  return { tapStyles: styles, onSquareClick };
}
