"use client";

import type { Reading } from "@/hooks/useRisk";
import { duskOf } from "@/lib/coach/light";
import type { Classification, MistakeReport } from "@/lib/coach/detector";

const VERDICT: Record<Classification, string> = {
  BLUNDER: "Blunder",
  MISTAKE: "Mistake",
  INACCURACY: "Inaccuracy",
  BEST: "Best",
  OK: "",
  BOOK: "",
};

export type CoachFeedItem = {
  ply: number;
  report: MistakeReport;
  explanation?: string;
  explaining?: boolean;
};

type Props = {
  items: CoachFeedItem[];
  activePly?: number | null;
  /** How risky each turn was, for its shadow */
  readings: Reading[];
  onSelect: (ply: number) => void;
  summary?: {
    blunders: number;
    mistakes: number;
    inaccuracies: number;
    best: number;
  };
  /** The worst mistake of a finished game, explained */
  biggestLesson?: string;
  gameOver: boolean;
};

/** Compact move feed — explanations auto-appear in the banner above the board. */
export function CoachPanel({
  items,
  activePly,
  readings,
  onSelect,
  summary,
  biggestLesson,
  gameOver,
}: Props) {
  const risk = new Map(readings.map((r) => [r.ply, r.logit]));

  return (
    <div className="flex flex-col gap-3">
      {gameOver && summary && (
        <div className="rounded-md border border-[var(--border)] bg-[var(--panel)] p-3">
          <p className="label">After the game</p>
          <p className="mt-1.5 tabular text-sm text-[var(--fg)]/80">
            {summary.blunders} blunders, {summary.mistakes} mistakes, {summary.inaccuracies} inaccuracies,{" "}
            {summary.best} best moves
          </p>
          {biggestLesson && (
            <p className="mt-2 text-sm leading-relaxed" data-testid="biggest-lesson">
              <span className="text-[var(--accent)]">Biggest lesson:</span> {biggestLesson}
            </p>
          )}
        </div>
      )}

      <ul
        className="max-h-[24rem] overflow-y-auto"
        data-testid="coach-feed"
      >
        {items.length === 0 && (
          <li className="text-sm text-[var(--muted)]">
            Your moves will be listed here. Select one to see the coach’s verdict again.
          </li>
        )}
        {/* Newest first, so the last verdict is always in view */}
        {items.toReversed().map(({ ply, report, explaining }) => {
          const logit = risk.get(ply) ?? null;
          return (
            <li key={ply}>
              <button
                type="button"
                className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1 text-left ${
                  activePly === ply ? "bg-[var(--panel-2)]" : "hover:bg-[var(--hover)]"
                }`}
                onClick={() => onSelect(ply)}
              >
                <span className="tabular w-6 text-sm text-[var(--muted)]">{Math.floor(ply / 2) + 1}</span>
                <span className="w-14 font-semibold">{report.san}</span>
                <span className="flex flex-1 items-center" aria-hidden>
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--fg)]" />
                  {logit !== null && <span className="shadow-side" style={{ width: `${4 + duskOf(logit) * 88}%` }} />}
                </span>
                <span className={`text-sm ${report.classification === "BLUNDER" || report.classification === "MISTAKE" ? "font-semibold text-[var(--danger)]" : "text-[var(--muted)]"}`}>{explaining ? "…" : VERDICT[report.classification]}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
