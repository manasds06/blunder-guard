"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Chess } from "chess.js";
import { Board } from "@/components/Board";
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

  return (
    <div className="board-page">
      <div className="board-width mx-auto pt-[5%]">
        <Board id="opening-board" fen={fen} orientation={line.side} movable={!done} onMove={attempt} />
      </div>

      <aside className="flex min-w-0 flex-col gap-7 lg:pt-6">
        <section className="min-h-[9rem]">
          <h1 className="text-3xl font-semibold leading-none tracking-[-0.035em]">{line.name}</h1>
          <p className="mt-2 leading-snug" role="status" data-testid="opening-status">{message}</p>
          {idea && (
            <p className="card mt-4 p-4 leading-relaxed">
              <span className="font-semibold">Why this move?</span> {idea}
            </p>
          )}
          {done && (
            <button type="button" className="btn btn-primary mt-4" onClick={() => resetLine(line)}>
              Play it again
            </button>
          )}
        </section>

        <section>
          <h2 className="mb-2 border-b border-[var(--border-strong)] pb-1.5 text-lg font-semibold">Openings</h2>
          <div className="-mx-2 flex flex-col">
            {REPERTOIRE.map((l) => (
              <button
                key={l.id}
                type="button"
                aria-pressed={line.id === l.id}
                className={`flex items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-[var(--hover)] ${line.id === l.id ? "bg-[var(--panel-2)]" : ""}`}
                onClick={() => resetLine(l)}
              >
                {/* The side you play */}
                <span
                  className={`h-3.5 w-3.5 shrink-0 rounded-full border-2 border-[var(--fg)] ${l.side === "white" ? "bg-white" : "bg-[var(--fg)]"}`}
                  aria-hidden
                />
                <span className="flex-1 font-semibold">{l.name}</span>
                <span className="text-[0.9375rem] text-[var(--muted)]">
                  {due.includes(l.id) ? "Due for review" : `As ${l.side === "white" ? "White" : "Black"}`}
                </span>
              </button>
            ))}
          </div>
        </section>
      </aside>
    </div>
  );
}
