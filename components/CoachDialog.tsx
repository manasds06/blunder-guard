"use client";

import type { ReactNode } from "react";
import { CloseButton } from "@/components/Dialog";
import type { CoachFeedItem } from "@/hooks/useCoach";
import type { Classification } from "@/lib/coach/detector";
import { uciToSan } from "@/lib/coach/templates";

const VERDICT: Record<Classification, string> = {
  BLUNDER: "Blunder",
  MISTAKE: "Mistake",
  INACCURACY: "Inaccuracy",
  BEST: "Good move",
  OK: "Okay",
  BOOK: "Book move",
};

/** The coach's speech bubble. It sits beside the board and never blocks the next move. */
function Bubble({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <div role="dialog" aria-label="Coach" className="popup coach-bubble relative p-5" data-testid="coach-dialog">
      <div className="absolute right-4 top-3">
        <CloseButton onClick={onClose} />
      </div>
      {children}
    </div>
  );
}

/** What the coach thinks of one move. */
export function CoachVerdict({ san, item, onShowBestMove, onClose }: {
  san: string;
  /** Missing while the engine is still looking */
  item?: CoachFeedItem;
  /** Missing while the best move is already on the board */
  onShowBestMove?: () => void;
  onClose: () => void;
}) {
  const report = item?.report;
  const verdict = report?.classification;
  const color =
    verdict === "BLUNDER" || verdict === "MISTAKE"
      ? "text-[var(--danger)]"
      : verdict === "BEST"
        ? "text-[var(--ok)]"
        : "";

  return (
    <Bubble onClose={onClose}>
      <div aria-live="polite">
        <p className="pr-9 text-xl font-semibold tracking-[-0.02em]">
          {verdict ? (
            <>
              <span className={color} data-testid="coach-verdict">{VERDICT[verdict]}</span>
              <span className="ml-2 font-normal text-[var(--muted)]">{san}</span>
            </>
          ) : (
            <span className="text-[var(--muted)]">Looking at {san}…</span>
          )}
        </p>
        {report && (
          <p className="mt-2 max-h-40 overflow-y-auto leading-relaxed">
            {item.explanation ?? "Finding the words…"}
          </p>
        )}
      </div>
      {report?.bestMove && verdict !== "BEST" && onShowBestMove && (
        <button type="button" className="btn btn-quiet mt-4" onClick={onShowBestMove} data-testid="show-best-move">
          Show best move ({uciToSan(report.fenBefore, report.bestMove) ?? report.bestMove})
        </button>
      )}
    </Bubble>
  );
}

/** The coach after a finished game. */
export function CoachSummary({ title, summary, lesson, quote, onNewGame, onClose }: {
  title: string;
  summary: { blunders: number; mistakes: number; inaccuracies: number; best: number };
  lesson?: string;
  quote?: string;
  onNewGame: () => void;
  onClose: () => void;
}) {
  const counts = [
    ["Best moves", summary.best],
    ["Inaccuracies", summary.inaccuracies],
    ["Mistakes", summary.mistakes],
    ["Blunders", summary.blunders],
  ] as const;
  return (
    <Bubble onClose={onClose}>
      <p className="pr-9 text-xl font-semibold tracking-[-0.02em]">{title}</p>
      {quote && <p className="mt-1 text-[var(--muted)]">“{quote}”</p>}
      <dl className="mt-3 grid grid-cols-[1fr_auto_1fr_auto] gap-x-3 gap-y-1">
        {counts.map(([label, n]) => (
          <div key={label} className="contents">
            <dt className="text-[var(--muted)]">{label}</dt>
            <dd className="tabular pr-2 text-right font-semibold">{n}</dd>
          </div>
        ))}
      </dl>
      {lesson && (
        <p className="mt-3 max-h-36 overflow-y-auto leading-relaxed" data-testid="biggest-lesson">
          <span className="font-semibold">Biggest lesson:</span> {lesson}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={onNewGame}>Play again</button>
        {/* A full page load, so the analysis starts with the saved game */}
        <a className="btn btn-quiet" href="/analyze?game=last">Analyze this game</a>
      </div>
    </Bubble>
  );
}
