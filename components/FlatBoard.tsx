"use client";

import { useMemo } from "react";
import { Chessboard, type PieceDropHandlerArgs } from "react-chessboard";
import type { BoardProps } from "@/components/Board";
import { useTapToMove } from "@/components/useTapToMove";
import { boardTheme } from "@/lib/ui/board";

const never = () => false;

/** The plain 2D board. */
export function FlatBoard({ id, fen, orientation = "white", movable = false, onMove = never, lastMove, arrow }: BoardProps) {
  const { tapStyles, onSquareClick } = useTapToMove({ fen, enabled: movable, onMove });
  const options = useMemo(() => {
    const squareStyles: Record<string, React.CSSProperties> = {};
    if (lastMove) for (const s of [lastMove.from, lastMove.to]) squareStyles[s] = { backgroundColor: "rgba(222, 164, 45, 0.55)" };
    for (const [s, style] of Object.entries(tapStyles)) squareStyles[s] = { ...squareStyles[s], ...style };
    return {
      id,
      position: fen,
      boardOrientation: orientation,
      allowDragging: movable,
      squareStyles,
      onSquareClick,
      arrows: arrow ? [{ startSquare: arrow.from, endSquare: arrow.to, color: "#1d3fbb" }] : [],
      allowDrawingArrows: false,
      ...boardTheme,
      onPieceDrop: ({ sourceSquare, targetSquare }: PieceDropHandlerArgs) =>
        targetSquare && movable ? onMove(sourceSquare, targetSquare) : false,
    };
  }, [id, fen, orientation, movable, onMove, lastMove, arrow, tapStyles, onSquareClick]);
  return (
    <div className="mx-auto w-full max-w-[max(18rem,calc(100svh-14.5rem))]" data-board={id} data-flat>
      <Chessboard options={options} />
    </div>
  );
}
