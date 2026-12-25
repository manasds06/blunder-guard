"use client";

import { useMemo } from "react";
import { ChartFrame } from "@/components/ChartFrame";
import { boardTheme } from "@/lib/ui/board";
import { Chessboard, type PieceDropHandlerArgs } from "react-chessboard";

import { DangerMap, controlStyles } from "@/components/DangerMap";
import { boardControl } from "@/lib/chess/control";
import { useTapToMove } from "@/components/useTapToMove";

type Props = {
  fen: string;
  orientation: "white" | "black";
  allowMoves: boolean;
  lastMove: { from: string; to: string } | null;
  hintArrow: { from: string; to: string } | null;
  onMove: (from: string, to: string) => boolean;
  /** Players at this level often go wrong here */
  danger: boolean;
  dangerMap: boolean;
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
  danger,
  dangerMap,
}: Props) {
  const control = useMemo(
    () => (dangerMap ? boardControl(fen, orientation === "white" ? "w" : "b") : null),
    [dangerMap, fen, orientation],
  );
  const { tapStyles, onSquareClick } = useTapToMove({ fen, enabled: allowMoves, onMove });

  const squareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = control ? controlStyles(control) : {};
    if (lastMove) {
      styles[lastMove.from] = { backgroundColor: "var(--land)" };
      styles[lastMove.to] = { backgroundColor: "var(--land-strong)" };
    }
    for (const [square, style] of Object.entries(tapStyles)) {
      styles[square] = { ...styles[square], ...style };
    }
    return styles;
  }, [control, lastMove, tapStyles]);

  const arrows = useMemo(() => {
    if (!hintArrow) return [];
    return [
      {
        startSquare: hintArrow.from,
        endSquare: hintArrow.to,
        color: "#1b5e87",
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
    <ChartFrame danger={danger}>
      <div className="absolute inset-0" data-testid="game-board">
        <Chessboard options={options} />
      </div>
      {control && <DangerMap control={control} orientation={orientation} />}
    </ChartFrame>
  );
}
