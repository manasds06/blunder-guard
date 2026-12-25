"use client";

import { duskOf } from "@/lib/coach/light";
import type { Classification } from "@/lib/coach/detector";

const MARK: Partial<Record<Classification, string>> = { BLUNDER: "??", MISTAKE: "?", INACCURACY: "?!" };

type Props = {
  history: string[];
  /** Half-move shown on the board; null = the live position */
  viewIndex: number | null;
  onScrub: (index: number) => void;
  verdicts: Record<number, Classification>;
  /** How risky the player's turns were: half-move to the model's reading */
  risk: Map<number, number | null>;
  /** For games that start from a set position */
  firstMove?: { number: number; blackStarts: boolean };
};

/** Every move of the game, with the coach's marks and each turn's shadow. */
export function MoveList({ history, viewIndex, onScrub, verdicts, risk, firstMove }: Props) {
  const { number, blackStarts } = firstMove ?? { number: 1, blackStarts: false };
  const shift = blackStarts ? 1 : 0;
  const rows = Array.from({ length: Math.ceil((history.length + shift) / 2) }, (_, r) => r);

  const move = (ply: number) => {
    const san = history[ply];
    if (san === undefined) return <span key={ply}>{ply < 0 ? "…" : ""}</span>;
    const verdict = verdicts[ply];
    const mark = verdict && MARK[verdict];
    return (
      <button
        key={ply}
        type="button"
        data-verdict={verdict}
        data-mark={mark}
        aria-label={mark ? `${san}, ${verdict.toLowerCase()}` : undefined}
        aria-current={viewIndex === ply || undefined}
        className={`move justify-self-start rounded-md px-2 py-1 text-left ${
          viewIndex === ply ? "bg-[var(--fg)] text-white" : "hover:bg-[var(--hover)]"
        } ${ply === history.length - 1 ? "font-semibold" : ""}`}
        onClick={() => onScrub(ply)}
      >
        {san}
      </button>
    );
  };

  return (
    // Reversed, so the list stays scrolled to the newest move
    <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
      <ol className="tabular mb-auto" data-testid="move-list">
        {rows.map((r) => {
          const white = r * 2 - shift;
          const logit = risk.get(white) ?? risk.get(white + 1) ?? null;
          return (
            <li key={r} className="grid grid-cols-[1.75rem_1fr_1fr_minmax(0,1fr)] items-center">
              <span className="text-[var(--muted)]">{number + r}.</span>
              {move(white)}
              {move(white + 1)}
              {logit === null ? (
                <span />
              ) : (
                <span className="flex items-center" aria-hidden>
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--fg)]" />
                  <span className="shadow-side" style={{ width: `${8 + duskOf(logit) * 80}%` }} />
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
