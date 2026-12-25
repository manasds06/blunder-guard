"use client";

import type { Reading } from "@/hooks/useRisk";
import { duskOf } from "@/lib/coach/light";
import type { Classification } from "@/lib/coach/detector";

type Props = {
  readings: Reading[];
  verdicts: Record<number, Classification>;
  selected?: number;
  onSelect: (ply: number) => void;
};

/** A whole game as a row of posts in the sun: the riskier the turn, the longer its shadow. */
export function ShadowStrip({ readings, verdicts, selected, onSelect }: Props) {
  return (
    <div className="flex h-36 items-stretch pr-10" data-testid="shadow-strip">
      {readings.map(({ ply, logit }) => {
        const slip = verdicts[ply] === "BLUNDER" ? "??" : verdicts[ply] === "MISTAKE" ? "?" : "";
        return (
          <button
            key={ply}
            type="button"
            className="group relative flex min-w-0 flex-1 flex-col items-center"
            aria-label={`Move ${Math.floor(ply / 2) + 1}${slip === "??" ? ", blunder" : slip ? ", mistake" : ""}`}
            aria-current={selected === ply || undefined}
            onClick={() => onSelect(ply)}
          >
            <span className="h-5 text-xs font-bold leading-5 tracking-tighter text-[var(--danger)]">{slip}</span>
            <span
              className={`z-10 rounded-full transition-transform group-hover:scale-125 ${selected === ply ? "h-3 w-3 bg-[var(--accent)]" : "mt-0.5 h-2 w-2 bg-[var(--fg)]"}`}
            />
            {logit !== null && (
              <span className="shadow-fall" style={{ height: `${6 + duskOf(logit) * 66}%` }} />
            )}
          </button>
        );
      })}
    </div>
  );
}
