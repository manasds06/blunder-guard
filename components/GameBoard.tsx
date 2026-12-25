"use client";

import { useMemo } from "react";
import { HeatBoard } from "@/components/HeatBoard";
import { boardTheme } from "@/lib/ui/board";
import { Chessboard, type PieceDropHandlerArgs } from "react-chessboard";

import { useTapToMove } from "@/components/useTapToMove";

type Props = {
  fen: string;
  orientation: "white" | "black";
  allowMoves: boolean;
  lastMove: { from: string; to: string } | null;
  hintArrow: { from: string; to: string } | null;
  onMove: (from: string, to: string) => boolean;
  /** Players at this level often go wrong here */
  hot: boolean;
  /** Show the heat of the position */
  heat: boolean;
};

/**
 * Thin board wrapper around react-chessboard v5 options API.
 * Pattern: Presentational component — no chess rules here; parent validates.
 */
export function GameBoard({
  fen,
  orientation,
  allowMoves,
  lastMove,
  hintArrow,
  onMove,
  hot,
  heat,
}: Props) {
  const { tapStyles, onSquareClick } = useTapToMove({ fen, enabled: allowMoves, onMove });

  const squareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {};
    if (lastMove) {
      styles[lastMove.from] = { boxShadow: "inset 0 0 0 3px rgba(255, 255, 255, 0.4)" };
      styles[lastMove.to] = { boxShadow: "inset 0 0 0 3px rgba(255, 255, 255, 0.8)" };
    }
    for (const [square, style] of Object.entries(tapStyles)) {
      styles[square] = { ...styles[square], ...style };
    }
    return styles;
  }, [lastMove, tapStyles]);

  const arrows = useMemo(() => {
    if (!hintArrow) return [];
    return [
      {
        startSquare: hintArrow.from,
        endSquare: hintArrow.to,
        color: "#ffffff",
      },
    ];
  }, [hintArrow]);

  const options = useMemo(
    () => ({
      id: "blunder-guard-board",
      position: fen,
      boardOrientation: orientation,
      allowDragging: allowMoves,
      squareStyles,
      onSquareClick,
      arrows,
      allowDrawingArrows: false,
      ...boardTheme,
      onPieceDrop: ({
        sourceSquare,
        targetSquare,
      }: PieceDropHandlerArgs): boolean => {
        if (!targetSquare || !allowMoves) return false;
        return onMove(sourceSquare, targetSquare);
      },
    }),
    [fen, orientation, allowMoves, squareStyles, arrows, onMove, onSquareClick],
  );

  return (
    <HeatBoard fen={fen} orientation={orientation} hot={hot} heat={heat}>
      <div className="h-full" data-testid="game-board">
        <Chessboard options={options} />
      </div>
    </HeatBoard>
  );
}
