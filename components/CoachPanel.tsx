"use client";

import type { Reading } from "@/hooks/useRisk";
import { BANDS, inkOn, riskBand } from "@/lib/chess/heat";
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
  /** How risky each turn was, for its color */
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
  const heat = new Map(readings.map((r) => [r.ply, r.logit]));

  return (
    <div className="flex flex-col gap-3">
      {gameOver && summary && (
        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3">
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
        className="max-h-[34rem] space-y-[3px] overflow-y-auto"
        data-testid="coach-feed"
      >
        {items.length === 0 && (
          <li className="text-sm text-[var(--muted)]">
            Your moves will be listed here. Select one to see the coach’s verdict again.
          </li>
        )}
        {/* Newest first, so the last verdict is always in view */}
        {items.toReversed().map(({ ply, report, explaining }) => {
          const logit = heat.get(ply) ?? null;
          const band = logit === null ? null : riskBand(logit);
          return (
            <li key={ply}>
              <button
                type="button"
                className={`flex w-full items-center gap-2.5 rounded px-3 py-1.5 text-left font-semibold ${
                  activePly === ply ? "outline-2 -outline-offset-2 outline-[var(--fg)]" : "hover:brightness-110"
                }`}
                style={band === null ? { background: "var(--panel-2)" } : { background: BANDS[band], color: inkOn(band) }}
                onClick={() => onSelect(ply)}
              >
                <span className="tabular w-6 text-sm opacity-75">{Math.floor(ply / 2) + 1}</span>
                <span>{report.san}</span>
                <span className="ml-auto text-sm">{explaining ? "…" : VERDICT[report.classification]}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
