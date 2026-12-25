"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Chess } from "chess.js";
import { HeatBoard } from "@/components/HeatBoard";
import { boardTheme } from "@/lib/ui/board";
import { Chessboard, type PieceDropHandlerArgs } from "react-chessboard";
import { useTapToMove } from "@/components/useTapToMove";
import { isLegalMove, playUci } from "@/lib/chess/moves";
import { REPERTOIRE, type OpeningLine } from "@/lib/openings/repertoire";
import { getDueReviews, scheduleReview } from "@/lib/puzzles/srs";

/** The line's position after its first `ply` moves. */
function positionAt(line: OpeningLine, ply: number): Chess {
  const chess = new Chess();
  for (const uci of line.ucis.slice(0, ply)) playUci(chess, uci);
  return chess;
}

/** Black lines start after White's first move. */
const startPly = (l: OpeningLine) => (l.side === "white" ? 0 : 1);

const startMessage = (l: OpeningLine) =>
  `You are ${l.side === "white" ? "White" : "Black"} — play the book move`;

export function OpeningsScreen() {
  const [line, setLine] = useState<OpeningLine>(REPERTOIRE[0]!);
  const [ply, setPly] = useState(startPly(REPERTOIRE[0]!));
  const [message, setMessage] = useState(startMessage(REPERTOIRE[0]!));
  const [idea, setIdea] = useState<string>();
  /** A miss anywhere in the run means the line should come back for review */
  const [missed, setMissed] = useState(false);
  const [due, setDue] = useState<string[]>([]);

  const fen = useMemo(() => positionAt(line, ply).fen(), [line, ply]);
  const done = ply >= line.ucis.length;

  useEffect(() => {
    void getDueReviews("opening").then(setDue);
  }, []);

  const resetLine = useCallback((l: OpeningLine) => {
    setLine(l);
    setPly(startPly(l));
    setIdea(undefined);
    setMissed(false);
    setMessage(startMessage(l));
  }, []);

  const attempt = useCallback(
    (from: string, to: string): boolean => {
      const expected = line.ucis[ply];
      // An illegal drop is a slip of the hand, not a wrong answer
      if (!expected || !isLegalMove(fen, from, to)) return false;

      const chess = new Chess(fen);
      const san = playUci(chess, expected).san;
      if (from + to !== expected.slice(0, 4)) {
        setMessage(`Off-book. The book move here is ${san} — try it.`);
        setMissed(true);
        return false;
      }

      setIdea(line.ideas[san]);
      const next = Math.min(ply + 2, line.ucis.length);
      setPly(next);
      if (next >= line.ucis.length) {
        setMessage(missed ? "Line complete — it will come back tomorrow." : "Line complete!");
        void scheduleReview(line.id, "opening", !missed)
          .then(() => getDueReviews("opening"))
          .then(setDue);
      } else {
        setMessage("Good — keep going");
      }
      return true;
    },
    [fen, line, missed, ply],
  );

  const onDrop = useCallback(
    ({ sourceSquare, targetSquare }: PieceDropHandlerArgs) =>
      targetSquare ? attempt(sourceSquare, targetSquare) : false,
    [attempt],
  );
  const { tapStyles, onSquareClick } = useTapToMove({ fen, enabled: !done, onMove: attempt });

  const options = useMemo(
    () => ({
      id: "opening-board",
      position: fen,
      boardOrientation: line.side,
      allowDragging: !done,
      squareStyles: tapStyles,
      onSquareClick,
      ...boardTheme,
      onPieceDrop: onDrop,
    }),
    [fen, line, done, onDrop, tapStyles, onSquareClick],
  );

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[1fr_280px]">
      <div className="flex flex-col items-center gap-4">
        <div className="board-width">
          <h1 className="mt-1 text-4xl font-bold tracking-[-0.035em]">
            Opening trainer
          </h1>
        </div>
        <div className="board-width">
          <HeatBoard fen={fen} orientation={line.side}>
            <Chessboard options={options} />
          </HeatBoard>
        </div>
        <p
          className="tabular text-sm text-[var(--fg)]/80"
          data-testid="opening-status"
        >
          {message}
        </p>
        {idea && (
          <p className="card max-w-md p-3 text-sm leading-relaxed text-[var(--muted)]">
            <span className="text-[var(--accent)]">Why this move?</span> {idea}
          </p>
        )}
        {done && (
          <button type="button" className="btn btn-primary" onClick={() => resetLine(line)}>
            Play it again
          </button>
        )}
      </div>
      <aside className="flex flex-col gap-1.5">
        <p className="label mb-1.5">Lines</p>
        {REPERTOIRE.map((l) => (
          <button
            key={l.id}
            type="button"
            className={`rounded-md border px-3 py-2.5 text-left transition-colors ${
              line.id === l.id
                ? "border-[var(--accent)]/50 bg-[var(--accent-dim)]"
                : "border-[var(--border)] bg-[var(--panel)] hover:border-[var(--border-strong)]"
            }`}
            onClick={() => resetLine(l)}
          >
            <span className="text-[0.9375rem] font-medium">{l.name}</span>
            <span className="mt-0.5 block tabular text-[0.875rem] text-[var(--muted)]">
              {l.side}
              {due.includes(l.id) && <span className="text-[var(--accent)]">, due for review</span>}
            </span>
          </button>
        ))}
      </aside>
    </div>
  );
}
